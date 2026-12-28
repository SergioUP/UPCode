import workletUrl from "./pcmCaptureWorklet.js?url&no-inline";

const REALTIME_URL = "wss://api.openai.com/v1/realtime?intent=transcription";
const MAX_RECORDING_MS = 5 * 60_000;
const MAX_SOCKET_BACKLOG_BYTES = 256 * 1024;
const MIN_COMMIT_SAMPLES = 2_400;

export type RealtimeDictationPhase = "preparing" | "recording" | "finalizing";

export interface RealtimeDictation {
  readonly stop: () => void;
  readonly cancel: () => void;
}

type RealtimeEvent = {
  readonly type?: string;
  readonly item_id?: string;
  readonly content_index?: number;
  readonly delta?: string;
  readonly transcript?: string;
  readonly session?: { readonly type?: string };
  readonly error?: { readonly code?: string };
};

function microphoneMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Allow microphone access in your browser and operating system, then try again.";
  }
  if (name === "NotFoundError") return "No microphone was found.";
  if (name === "NotReadableError" || name === "AbortError") {
    return "Could not read the microphone. Check whether another app is using it.";
  }
  return "Could not start microphone capture.";
}

function realtimeError(code: string | undefined): string {
  if (code === "insufficient_quota" || code === "billing_hard_limit_reached") {
    return "The OpenAI project has reached its quota. Check billing and usage limits.";
  }
  if (code === "rate_limit_exceeded") return "OpenAI's Realtime rate limit was reached.";
  return "OpenAI could not transcribe this recording.";
}

