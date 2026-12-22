import { AuthStandardClientScopes, MobileSyncStatus } from "@upcode/contracts";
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
import { startTunnel } from "./syncTunnel.ts";

const key = "upcode-sync-session";
const Session = Schema.Struct({ token: Schema.String, expires: Schema.Number });
const Saved = Schema.Struct({ ...Session.fields, origin: Schema.String, email: Schema.String });
const decodeSession = Schema.decodeEffect(Schema.fromJsonString(Saved));
const encodeSession = Schema.encodeEffect(Schema.fromJsonString(Saved));
type Action =
  | { action: "login"; origin: string; email: string; password: string }
  | { action: "logout" };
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

export const layer = Layer.effect(
  UpcodeSync,
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;
    const secrets = yield* ServerSecretStore;
    const auth = yield* EnvironmentAuth;
    const environment = yield* ServerEnvironment;
    const server = yield* HttpServer.HttpServer;
    const lock = yield* Semaphore.make(1);
    const empty: Status = { state: "disabled", email: "", origin: "", expires: 0 };
    let current = empty;
    let session: typeof Saved.Type | undefined;
    let stop: (() => void) | undefined;
    const status = Effect.sync(() => current);
    const activate = (saved: typeof Saved.Type) =>
      Effect.gen(function* () {
        const { address } = server;
        if (typeof address === "string" || !("port" in address)) return yield* new SyncError();
        const descriptor = yield* environment.getDescriptor;
        stop?.();
        session = saved;
        const { origin, email, expires } = saved;
        current = { origin, email, expires, state: "expired" };
        if (expires <= (yield* Clock.currentTimeMillis)) return;
        stop = startTunnel({
          origin,
          token: saved.token,
          label: descriptor.label,
          local: "http://127.0.0.1:" + address.port,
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

    const configure = (input: Action) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          if (input.action === "logout") {
            const previous = session;
            yield* secrets.remove(key);
            stop?.();
            session = undefined;
            current = empty;
            if (previous)
              yield* HttpClientRequest.post(previous.origin + "/v1/logout").pipe(
                HttpClientRequest.bearerToken(previous.token),
                http.execute,
                Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
                Effect.timeout("5 seconds"),
                Effect.ignore,
              );
            return current;
          }
          if (session && current.state !== "expired") return yield* new SyncError();
          const environmentId = yield* environment.getEnvironmentId;
          const origin = yield* Effect.try(() => originFor(input.origin));
          const email = input.email.trim();
          const login = yield* HttpClientRequest.post(origin + "/v1/login").pipe(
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
          const saved = { origin, email, ...login };
          const encoded = yield* encodeSession(saved);
          yield* secrets.set(key, new TextEncoder().encode(encoded));
          yield* activate(saved);
          return current;
        }).pipe(Effect.mapError(() => new SyncError())),
      );
    return { status, configure };
  }),
);
