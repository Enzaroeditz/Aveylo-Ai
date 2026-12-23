export class WebAudioEngine {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;

  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;

  private isRecording = false;
  private isMuted = false;
  private isSuppressed = false;
  private outputVolume = 0.85;
  private playbackRate = 1.0;

  public onAudioChunk?: (base64Pcm: string) => void;
  public onAmplitudeChanged?: (rms: number) => void;
  public onPlaybackEnded?: () => void;

  public lastErrorCode: 'denied' | 'unavailable' | 'busy' | 'error' | null = null;

  public async startCapture(): Promise<boolean> {
    if (this.isRecording) return true;
    this.lastErrorCode = null;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.lastErrorCode = 'unavailable';
      return false;
    }

    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;

      try {
        this.inputCtx = new AudioCtx({ sampleRate: 16000 });
      } catch {
        this.inputCtx = new AudioCtx();
      }

      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume();
      }

      this.sourceNode = this.inputCtx.createMediaStreamSource(this.mediaStream);
      this.processorNode = this.inputCtx.createScriptProcessor(2048, 1, 1);

      this.processorNode.onaudioprocess = (event: AudioProcessingEvent) => {
        if (!this.isRecording || this.isMuted || this.isSuppressed) return;

        const floatSamples = event.inputBuffer.getChannelData(0);
        const rms = this.computeFloatRms(floatSamples);
        this.onAmplitudeChanged?.(rms);

        // Resample if browser ignored sampleRate: 16000
        const actualRate = this.inputCtx?.sampleRate ?? 16000;
        const downsampled =
          actualRate !== 16000
            ? this.downsampleBuffer(floatSamples, actualRate, 16000)
            : floatSamples;

        const base64 = this.floatToBase64Pcm16(downsampled);
        this.onAudioChunk?.(base64);
      };

      this.sourceNode.connect(this.processorNode);
      this.processorNode.connect(this.inputCtx.destination);
      this.isRecording = true;

      this.ensureOutputContext();
      return true;
    } catch (err: unknown) {
      this.stopCapture();
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      if (
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        name === 'SecurityError' ||
        msg.includes('permission') ||
        msg.includes('denied')
      ) {
        this.lastErrorCode = 'denied';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.lastErrorCode = 'unavailable';
      } else if (name === 'NotReadableError' || name === 'AbortError') {
        this.lastErrorCode = 'busy';
      } else {
        this.lastErrorCode = 'error';
      }
      return false;
    }
  }

  public stopCapture(): void {
    this.isRecording = false;
    try {
      this.processorNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.sourceNode?.disconnect();
    } catch {
      // ignore
    }
    this.mediaStream?.getTracks().forEach((track) => track.stop());
    this.mediaStream = null;
    this.processorNode = null;
    this.sourceNode = null;
    if (this.inputCtx) {
      this.inputCtx.close().catch(() => undefined);
      this.inputCtx = null;
    }
    this.onAmplitudeChanged?.(0);
  }

  private ensureOutputContext(): AudioContext {
    if (!this.outputCtx || this.outputCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      try {
        this.outputCtx = new AudioCtx({ sampleRate: 24000 });
      } catch {
        this.outputCtx = new AudioCtx();
      }
      this.gainNode = this.outputCtx.createGain();
      this.gainNode.gain.value = this.outputVolume;
      this.gainNode.connect(this.outputCtx.destination);
      this.nextStartTime = this.outputCtx.currentTime;
    }
    if (this.outputCtx.state === 'suspended') {
      this.outputCtx.resume().catch(() => undefined);
    }
    return this.outputCtx;
  }

  public queueBase64Pcm24k(base64: string): void {
    try {
      const ctx = this.ensureOutputContext();
      const float32 = this.base64Pcm16ToFloat32(base64);
      if (float32.length === 0) return;

      const rms = this.computeFloatRms(float32);
      this.onAmplitudeChanged?.(rms);

      const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
      audioBuffer.getChannelData(0).set(float32);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = this.playbackRate;
      source.connect(this.gainNode!);

      const now = ctx.currentTime;
      if (this.nextStartTime < now) {
        this.nextStartTime = now + 0.02;
      }

      source.start(this.nextStartTime);
      this.nextStartTime += audioBuffer.duration / this.playbackRate;

      this.activeSources.add(source);
      source.onended = () => {
        this.activeSources.delete(source);
        if (this.activeSources.size === 0) {
          this.onAmplitudeChanged?.(0);
          this.onPlaybackEnded?.();
        }
      };
    } catch (err) {
      console.error('[WebAudioEngine] queueBase64Pcm24k error:', err);
    }
  }

  public clearPlaybackQueue(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
    this.onAmplitudeChanged?.(0);
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (muted) {
      this.onAmplitudeChanged?.(0);
    }
  }

  public setSuppressed(suppressed: boolean): void {
    this.isSuppressed = suppressed;
  }

  public setVolume(percent: number): void {
    this.outputVolume = Math.max(0, Math.min(1, percent / 100));
    if (this.gainNode && this.outputCtx) {
      this.gainNode.gain.setValueAtTime(this.outputVolume, this.outputCtx.currentTime);
    }
  }

  public setPlaybackRate(rate: number): void {
    if (!Number.isFinite(rate)) return;
    this.playbackRate = Math.max(0.7, Math.min(1.4, rate));
  }

  public playCueTone(kind: 'confirm' | 'activate' | 'halt' = 'confirm'): void {
    try {
      const ctx = this.ensureOutputContext();
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      const now = ctx.currentTime;
      if (kind === 'activate') {
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.08);
      } else if (kind === 'halt') {
        osc.frequency.setValueAtTime(300, now);
        osc.frequency.exponentialRampToValueAtTime(160, now + 0.12);
      } else {
        osc.frequency.setValueAtTime(480, now);
        osc.frequency.exponentialRampToValueAtTime(640, now + 0.07);
      }
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.06 * this.outputVolume, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      osc.connect(env);
      env.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } catch {
      // ignore if audio context blocked
    }
  }

  public destroy(): void {
    this.stopCapture();
    this.clearPlaybackQueue();
    if (this.outputCtx) {
      this.outputCtx.close().catch(() => undefined);
      this.outputCtx = null;
    }
  }

  private computeFloatRms(samples: Float32Array): number {
    if (samples.length === 0) return 0;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
      sum += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sum / samples.length);
    return Math.min(1, Math.max(0, rms * 2.5));
  }

  private downsampleBuffer(
    buffer: Float32Array,
    inputRate: number,
    outputRate: number
  ): Float32Array {
    if (outputRate === inputRate) return buffer;
    const ratio = inputRate / outputRate;
    const newLength = Math.round(buffer.length / ratio);
    const result = new Float32Array(newLength);
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < result.length) {
      const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
      let accum = 0;
      let count = 0;
      for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
        accum += buffer[i];
        count++;
      }
      result[offsetResult] = count > 0 ? accum / count : 0;
      offsetResult++;
      offsetBuffer = nextOffsetBuffer;
    }
    return result;
  }

  private floatToBase64Pcm16(samples: Float32Array): string {
    const buffer = new ArrayBuffer(samples.length * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  private base64Pcm16ToFloat32(base64: string): Float32Array {
    const binary = atob(base64);
    const byteLen = binary.length;
    const bytes = new Uint8Array(byteLen);
    for (let i = 0; i < byteLen; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const sampleCount = Math.floor(byteLen / 2);
    const view = new DataView(bytes.buffer);
    const float32 = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      const int16 = view.getInt16(i * 2, true);
      float32[i] = int16 / 32768;
    }
    return float32;
  }
}
