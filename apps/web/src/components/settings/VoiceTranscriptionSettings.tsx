import { useAtomValue } from "@effect/atom-react";
import {
  SETTINGS_SECRET_REDACTED,
  VoiceTranscriptionError,
  VoiceTranscriptionModel,
  type VoiceTranscriptionConfiguration,
  type VoiceTranscriptionSettings as VoiceSettings,
} from "@upcode/contracts";
import { squashAtomCommandFailure } from "@upcode/client-runtime/state/runtime";
import * as Redacted from "effect/Redacted";
import { useId, useState } from "react";

import type { EnvironmentPresentation } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsSection } from "./settingsLayout";

const models = VoiceTranscriptionModel.literals.map((value) => ({ value, label: value }));
const languages = [
  { value: "es", label: "Español" },
  { value: "en", label: "English" },
  { value: "ca", label: "Català" },
  { value: "de", label: "Deutsch" },
  { value: "fr", label: "Français" },
  { value: "it", label: "Italiano" },
  { value: "pt", label: "Português" },
  { value: "zh", label: "中文" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
  { value: "auto", label: "Detect automatically" },
] as const satisfies readonly {
  readonly value: VoiceSettings["language"];
  readonly label: string;
}[];

export function VoiceTranscriptionSettings({
  environments,
}: {
  readonly environments: ReadonlyArray<EnvironmentPresentation>;
}) {
  const [selectedId, setSelectedId] = useState<EnvironmentPresentation["environmentId"]>();
  const environment =
    environments.find((entry) => entry.environmentId === selectedId) ?? environments[0];
  const choices = environments.map((entry) => ({ value: entry.environmentId, label: entry.label }));

  return (
    <SettingsSection title="OpenAI — Voice Transcription" id="openai-voice-transcription">
      <div className="space-y-4 px-4 py-4 sm:px-5">
        {environment && choices.length > 1 ? (
          <Select
            items={choices}
            value={environment.environmentId}
            onValueChange={(value) => {
              if (value !== null) setSelectedId(value);
            }}
          >
            <SelectTrigger aria-label="Voice transcription environment">
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {choices.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : null}
        {environment?.serverConfig?.environment.capabilities.voiceTranscription === true ? (
          <VoiceForm key={environment.environmentId} environment={environment} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Connect to an environment with an UPCode server that supports voice transcription.
          </p>
        )}
      </div>
    </SettingsSection>
  );
}

function VoiceForm({ environment }: { readonly environment: EnvironmentPresentation }) {
  const { environmentId } = environment;
  const settings = useAtomValue(
    serverEnvironment.settingsValueAtom(environmentId),
  )?.voiceTranscription;
  const canEdit = useAtomValue(
    serverEnvironment.configureVoiceTranscription.permissionAtom(environmentId),
  );
  const configure = useAtomCommand(serverEnvironment.configureVoiceTranscription, {
    reportDefect: false,
    reportFailure: false,
  });
  const apiKeyId = useId();
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState<VoiceSettings["model"]>();
  const [language, setLanguage] = useState<VoiceSettings["language"]>();
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ readonly message: string; readonly error?: boolean }>();

  const run = async (input: VoiceTranscriptionConfiguration) => {
    if (pending || !canEdit) return;
    setPending(true);
    setStatus(undefined);
    try {
      const result = await configure({ environmentId, input });
      if (result._tag === "Success") {
        if (input._tag !== "Validate") setApiKey("");
        setStatus({
          message:
            input._tag === "Validate"
              ? "OpenAI accepted the key and selected model."
              : input._tag === "RemoveKey"
                ? "API key removed."
                : "Voice transcription settings saved.",
        });
      } else {
        const error = squashAtomCommandFailure(result);
        setStatus({
          message:
            error instanceof VoiceTranscriptionError
              ? error.message
              : "Could not update the OpenAI connection. Check your environment connection and permissions.",
          error: true,
        });
      }
    } finally {
      setPending(false);
    }
  };

  if (!settings) return <p className="text-sm text-muted-foreground">Loading voice settings…</p>;
  const modelValue = model ?? settings.model;
  const languageValue = language ?? settings.language;
  const hasKey = settings.apiKey === SETTINGS_SECRET_REDACTED;
  const enteredKey = apiKey.trim();
  const preferences = {
    model: modelValue,
    language: languageValue,
    ...(enteredKey ? { apiKey: Redacted.make(enteredKey) } : {}),
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void run({ _tag: "Save", ...preferences });
      }}
    >
      <p className="text-sm text-muted-foreground">
        Dictation in this environment sends microphone audio to OpenAI using your project's API
        quota. Removing the key restores Windows voice typing where available.
      </p>
      <div className="grid max-w-lg gap-1.5">
        <label htmlFor={apiKeyId} className="text-sm">
          OpenAI API key
        </label>
        <Input
          id={apiKeyId}
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          placeholder={hasKey ? "API key saved" : "sk-…"}
          value={apiKey}
          maxLength={2048}
          disabled={!canEdit || pending}
          onChange={(event) => setApiKey(event.currentTarget.value)}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <Select
          items={models}
          value={modelValue}
          disabled={!canEdit || pending}
          onValueChange={(value) => {
            if (value !== null) setModel(value);
          }}
        >
          <SelectTrigger aria-label="Transcription model">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {models.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <Select
          items={languages}
          value={languageValue}
          disabled={!canEdit || pending}
          onValueChange={(value) => {
            if (value !== null) setLanguage(value);
          }}
        >
          <SelectTrigger aria-label="Preferred transcription language">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {languages.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={
            !canEdit ||
            pending ||
            (!enteredKey && modelValue === settings.model && languageValue === settings.language)
          }
        >
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!canEdit || pending || (!hasKey && !enteredKey)}
          onClick={() => void run({ _tag: "Validate", ...preferences })}
        >
          Validate key
        </Button>
        {hasKey ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!canEdit || pending}
            onClick={() => void run({ _tag: "RemoveKey" })}
          >
            Remove key
          </Button>
        ) : null}
      </div>
      {status ? (
        <p
          role={status.error ? "alert" : "status"}
          className={status.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
        >
          {status.message}
        </p>
      ) : !canEdit ? (
        <p className="text-sm text-muted-foreground">
          This connection lacks permission to change settings.
        </p>
      ) : null}
    </form>
  );
}
