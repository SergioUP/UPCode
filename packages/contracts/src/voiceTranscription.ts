import * as Schema from "effect/Schema";

export const VoiceTranscriptionModel = Schema.Literals([
  "gpt-live-transcribe",
  "gpt-realtime-whisper",
]);
export const VoiceTranscriptionLanguage = Schema.Literals([
  "es",
  "en",
  "ca",
  "de",
  "fr",
  "it",
  "pt",
  "zh",
  "ja",
  "ko",
  "auto",
]);

const voicePreferences = {
  model: VoiceTranscriptionModel,
  language: VoiceTranscriptionLanguage,
};

export const VoiceTranscriptionConfiguration = Schema.Union([
  Schema.TaggedStruct("Save", {
    ...voicePreferences,
    apiKey: Schema.optionalKey(Schema.RedactedFromValue(Schema.String)),
  }),
  Schema.TaggedStruct("Validate", {
    ...voicePreferences,
    apiKey: Schema.optionalKey(Schema.RedactedFromValue(Schema.String)),
  }),
  Schema.TaggedStruct("RemoveKey", {}),
]);
export type VoiceTranscriptionConfiguration = typeof VoiceTranscriptionConfiguration.Type;

export const VoiceTranscriptionCredential = Schema.RedactedFromValue(Schema.String);
export type VoiceTranscriptionCredential = typeof VoiceTranscriptionCredential.Type;

export class VoiceTranscriptionError extends Schema.TaggedError<VoiceTranscriptionError>()(
  "VoiceTranscriptionError",
  {
    reason: Schema.Literals([
      "missing_key",
      "invalid_key",
      "permission",
      "rate_limited",
      "quota",
      "invalid_session",
      "unreachable",
    ]),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "missing_key":
        return "Add an OpenAI API key in Settings → Connections.";
      case "invalid_key":
        return "OpenAI rejected the API key. Check or replace it in Settings → Connections.";
      case "permission":
        return "The OpenAI project does not have permission to use this Realtime model.";
      case "rate_limited":
        return "OpenAI's Realtime rate limit was reached. Try again shortly.";
      case "quota":
        return "The OpenAI project has reached its quota. Check its billing and usage limits.";
      case "invalid_session":
        return "OpenAI rejected the Realtime transcription settings. Check the selected model.";
      case "unreachable":
        return "Could not connect to OpenAI Realtime. Try again.";
    }
  }
}
