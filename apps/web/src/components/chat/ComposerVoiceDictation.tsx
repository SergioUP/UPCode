import { useAtomValue } from "@effect/atom-react";
import {
  SETTINGS_SECRET_REDACTED,
  VoiceTranscriptionError,
  type EnvironmentId,
} from "@upcode/contracts";
import { squashAtomCommandFailure } from "@upcode/client-runtime/state/runtime";
import * as Redacted from "effect/Redacted";
import { MicIcon } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  startRealtimeDictation,
  type RealtimeDictation,
  type RealtimeDictationPhase,
} from "../../voice/realtimeTranscription";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

function startWindowsVoiceTyping() {
  const showShortcut = () => {
    toastManager.add({
      type: "info",
      title: "Windows voice typing",
      description: "Press Windows + H to start dictation. Review your text before sending.",
    });
  };
  const start = window.desktopBridge?.startWindowsVoiceTyping;
  if (!start) showShortcut();
  else
    void start()
      .then((started) => {
        if (!started) showShortcut();
      })
      .catch(showShortcut);
}

type ActiveDictation = { session?: RealtimeDictation; expected: string };

export function useComposerVoiceDictation(options: {
  readonly environmentId: EnvironmentId;
  readonly draftTarget: string;
  readonly disabled: boolean;
  readonly focusEditor: () => void;
  readonly readDraft: () => string;
  readonly appendTranscript: (previous: string, text: string) => boolean;
}) {
  const { environmentId, draftTarget, disabled, focusEditor, readDraft, appendTranscript } =
    options;
  const config = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const openAiConfigured = config?.voiceTranscription.apiKey === SETTINGS_SECRET_REDACTED;
  const isWindows = typeof navigator !== "undefined" && /win/i.test(navigator.platform);
  const canStart = useAtomValue(
    serverEnvironment.startVoiceTranscription.permissionAtom(environmentId),
  );
  const start = useAtomCommand(serverEnvironment.startVoiceTranscription, {
    reportDefect: false,
    reportFailure: false,
  });
  const [phase, setPhase] = useState<RealtimeDictationPhase | null>(null);
  const waveformRef = useRef<HTMLSpanElement>(null);
  const sessionRef = useRef<ActiveDictation | null>(null);

  useLayoutEffect(() => {
    // Cleanup runs before a changed composer target receives any more transcript events.
    // oxlint-disable-next-line react/set-state-in-effect -- A new target clears the old recording indicator before paint.
    setPhase(null);
    return () => {
      const active = sessionRef.current;
      sessionRef.current = null;
      active?.session?.cancel();
    };
  }, [draftTarget, environmentId, disabled, openAiConfigured]);

  const onDraftChange = useCallback((draft: string) => {
    const active = sessionRef.current;
    if (active && draft !== active.expected) active.session?.cancel();
  }, []);
  const isActive = useCallback(() => sessionRef.current !== null, []);

  const toggle = () => {
    if (sessionRef.current) {
      sessionRef.current.session?.stop();
      return;
    }
    if (disabled && openAiConfigured) return;
    focusEditor();
    if (!openAiConfigured) {
      if (isWindows) startWindowsVoiceTyping();
      return;
    }
    if (!canStart) {
      toastManager.add({
        type: "error",
        title: "This connection lacks permission for voice dictation.",
      });
      return;
    }

    const initial = readDraft();
    const prefix = initial.length > 0 && !/\s$/.test(initial) ? " " : "";
    const active: ActiveDictation = { expected: initial };
    sessionRef.current = active;
    setPhase("preparing");
    let previous = "";
    active.session = startRealtimeDictation({
      getCredential: async () => {
        const result = await start({ environmentId, input: {} });
        if (result._tag === "Success")
          return result.value === null ? null : Redacted.value(result.value);
        const error = squashAtomCommandFailure(result);
        throw new Error(
          error instanceof VoiceTranscriptionError
            ? error.message
            : "Could not open voice dictation. Check your environment connection and permissions.",
        );
      },
      onPhase: (next) => {
        if (sessionRef.current === active) setPhase(next);
      },
      onTranscript: (text) => {
        if (sessionRef.current !== active) return;
        const clean = text.trim();
        const next = clean ? prefix + clean : "";
        if (previous === next) return;
        if (readDraft() !== active.expected) {
          active.session?.cancel();
          return;
        }
        active.expected = initial + next;
        if (!appendTranscript(previous, next)) {
          active.session?.cancel();
          return;
        }
        previous = next;
      },
      onAudioLevel: (level) => {
        waveformRef.current?.style.setProperty("--voice-level", String(level));
      },
      onEnd: (error) => {
        if (sessionRef.current !== active) return;
        sessionRef.current = null;
        setPhase(null);
        if (error)
          toastManager.add({ type: "error", title: "Voice dictation", description: error });
      },
      onMissingKey: () => {
        if (isWindows) startWindowsVoiceTyping();
      },
    });
  };

  return {
    available: openAiConfigured || isWindows,
    openAiConfigured,
    phase,
    waveformRef,
    toggle,
    onDraftChange,
    isActive,
  };
}

export function ComposerVoiceDictationButton({
  dictation,
  disabled,
  shortcut,
}: {
  readonly dictation: ReturnType<typeof useComposerVoiceDictation>;
  readonly disabled: boolean;
  readonly shortcut: string | null;
}) {
  const { available, openAiConfigured, phase, waveformRef, toggle } = dictation;
  if (!available && !phase) return null;
  const label =
    phase === "recording"
      ? "Stop voice dictation"
      : phase === "preparing"
        ? "Cancel voice dictation"
        : phase === "finalizing"
          ? "Finishing voice dictation"
          : openAiConfigured
            ? "Start OpenAI voice dictation"
            : "Start Windows voice typing";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant={phase === "recording" ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label={label}
            aria-pressed={phase === "recording"}
            disabled={phase === "finalizing" || (disabled && phase === null)}
            onPointerDown={(event) => event.preventDefault()}
            onClick={toggle}
          >
            {phase === "recording" ? (
              <span
                aria-hidden="true"
                ref={waveformRef}
                className="flex h-4 items-center gap-0.5 text-primary [--voice-level:0]"
              >
                {[0.55, 1, 0.7].map((weight) => (
                  <span
                    key={weight}
                    style={{
                      transform: "scaleY(calc(0.25 + " + weight + " * var(--voice-level)))",
                    }}
                    className="h-full w-0.5 rounded-full bg-current transition-transform duration-75 motion-reduce:transition-none"
                  />
                ))}
              </span>
            ) : phase ? (
              <Spinner />
            ) : (
              <MicIcon />
            )}
          </Button>
        }
      />
      <TooltipPopup>{shortcut ? label + " (" + shortcut + ")" : label}</TooltipPopup>
    </Tooltip>
  );
}
