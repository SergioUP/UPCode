import {
  SETTINGS_SECRET_REDACTED,
  VoiceTranscriptionError,
  type ServerSettingsError,
  type VoiceTranscriptionConfiguration,
  type VoiceTranscriptionCredential,
  type VoiceTranscriptionSettings,
} from "@upcode/contracts";
import { createHash } from "node:crypto";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { ServerSettingsService } from "../serverSettings.ts";

const CLIENT_SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
const technicalTerms = [
  "UPCode",
  "API",
  "Git",
  "GitHub",
  "pull request",
  "worktree",
  "TypeScript",
  "JavaScript",
  "Node.js",
  "React",
  "Docker",
  "SQL",
];

const decodeClientSecret = Schema.decodeUnknownOption(
  Schema.Struct({
    value: Schema.String,
    expires_at: Schema.Number,
    session: Schema.Struct({
      type: Schema.Literal("transcription"),
      audio: Schema.Struct({
        input: Schema.Struct({ transcription: Schema.Struct({ model: Schema.String }) }),
      }),
    }),
  }),
);

export class VoiceTranscription extends Context.Service<
  VoiceTranscription,
  {
    readonly configure: (
      input: VoiceTranscriptionConfiguration,
      subject: string,
    ) => Effect.Effect<void, VoiceTranscriptionError | ServerSettingsError>;
    readonly start: (
      subject: string,
    ) => Effect.Effect<
      VoiceTranscriptionCredential | null,
      VoiceTranscriptionError | ServerSettingsError
    >;
  }
>()("upcode/voice/VoiceTranscription") {}

function rejected(status: number, body: unknown): VoiceTranscriptionError {
  const code =
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "object" &&
    body.error !== null &&
    "code" in body.error
      ? body.error.code
      : undefined;
  if (code === "insufficient_quota" || code === "billing_hard_limit_reached" || status === 402) {
    return new VoiceTranscriptionError({ reason: "quota" });
  }
  if (status === 401) return new VoiceTranscriptionError({ reason: "invalid_key" });
  if (status === 403 || status === 404)
    return new VoiceTranscriptionError({ reason: "permission" });
  if (status === 429) return new VoiceTranscriptionError({ reason: "rate_limited" });
  return new VoiceTranscriptionError({ reason: status >= 500 ? "unreachable" : "invalid_session" });
}

function sessionConfig({ model, language }: Omit<VoiceTranscriptionSettings, "apiKey">) {
  const transcription =
    model === "gpt-live-transcribe"
      ? {
          model,
          ...(language === "auto"
            ? {}
            : { languages: language === "en" ? ["en"] : [language, "en"] }),
          prompt:
            "A software developer dictating a chat message. Use natural punctuation and preserve technical terms and English words as spoken.",
          keywords: technicalTerms,
        }
      : { model, ...(language === "auto" ? {} : { language }) };
  return {
    type: "transcription",
    audio: {
      input: {
        format: { type: "audio/pcm", rate: 24000 },
        transcription,
        turn_detection: null,
      },
    },
  };
}

const make = Effect.gen(function* () {
  const settings = yield* ServerSettingsService;
  const http = yield* HttpClient.HttpClient;

  const mint = (config: VoiceTranscriptionSettings, subject: string) =>
    Effect.gen(function* () {
      const request = HttpClientRequest.post(CLIENT_SECRETS_URL).pipe(
        HttpClientRequest.bearerToken(config.apiKey),
        HttpClientRequest.setHeader(
          "OpenAI-Safety-Identifier",
          createHash("sha256").update(subject).digest("hex"),
        ),
        HttpClientRequest.bodyJsonUnsafe({
          expires_after: { anchor: "created_at", seconds: 60 },
          session: sessionConfig(config),
        }),
      );
      const response = yield* http
        .execute(request)
        .pipe(Effect.mapError(() => new VoiceTranscriptionError({ reason: "unreachable" })));
      const body = yield* response.json.pipe(Effect.orElseSucceed(() => null));
      if (response.status < 200 || response.status >= 300) {
        return yield* rejected(response.status, body);
      }
      const now = yield* Clock.currentTimeMillis;
      const secret = decodeClientSecret(body);
      if (
        Option.isNone(secret) ||
        !secret.value.value.startsWith("ek_") ||
        secret.value.expires_at * 1000 <= now ||
        secret.value.session.audio.input.transcription.model !== config.model
      ) {
        return yield* new VoiceTranscriptionError({ reason: "invalid_session" });
      }
      return Redacted.make(secret.value.value);
    }).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
      Effect.withTracerEnabled(false),
      Effect.timeout("12 seconds"),
      Effect.catchTag("TimeoutError", () =>
        Effect.fail(new VoiceTranscriptionError({ reason: "unreachable" })),
      ),
    );

  const configure: VoiceTranscription["Service"]["configure"] = (input, subject) =>
    Effect.gen(function* () {
      if (input._tag === "RemoveKey") {
        yield* settings.updateSettings({ voiceTranscription: { apiKey: "" } });
        return;
      }

      const saved = (yield* settings.getSettings).voiceTranscription;
      const newKey = input.apiKey === undefined ? undefined : Redacted.value(input.apiKey).trim();
      if (newKey !== undefined && !/^sk-[A-Za-z0-9_-]{1,2045}$/.test(newKey)) {
        return yield* new VoiceTranscriptionError({ reason: "invalid_key" });
      }
      const { model, language } = input;
      const apiKey = newKey ?? saved.apiKey;
      if (apiKey) yield* mint({ apiKey, model, language }, subject);
      else if (input._tag === "Validate") {
        return yield* new VoiceTranscriptionError({ reason: "missing_key" });
      }

      if (input._tag === "Save") {
        yield* settings.updateSettings({
          voiceTranscription: {
            model,
            language,
            ...(newKey === undefined ? {} : { apiKey: newKey }),
          },
        });
      }
    });

  const start: VoiceTranscription["Service"]["start"] = (subject) =>
    Effect.gen(function* () {
      const config = (yield* settings.getSettings).voiceTranscription;
      if (!config.apiKey) return null;
      if (config.apiKey === SETTINGS_SECRET_REDACTED) {
        return yield* new VoiceTranscriptionError({ reason: "missing_key" });
      }
      return yield* mint(config, subject);
    });

  return VoiceTranscription.of({ configure, start });
});

export const layer = Layer.effect(VoiceTranscription, make);
