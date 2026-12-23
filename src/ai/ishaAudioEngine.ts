/**
 * Full-duplex Web Audio Engine for ISHA AI.
 * - Simultaneous 16kHz PCM mic capture (AEC + NS + AGC) & 24kHz gapless PCM playback.
 * - Client-side Voice Activity Detection (VAD) with speech-end detection for latency tracking.
 * - Instant barge-in interruption detection when user speaks over ISHA.
 * - Adjustable volume, speed (playbackRate), pitch (detune cents), and output device switching (setSinkId).
 * - Exposes live frequency spectrum bins + RMS levels for the 60 FPS Energy Orb.
 */

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
}

export class IshaAudioEngine {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private outputGain: GainNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;

  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;

  private isRecording = false;
  private isMuted = false;
  private outputVolume = 0.9;
  private playbackRate = 1.0;
  private pitchSemitones = 0;
  private vadThreshold = 0.06;
  private bargeInEnabled = true;
  private bargeInSensitivity = 0.34;
  private inputDeviceId = '';
  private outputDeviceId = '';

  // VAD state
  private userSpeaking = false;
  private silenceFrames = 0;
  private bargeInFrames = 0;
  private lastBargeInAt = 0;

  // Exposed real telemetry
  public actualInputSampleRate = 16000;
  public actualOutputSampleRate = 24000;
  public appliedEchoCancellation = false;
  public appliedNoiseSuppression = false;
  public appliedAutoGainControl = false;
  public lastErrorCode: 'denied' | 'unavailable' | 'busy' | 'error' | null = null;

  // Reusable spectrum buffers (zero per-frame GC churn)
  private inputSpectrum = new Uint8Array(64);
  private outputSpectrum = new Uint8Array(64);

  public onAudioChunk?: (base64Pcm16k: string, speechEnd: boolean) => void;
  public onLevels?: (micRms: number, outputRms: number, vadActive: boolean) => void;
  public onBargeIn?: () => void;
  public onPlaybackEnded?: () => void;

