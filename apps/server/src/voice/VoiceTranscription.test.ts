import { SETTINGS_SECRET_REDACTED } from "@upcode/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import { FetchHttpClient } from "effect/http";
import {
  ServerSettingsService,
  layerTest,
  redactServerSettingsForClient,
} from "../serverSettings.ts";
import { VoiceTranscription, layer } from "./VoiceTranscription.ts";

const preference = { model: "gpt-live-transcribe", language: "es" } as const;

const testLayer = layer.pipe(
  Layer.provideMerge(Layer.mergeAll(layerTest(), FetchHttpClient.layer)),
);

describe("VoiceTranscription", () => {
  it.effect("validates before saving and returns only a short-lived credential to the client", () =>
    Effect.gen(function* () {
      const voice = yield* VoiceTranscription;
      const settings = yield* ServerSettingsService;
      const now = yield* Clock.currentTimeMillis;
      const requests: Request[] = [];
      const openAi: typeof fetch = async (input, init) => {
        const request = new Request(input, init);
        requests.push(request);
        const payload: unknown = await request.clone().json();
        const session =
          typeof payload === "object" && payload !== null && "session" in payload
            ? payload.session
            : undefined;
        return Response.json({ value: "ek_voice_sample", expires_at: now / 1000 + 60, session });
      };

      expect(yield* voice.start("subject")).toBeNull();
      yield* voice
        .configure(
          {
            _tag: "Save",
            ...preference,
            apiKey: Redacted.make("sk-synthetic"),
          },
          "subject",
        )
        .pipe(Effect.provideService(FetchHttpClient.Fetch, openAi));
      const saved = yield* settings.getSettings;
      expect(redactServerSettingsForClient(saved).voiceTranscription.apiKey).toBe(
        SETTINGS_SECRET_REDACTED,
      );
      const ephemeral = yield* voice
        .start("subject")
        .pipe(Effect.provideService(FetchHttpClient.Fetch, openAi));
      expect(ephemeral && Redacted.value(ephemeral)).toBe("ek_voice_sample");
      expect(requests.map((request) => request.url)).toEqual([
        "https://api.openai.com/v1/realtime/client_secrets",
        "https://api.openai.com/v1/realtime/client_secrets",
      ]);
      expect(requests[0]?.headers.get("authorization")).toBe("Bearer sk-synthetic");
      expect(requests[0]?.headers.get("openai-safety-identifier")).toMatch(/^[a-f0-9]{64}$/);
      expect(yield* Effect.promise(() => requests[0]!.json())).toMatchObject({
        expires_after: { seconds: 60 },
        session: {
          type: "transcription",
          audio: {
            input: {
              format: { type: "audio/pcm", rate: 24000 },
              transcription: { model: "gpt-live-transcribe", languages: ["es", "en"] },
              turn_detection: null,
            },
          },
        },
      });
      yield* voice.configure({ _tag: "RemoveKey" }, "subject");
      expect(yield* voice.start("subject")).toBeNull();
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("reports quota failures and leaves settings untouched after a rejected key", () =>
    Effect.gen(function* () {
      const voice = yield* VoiceTranscription;
      const settings = yield* ServerSettingsService;
      const response: typeof fetch = async () =>
        Response.json(
          { error: { code: "insufficient_quota", message: "provider detail" } },
          { status: 429 },
        );
      const failure = yield* voice
        .configure(
          {
            _tag: "Save",
            model: "gpt-realtime-whisper",
            language: "en",
            apiKey: Redacted.make("sk-synthetic"),
          },
          "subject",
        )
        .pipe(Effect.provideService(FetchHttpClient.Fetch, response), Effect.flip);
      expect(failure).toMatchObject({ _tag: "VoiceTranscriptionError", reason: "quota" });
      expect((yield* settings.getSettings).voiceTranscription).toEqual({
        apiKey: "",
        ...preference,
      });
    }).pipe(Effect.provide(testLayer)),
  );
});
