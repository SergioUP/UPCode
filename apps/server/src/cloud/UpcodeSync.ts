import {
  AuthStandardClientScopes,
  MobileSyncAccess,
  type MobileSyncAction,
  MobileSyncStatus,
} from "@upcode/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import {
  HttpServer,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
  FetchHttpClient,
} from "effect/http";
import { EnvironmentAuth } from "../auth/EnvironmentAuth.ts";
import { ServerSecretStore } from "../auth/ServerSecretStore.ts";
import { ServerEnvironment } from "../environment/ServerEnvironment.ts";
import { startTunnel, syncLocalOrigin } from "./syncTunnel.ts";

const key = "upcode-sync-session";
const Session = Schema.Struct({ token: Schema.String, expires: Schema.Number });
const Saved = Schema.Struct({
  ...Session.fields,
  origin: Schema.String,
  email: Schema.String,
  access: Schema.optional(MobileSyncAccess),
});
const Challenge = Schema.Struct({
  code: Schema.String,
  secret: Schema.String,
  expires: Schema.Number,
});
const Claim = Schema.Union([
  Schema.Struct({ state: Schema.Literal("pending") }),
  Schema.Struct({
    ...Session.fields,
    state: Schema.Literal("approved"),
    environmentId: Schema.String,
    email: Schema.String,
    access: MobileSyncAccess,
  }),
]);
const decodeSession = Schema.decodeEffect(Schema.fromJsonString(Saved));
const encodeSession = Schema.encodeEffect(Schema.fromJsonString(Saved));
type Action = typeof MobileSyncAction.Type;

function accessHeaders(
  origin: string,
  access?: typeof MobileSyncAccess.Type,
): Record<string, string> {
  if (!access) return {};
  if (!origin.startsWith("https://")) throw Error("Cloudflare Access requires HTTPS");
  return { "CF-Access-Client-Id": access.clientId, "CF-Access-Client-Secret": access.clientSecret };
}
type Status = typeof MobileSyncStatus.Type;

export class SyncError extends Schema.TaggedError<SyncError>()("SyncError", {}) {}
export class UpcodeSync extends Context.Service<
  UpcodeSync,
  {
    readonly status: Effect.Effect<Status>;
    readonly configure: (input: Action) => Effect.Effect<Status, SyncError>;
  }
>()("upcode/cloud/UpcodeSync") {}