  public async listDevices(): Promise<AudioDeviceOption[]> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return [];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'audioinput' || d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          kind: d.kind as 'audioinput' | 'audiooutput',
          label:
            d.label ||
            (d.kind === 'audioinput' ? `Microphone ${idx + 1}` : `Speaker / Output ${idx + 1}`),
        }));
    } catch {
      return [];
    }
  }

  public isPlayingAudio(): boolean {
    return this.activeSources.size > 0;
  }

  public getSpectrumSnapshot(): { input: Uint8Array; output: Uint8Array } {
    if (this.inputAnalyser) {
      this.inputAnalyser.getByteFrequencyData(this.inputSpectrum);
    } else {
      this.inputSpectrum.fill(0);
    }
    if (this.outputAnalyser && this.activeSources.size > 0) {
      this.outputAnalyser.getByteFrequencyData(this.outputSpectrum);
    } else {
      this.outputSpectrum.fill(0);
    }
    return { input: this.inputSpectrum, output: this.outputSpectrum };
  }

  public async startCapture(): Promise<boolean> {
    if (this.isRecording) return true;
    this.lastErrorCode = null;

    if (!navigator.mediaDevices?.getUserMedia) {
      this.lastErrorCode = 'unavailable';
      return false;
    }

    try {
      const audioConstraints: MediaTrackConstraints = {
        channelCount: 1,
        sampleRate: 16000,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(this.inputDeviceId ? { deviceId: { exact: this.inputDeviceId } } : {}),
      };

      this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      const track = this.mediaStream.getAudioTracks()[0];
      const applied = track?.getSettings?.() ?? {};
      this.appliedEchoCancellation = applied.echoCancellation !== false;
      this.appliedNoiseSuppression = applied.noiseSuppression !== false;
      this.appliedAutoGainControl = applied.autoGainControl !== false;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      try {
        this.inputCtx = new AudioCtx({ sampleRate: 16000 });
      } catch {
        this.inputCtx = new AudioCtx();
      }
      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume();
      }
      this.actualInputSampleRate = this.inputCtx.sampleRate;

      this.sourceNode = this.inputCtx.createMediaStreamSource(this.mediaStream);
      this.inputAnalyser = this.inputCtx.createAnalyser();
      this.inputAnalyser.fftSize = 128;
      this.inputAnalyser.smoothingTimeConstant = 0.72;

      this.processorNode = this.inputCtx.createScriptProcessor(2048, 1, 1);

      this.processorNode.onaudioprocess = (event: AudioProcessingEvent) => {
        if (!this.isRecording || this.isMuted) {
          this.onLevels?.(0, this.computeOutputRms(), false);
          return;
        }

        const samples = event.inputBuffer.getChannelData(0);
        const micRms = this.computeFloatRms(samples);
        const outputRms = this.computeOutputRms();

        // Voice Activity Detection + speech-end marker
        let speechEnd = false;
        if (micRms >= this.vadThreshold) {
          this.userSpeaking = true;
          this.silenceFrames = 0;
        } else if (this.userSpeaking) {
          this.silenceFrames += 1;
          // ~500ms of silence after speech signals turn end for latency tracking
          if (this.silenceFrames >= 4) {
            this.userSpeaking = false;
            this.silenceFrames = 0;
            speechEnd = true;
          }
        }

        // Barge-in interruption detection: if ISHA is speaking & user speaks clearly above threshold
        if (this.bargeInEnabled && this.activeSources.size > 0) {
          const threshold = Math.max(this.vadThreshold * 1.8, this.bargeInSensitivity);
          if (micRms >= threshold) {
            this.bargeInFrames += 1;
            const now = Date.now();
            if (this.bargeInFrames >= 2 && now - this.lastBargeInAt > 700) {
              this.lastBargeInAt = now;
              this.bargeInFrames = 0;
              this.clearPlaybackQueue();
              this.onBargeIn?.();
            }
          } else {
            this.bargeInFrames = 0;
          }
        } else {
          this.bargeInFrames = 0;
        }

        this.onLevels?.(micRms, outputRms, this.userSpeaking);

        // Always stream 16kHz PCM continuously (TRUE full-duplex!)
        const downsampled =
          this.actualInputSampleRate !== 16000
            ? this.downsampleBuffer(samples, this.actualInputSampleRate, 16000)
            : samples;
        this.onAudioChunk?.(this.floatToBase64Pcm16(downsampled), speechEnd);
      };

      this.sourceNode.connect(this.inputAnalyser);
      this.sourceNode.connect(this.processorNode);
      // Connect through silent gain to avoid local sidetone echo
      const silentSink = this.inputCtx.createGain();
      silentSink.gain.value = 0;
      this.processorNode.connect(silentSink);
      silentSink.connect(this.inputCtx.destination);

      this.isRecording = true;
      await this.ensureOutputContext();
      return true;
    } catch (err: unknown) {
      this.stopCapture();
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || msg.includes('denied')) {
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
    this.userSpeaking = false;
    this.silenceFrames = 0;
    this.bargeInFrames = 0;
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
    this.mediaStream?.getTracks().forEach((t) => t.stop());
    this.mediaStream = null;
    this.processorNode = null;
    this.sourceNode = null;
    this.inputAnalyser = null;
    if (this.inputCtx) {
      this.inputCtx.close().catch(() => undefined);
      this.inputCtx = null;
    }
    this.onLevels?.(0, this.computeOutputRms(), false);
  }

  private async ensureOutputContext(): Promise<AudioContext> {
    if (!this.outputCtx || this.outputCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try {
        this.outputCtx = new AudioCtx({ sampleRate: 24000 });
      } catch {
        this.outputCtx = new AudioCtx();
      }
      this.actualOutputSampleRate = this.outputCtx.sampleRate;
      this.outputGain = this.outputCtx.createGain();
      this.outputGain.gain.value = this.outputVolume;
      this.outputAnalyser = this.outputCtx.createAnalyser();
      this.outputAnalyser.fftSize = 128;
      this.outputAnalyser.smoothingTimeConstant = 0.7;
      this.outputGain.connect(this.outputAnalyser);
      this.outputAnalyser.connect(this.outputCtx.destination);
      this.nextStartTime = this.outputCtx.currentTime;

      if (this.outputDeviceId) {
        await this.applyOutputDevice(this.outputDeviceId);
      }
    }
    if (this.outputCtx.state === 'suspended') {
      await this.outputCtx.resume().catch(() => undefined);
    }
    return this.outputCtx;
  }

  public async applyOutputDevice(deviceId: string): Promise<boolean> {
    this.outputDeviceId = deviceId;
    if (!this.outputCtx) return true;
    const sinkCapable = this.outputCtx as AudioContext & {
      setSinkId?: (id: string) => Promise<void>;
    };
    if (typeof sinkCapable.setSinkId !== 'function') return false;
    try {
      await sinkCapable.setSinkId(deviceId);
      return true;
    } catch {
      return false;
    }
  }

  public setInputDevice(deviceId: string): void {
    this.inputDeviceId = deviceId;
  }

  public queueBase64Pcm24k(base64: string): void {
    this.ensureOutputContext()
      .then((ctx) => {
        const float32 = this.base64Pcm16ToFloat32(base64);
        if (float32.length === 0) return;

        const buffer = ctx.createBuffer(1, float32.length, 24000);
        buffer.getChannelData(0).set(float32);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = this.playbackRate;
        if (typeof source.detune !== 'undefined') {
          source.detune.value = this.pitchSemitones * 100;
        }
        source.connect(this.outputGain!);

        const now = ctx.currentTime;
        if (this.nextStartTime < now) {
          this.nextStartTime = now + 0.015;
        }

        source.start(this.nextStartTime);
        this.nextStartTime += buffer.duration / this.playbackRate;
        this.activeSources.add(source);

        source.onended = () => {
          this.activeSources.delete(source);
          if (this.activeSources.size === 0) {
            this.onPlaybackEnded?.();
          }
        };
      })
      .catch(() => undefined);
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
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
  }

  public setVolume(percent: number): void {
    this.outputVolume = Math.max(0, Math.min(1, percent / 100));
    if (this.outputGain && this.outputCtx) {
      this.outputGain.gain.setValueAtTime(this.outputVolume, this.outputCtx.currentTime);
    }
  }

  public setPlaybackRate(rate: number): void {
    if (Number.isFinite(rate)) {
      this.playbackRate = Math.max(0.7, Math.min(1.4, rate));
    }
  }

  public setPitchSemitones(semitones: number): void {
    if (Number.isFinite(semitones)) {
      this.pitchSemitones = Math.max(-6, Math.min(6, semitones));
    }
  }

  public setVadThreshold(threshold: number): void {
    if (Number.isFinite(threshold)) {
      this.vadThreshold = Math.max(0.02, Math.min(0.25, threshold));
    }
  }

  public setBargeIn(enabled: boolean, sensitivity: number): void {
    this.bargeInEnabled = enabled;
    if (Number.isFinite(sensitivity)) {
      this.bargeInSensitivity = Math.max(0.15, Math.min(0.75, sensitivity));
    }
  }

  public playChime(kind: 'timer' | 'gentle' | 'halt' = 'gentle'): void {
    this.ensureOutputContext()
      .then((ctx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const now = ctx.currentTime;
        osc.type = 'sine';
        if (kind === 'timer') {
          osc.frequency.setValueAtTime(523.25, now);
          osc.frequency.setValueAtTime(659.25, now + 0.16);
          osc.frequency.setValueAtTime(783.99, now + 0.32);
        } else if (kind === 'halt') {
          osc.frequency.setValueAtTime(340, now);
          osc.frequency.exponentialRampToValueAtTime(210, now + 0.11);
        } else {
          osc.frequency.setValueAtTime(420, now);
          osc.frequency.exponentialRampToValueAtTime(580, now + 0.08);
        }
        const dur = kind === 'timer' ? 0.65 : 0.14;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.07 * this.outputVolume, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      })
      .catch(() => undefined);
  }

  public destroy(): void {
    this.stopCapture();
    this.clearPlaybackQueue();
    if (this.outputCtx) {
      this.outputCtx.close().catch(() => undefined);
      this.outputCtx = null;
    }
  }

  private computeOutputRms(): number {
    if (!this.outputAnalyser || this.activeSources.size === 0) return 0;
    const data = this.outputSpectrum;
    this.outputAnalyser.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    return Math.min(1, sum / (data.length * 140));
  }

  private computeFloatRms(samples: Float32Array): number {
    if (samples.length === 0) return 0;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.min(1, Math.sqrt(sum / samples.length) * 3.1);
  }

  private downsampleBuffer(buffer: Float32Array, inRate: number, outRate: number): Float32Array {
    const ratio = inRate / outRate;
    const len = Math.round(buffer.length / ratio);
    const out = new Float32Array(len);
    let offsetOut = 0;
    let offsetIn = 0;
    while (offsetOut < len) {
      const next = Math.round((offsetOut + 1) * ratio);
      let acc = 0;
      let count = 0;
      for (let i = offsetIn; i < next && i < buffer.length; i++) {
        acc += buffer[i];
        count++;
      }
      out[offsetOut] = count > 0 ? acc / count : 0;
      offsetOut++;
      offsetIn = next;
    }
    return out;
  }

  private floatToBase64Pcm16(samples: Float32Array): string {
    const buf = new ArrayBuffer(samples.length * 2);
    const view = new DataView(buf);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    const bytes = new Uint8Array(buf);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  private base64Pcm16ToFloat32(b64: string): Float32Array {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const count = Math.floor(bytes.length / 2);
    const view = new DataView(bytes.buffer);
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) out[i] = view.getInt16(i * 2, true) / 32768;
    return out;
  }
}
