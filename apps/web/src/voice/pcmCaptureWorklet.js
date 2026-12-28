const PCM_RATE = 24_000;
const CHUNK_SAMPLES = 960;

class VoicePcmCapture extends globalThis.AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new ArrayBuffer(CHUNK_SAMPLES * 2);
    this.pcm = new DataView(this.buffer);
    this.count = 0;
    this.phase = 0;
    this.sum = 0;
    this.energy = 0;
    this.stopped = false;
    this.port.onmessage = () => {
      this.stopped = true;
      if (this.count > 0) this.sendChunk();
      this.port.postMessage({ type: "flushed" });
    };
  }

  sendChunk() {
    const bytes = this.count === CHUNK_SAMPLES ? this.buffer : this.buffer.slice(0, this.count * 2);
    const level = Math.min(1, Math.sqrt(this.energy / this.count) * 5);
    this.port.postMessage({ type: "pcm", bytes, level }, [bytes]);
    this.buffer = new ArrayBuffer(CHUNK_SAMPLES * 2);
    this.pcm = new DataView(this.buffer);
    this.count = 0;
    this.energy = 0;
  }

  process(inputs) {
    if (this.stopped) return false;
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    const ratio = globalThis.sampleRate / PCM_RATE;
    for (const sample of channel) {
      // Average each output sample's interval. Keep the fractional boundary across input blocks.
      let remaining = 1;
      while (remaining > 0) {
        const used = Math.min(remaining, ratio - this.phase);
        this.phase += used;
        this.sum += sample * used;
        remaining -= used;
        if (this.phase < ratio) continue;

        const value = Math.max(-1, Math.min(1, this.sum / ratio));
        this.pcm.setInt16(this.count * 2, value * (value < 0 ? 32768 : 32767), true);
        this.energy += value * value;
        this.phase = 0;
        this.sum = 0;
        this.count += 1;
        if (this.count === CHUNK_SAMPLES) this.sendChunk();
      }
    }
    return true;
  }
}

globalThis.registerProcessor("upcode-voice-pcm-capture", VoicePcmCapture);
