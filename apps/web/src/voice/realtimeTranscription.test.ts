import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { startRealtimeDictation } from "./realtimeTranscription";

class TestSocket extends EventTarget {
  static readonly OPEN = 1;
  readyState = TestSocket.OPEN;
  bufferedAmount = 0;
  readonly sent: unknown[] = [];
  readonly close = vi.fn();

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  receive(data: object) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(data) }));
  }
}

class TestPort extends EventTarget {
  readonly start = vi.fn();
  readonly close = vi.fn();
  readonly postMessage = vi.fn();

  receive(data: object) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

function deferred<A>() {
  let resolve!: (value: A) => void;
  const promise = new Promise<A>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function audioEnvironment(getUserMedia?: () => Promise<MediaStream>) {
  const track = Object.assign(new EventTarget(), { stop: vi.fn() });
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
  } as unknown as MediaStream;
  const port = new TestPort();
  const socket = new TestSocket();
  const closeContext = vi.fn(async () => {});
  vi.stubGlobal("window", { isSecureContext: true, AudioWorkletNode: class {} });
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: getUserMedia ?? (async () => stream),
    },
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      readonly state = "running";
      readonly audioWorklet = { addModule: async () => {} };
      readonly destination = {};
      readonly close = closeContext;
      readonly resume = async () => {};
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
    },
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class extends EventTarget {
      readonly port = port;
      readonly connect = vi.fn();
      readonly disconnect = vi.fn();
    },
  );
  const onSocket = deferred<void>();
  vi.stubGlobal(
    "WebSocket",
    Object.assign(
      function () {
        onSocket.resolve(undefined);
        return socket;
      },
      { OPEN: TestSocket.OPEN },
    ),
  );

  return { track, stream, port, socket, closeContext, connected: onSocket.promise };
}

function callbacks() {
  return {
    getCredential: vi.fn(async () => "ek_fixture"),
    onPhase: vi.fn(),
    onTranscript: vi.fn(),
    onAudioLevel: vi.fn(),
    onEnd: vi.fn(),
    onMissingKey: vi.fn(),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("Realtime dictation", () => {
  it("streams partial text, flushes audio before committing, and keeps the punctuated final result", async () => {
    const { connected, port, socket, track } = audioEnvironment();
    const options = callbacks();
    const session = startRealtimeDictation(options);
    try {
      await connected;
      socket.receive({ type: "session.created", session: { type: "transcription" } });
      expect(options.onPhase).toHaveBeenLastCalledWith("recording");
      port.receive({ type: "pcm", bytes: new ArrayBuffer(4_800), level: 0.3 });
      socket.receive({
        type: "conversation.item.input_audio_transcription.delta",
        item_id: "item1",
        content_index: 0,
        delta: "revisa el pull request",
      });
      expect(options.onTranscript).toHaveBeenLastCalledWith("revisa el pull request");

      session.stop();
      expect(track.stop).toHaveBeenCalledOnce();
      expect(port.postMessage).toHaveBeenCalledWith("flush");
      expect(socket.sent).toHaveLength(1);
      port.receive({ type: "pcm", bytes: new ArrayBuffer(20), level: 0 });
      port.receive({ type: "flushed" });
      expect(socket.sent).toMatchObject([
        { type: "input_audio_buffer.append" },
        { type: "input_audio_buffer.append" },
        { type: "input_audio_buffer.commit" },
      ]);
      socket.receive({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "item1",
        content_index: 0,
        transcript: "Revisa el pull request.",
      });
      expect(options.onEnd).not.toHaveBeenCalled();
      socket.receive({ type: "input_audio_buffer.committed", item_id: "item1" });
      expect(options.onTranscript).toHaveBeenLastCalledWith("Revisa el pull request.");
      expect(options.onEnd).toHaveBeenCalledOnce();
      expect(socket.close).toHaveBeenCalledOnce();
    } finally {
      session.cancel();
    }
  });

  it("releases microphone permission granted after cancellation without minting a credential", async () => {
    const access = deferred<MediaStream>();
    const { stream, track, closeContext } = audioEnvironment(() => access.promise);
    const options = callbacks();
    const session = startRealtimeDictation(options);
    session.cancel();
    access.resolve(stream);
    await access.promise;
    expect(track.stop).toHaveBeenCalledOnce();
    expect(closeContext).toHaveBeenCalledOnce();
    expect(options.getCredential).not.toHaveBeenCalled();
  });
});