function originFor(raw: string) {
  const url = new URL(raw.trim());
  const local =
    process.env.NODE_ENV === "development" &&
    url.protocol === "http:" &&
    url.hostname === "127.0.0.1";
  if (
    /(^|\.)t3\.codes\.?$/i.test(url.hostname) ||
    (!local && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw Error("Expected an HTTPS origin");
  return url.origin;
}

export function enrollmentOrigins(origin: string, linkOrigin: string) {
  const sync = originFor(origin);
  const link = originFor(linkOrigin);
  if (new URL(sync).hostname.replace(/\.$/, "") === new URL(link).hostname.replace(/\.$/, "")) {
    throw Error("Use a separate enrollment host");
  }
  return { origin: sync, linkOrigin: link };
}

export const layer = Layer.effect(
  UpcodeSync,
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;
    const secrets = yield* ServerSecretStore;
    const auth = yield* EnvironmentAuth;
    const environment = yield* ServerEnvironment;
    const server = yield* HttpServer.HttpServer;
    const lock = yield* Semaphore.make(1);
    const empty: Status = {
      state: "disabled",
      email: "",
      origin: "",
      expires: 0,
    };
    let challenge:
      | { request: typeof Challenge.Type; origin: string; linkOrigin: string }
      | undefined;
    const linkRequest = (
      linkOrigin: string,
      operation: "start" | "claim" | "cancel",
      data: object,
    ) =>
      HttpClientRequest.post(linkOrigin + "/enroll/" + operation).pipe(
        HttpClientRequest.bodyJson(data),
        Effect.flatMap(http.execute),
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.timeout("12 seconds"),
      );
    let current = empty;
    let session: typeof Saved.Type | undefined;
    let stop: (() => void) | undefined;
    const status = Effect.gen(function* () {
      if (challenge && challenge.request.expires <= (yield* Clock.currentTimeMillis)) {
        challenge = undefined;
        current = empty;
      }
      return current;
    });
    const activate = (saved: typeof Saved.Type) =>
      Effect.gen(function* () {
        const { address } = server;
        if (!("port" in address)) return yield* new SyncError();
        const local = yield* Effect.try(() => syncLocalOrigin(address)).pipe(
          Effect.mapError(() => new SyncError()),
        );
        const descriptor = yield* environment.getDescriptor;
        const headers = yield* Effect.try(() => accessHeaders(saved.origin, saved.access)).pipe(
          Effect.mapError(() => new SyncError()),
        );
        stop?.();
        session = saved;
        const { origin, email, expires } = saved;
        current = { origin, email, expires, state: "expired" };
        if (expires <= (yield* Clock.currentTimeMillis)) return;
        stop = startTunnel({
          origin,
          token: saved.token,
          headers,
          label: descriptor.label,
          local,
          state: (state) => {
            current = { ...current, state };
          },
          pair: async () =>
            (
              await Effect.runPromise(
                auth.createPairingLink({
                  scopes: AuthStandardClientScopes,
                  subject: "upcode-sync",
                  ttl: Duration.minutes(1),
                  label: "UPCode Sync",
                }),
              )
            ).credential,
        });
      });
    yield* Effect.addFinalizer(() => Effect.sync(() => stop?.()));
    yield* Effect.gen(function* () {
      const stored = yield* secrets.get(key);
      if (Option.isNone(stored)) return;
      const saved = yield* decodeSession(new TextDecoder().decode(stored.value));
      yield* Effect.try(() => originFor(saved.origin));
      yield* activate(saved);
    }).pipe(Effect.catch(() => Effect.logWarning("Could not resume UPCode Sync.")));

    const remember = (saved: typeof Saved.Type) =>
      Effect.gen(function* () {
        const encoded = yield* encodeSession(saved);
        yield* secrets.set(key, new TextEncoder().encode(encoded));
        challenge = undefined;
        yield* activate(saved);
        return current;
      });
    const configure = (input: Action) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          yield* status;
          if (input.action === "enroll") {
            if (challenge || (current.state !== "expired" && current.state !== "disabled"))
              return yield* new SyncError();
            const descriptor = yield* environment.getDescriptor;
            const label = input.label.trim() || descriptor.label;
            const { origin, linkOrigin } = yield* Effect.try(() =>
              enrollmentOrigins(input.origin, input.linkOrigin),
            );
            const result = yield* linkRequest(linkOrigin, "start", {
              environmentId: descriptor.environmentId,
              label,
            }).pipe(
              Effect.flatMap(HttpClientResponse.filterStatusOk),
              Effect.flatMap(HttpClientResponse.schemaBodyJson(Challenge)),
            );
            challenge = { request: result, origin, linkOrigin };
            current = {
              ...empty,
              origin,
              state: "pairing",
              code: result.code,
              label,
              expires: result.expires,
            };
            return current;
          }
          if (input.action === "cancel" || input.action === "claim") {
            const pending = challenge;
            if (!pending || pending.request.code !== input.code) return current;
            if (input.action === "cancel") {
              challenge = undefined;
              current = empty;
              yield* linkRequest(pending.linkOrigin, "cancel", pending.request).pipe(Effect.ignore);
              return current;
            }
            const result = yield* linkRequest(pending.linkOrigin, "claim", pending.request);
            if (result.status === 404 || result.status === 409) {
              challenge = undefined;
              current = empty;
              return current;
            }
            const answer = yield* HttpClientResponse.filterStatusOk(result).pipe(
              Effect.flatMap(HttpClientResponse.schemaBodyJson(Claim)),
            );
            if (answer.state === "pending") return current;
            if (answer.environmentId !== (yield* environment.getEnvironmentId))
              return yield* new SyncError();
            return yield* remember({
              origin: pending.origin,
              email: answer.email,
              token: answer.token,
              expires: answer.expires,
              access: answer.access,
            });
          }
          if (challenge) return yield* new SyncError();
          if (input.action === "logout") {
            const previous = session;
            yield* secrets.remove(key);
            stop?.();
            session = undefined;
            current = empty;
            if (previous)
              yield* HttpClientRequest.post(previous.origin + "/v1/logout").pipe(
                HttpClientRequest.bearerToken(previous.token),
                HttpClientRequest.setHeaders(accessHeaders(previous.origin, previous.access)),
                http.execute,
                Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
                Effect.timeout("5 seconds"),
                Effect.ignore,
              );
            return current;
          }
          if (session && current.state !== "expired" && current.state !== "disabled")
            return yield* new SyncError();
          const environmentId = yield* environment.getEnvironmentId;
          const origin = yield* Effect.try(() => originFor(input.origin));
          const email = input.email.trim();
          const access =
            input.access ??
            (session?.origin === origin && session.email === email ? session.access : undefined);
          const headers = yield* Effect.try(() => accessHeaders(origin, access));
          const login = yield* HttpClientRequest.post(origin + "/v1/login").pipe(
            HttpClientRequest.setHeaders(headers),
            HttpClientRequest.bodyJson({
              email,
              password: input.password,
              role: "host",
              environmentId,
            }),
            Effect.flatMap(http.execute),
            Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
            Effect.flatMap(HttpClientResponse.filterStatusOk),
            Effect.flatMap(HttpClientResponse.schemaBodyJson(Session)),
            Effect.timeout("15 seconds"),
          );
          const saved = {
            origin,
            email,
            ...login,
            ...(access ? { access } : {}),
          };
          return yield* remember(saved);
        }).pipe(Effect.mapError(() => new SyncError())),
      );
    return { status, configure };
  }),
);