export function startRealtimeDictation(options: {
  readonly getCredential: () => Promise<string | null>;
  readonly onPhase: (phase: RealtimeDictationPhase) => void;
  readonly onTranscript: (text: string) => void;
  readonly onAudioLevel: (level: number) => void;
  readonly onEnd: (error?: string) => void;
  readonly onMissingKey: () => void;
}): RealtimeDictation {
  let phase: RealtimeDictationPhase = "preparing";
  let finished = false;
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let worklet: AudioWorkletNode | undefined;
  let socket: WebSocket | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let sampleCount = 0;
  let committedItem: string | undefined;
  let transcriptItem: string | undefined;
  let partial = "";
  let final: string | undefined;

  const setPhase = (next: RealtimeDictationPhase) => {
    phase = next;
    options.onPhase(next);
  };
  const releaseMicrophone = () => {
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
  };
  const releaseAudio = () => {
    releaseMicrophone();
    if (worklet) {
      worklet.port.close();
      worklet.disconnect();
      worklet = undefined;
    }
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
    context = undefined;
  };
  const finish = (error?: string) => {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    releaseAudio();
    socket?.close();
    options.onEnd(error);
  };

  const stop = () => {
    if (finished || phase === "finalizing") return;
    if (phase === "preparing") {
      finish();
      return;
    }
    setPhase("finalizing");
    releaseMicrophone();
    clearTimeout(timeout);
    timeout = setTimeout(() => finish("Timed out waiting for the final transcript."), 12_000);
    worklet?.port.postMessage("flush");
  };

  const receive = (data: string) => {
    const event = JSON.parse(data) as RealtimeEvent;
    if (
      event.type === "error" ||
      event.type === "conversation.item.input_audio_transcription.failed"
    ) {
      finish(realtimeError(event.error?.code));
      return;
    }
    if (event.type === "session.created" && phase === "preparing") {
      if (event.session?.type !== "transcription" || !context || !worklet || !stream) {
        finish("OpenAI did not open a transcription session.");
        return;
      }
      context.createMediaStreamSource(stream).connect(worklet);
      worklet.connect(context.destination);
      clearTimeout(timeout);
      timeout = setTimeout(stop, MAX_RECORDING_MS);
      setPhase("recording");
      return;
    }

    if (event.type === "input_audio_buffer.committed") {
      committedItem = event.item_id;
    } else if (event.content_index === 0 && event.item_id) {
      if (
        event.type === "conversation.item.input_audio_transcription.delta" &&
        typeof event.delta === "string"
      ) {
        if (
          phase === "preparing" ||
          (transcriptItem !== undefined && event.item_id !== transcriptItem)
        )
          return;
        transcriptItem = event.item_id;
        if (final === undefined) {
          partial += event.delta;
          options.onTranscript(partial);
        }
      } else if (
        event.type === "conversation.item.input_audio_transcription.completed" &&
        typeof event.transcript === "string" &&
        (transcriptItem === undefined || event.item_id === transcriptItem)
      ) {
        transcriptItem = event.item_id;
        final = event.transcript;
      }
    }
    // A final result can be delivered before the commit acknowledgement.
    if (
      phase === "finalizing" &&
      committedItem &&
      committedItem === transcriptItem &&
      final !== undefined
    ) {
      options.onTranscript(final);
      finish();
    }
  };

  const open = async () => {
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.AudioWorkletNode
    ) {
      finish(
        "Microphone dictation requires a browser with microphone access on a secure connection.",
      );
      return;
    }
    try {
      // Create and resume the context while the initiating click or keypress still has activation.
      context = new AudioContext();
      const resume = context.resume().then(
        () => true,
        () => false,
      );
      const captured = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      if (finished) {
        captured.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = captured;
      stream.getAudioTracks().forEach((track) =>
        track.addEventListener("ended", () => finish("The microphone was disconnected."), {
          once: true,
        }),
      );
      timeout = setTimeout(() => finish("Timed out opening OpenAI voice dictation."), 20_000);
      if (!(await resume) || finished || !context) {
        if (!finished) finish("Could not activate microphone audio.");
        return;
      }
      await context.audioWorklet.addModule(workletUrl);
      if (finished || !context) return;
      worklet = new AudioWorkletNode(context, "upcode-voice-pcm-capture", {
        channelCount: 1,
        channelCountMode: "explicit",
      });
      worklet.addEventListener("processorerror", () =>
        finish("Microphone audio processing stopped."),
      );
    } catch (error) {
      finish(microphoneMessage(error));
      return;
    }

    const credential = await options.getCredential().catch((error: unknown) => {
      finish(error instanceof Error ? error.message : "Could not open voice dictation.");
      return null;
    });
    try {
      if (finished) return;
      if (credential === null) {
        finish();
        options.onMissingKey();
        return;
      }
      const connection = new WebSocket(REALTIME_URL, [
        "realtime",
        "openai-insecure-api-key." + credential,
      ]);
      socket = connection;
      connection.addEventListener("message", ({ data }) => {
        if (finished || typeof data !== "string") return;
        try {
          receive(data);
        } catch {
          finish("OpenAI sent an invalid transcription event.");
        }
      });
      connection.addEventListener("close", () =>
        finish("The connection to OpenAI was interrupted."),
      );
      connection.addEventListener("error", () => finish("Could not connect to OpenAI Realtime."));
      worklet?.port.addEventListener("message", ({ data }) => {
        if (finished) return;
        if (data.type === "flushed") {
          releaseAudio();
          if (sampleCount < MIN_COMMIT_SAMPLES) {
            finish();
            return;
          }
          if (connection.readyState === WebSocket.OPEN) {
            connection.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
          }
          return;
        }
        if (data.type !== "pcm" || !(data.bytes instanceof ArrayBuffer)) return;
        if (
          connection.readyState !== WebSocket.OPEN ||
          connection.bufferedAmount > MAX_SOCKET_BACKLOG_BYTES
        ) {
          finish("The connection to OpenAI is too slow to continue recording.");
          return;
        }
        const bytes = new Uint8Array(data.bytes);
        sampleCount += bytes.length / 2;
        const audio = btoa(String.fromCharCode(...bytes));
        connection.send(JSON.stringify({ type: "input_audio_buffer.append", audio }));
        if (phase === "recording") options.onAudioLevel(data.level);
      });
      worklet?.port.start();
    } catch {
      finish("Could not start the connection to OpenAI Realtime.");
    }
  };

  void open();
  return { stop, cancel: () => finish() };
}
