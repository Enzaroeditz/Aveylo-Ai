/**
 * Offline-first Startup Audio & Cinematic Sound Design Engine.
 * - Zero paid API calls and zero remote network requests.
 * - Local Web Audio synthesized SFX for Scenes 2, 3, 4, 5, and 7.
 * - Automatically ducks SFX volume while the welcome greeting plays.
 * - Greeting priority:
 *     1) Optional local bundled audio (assets/audio/aveylo_welcome.wav)
 *     2) Offline Android native TTS (speakNativeText)
 *     3) Browser SpeechSynthesis with natural pause
 *     4) Silent visual completion
 */

import {
  isAndroidNativeHost,
  speakNativeText,
  stopNativeSpeech,
  testWelcomeVoiceNative,
} from '../bridge/moshiNativeBridge';
import type { StartupGreetingVoice } from '../utils/hologramSettings';
import {
  getGreetingEnvelopeAmplitude,
  STARTUP_GREETING_PART_1,
  STARTUP_GREETING_PART_2,
  STARTUP_GREETING_PAUSE_MS,
  STARTUP_GREETING_TEXT,
} from './startupManager';

export interface StartupAudioOptions {
  sfxEnabled: boolean;
  voiceEnabled: boolean;
  volume: number; // 0..1
  greetingVoice: StartupGreetingVoice;
  preferredAppVoiceName?: string;
}

export class StartupAudioEngine {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserData: Uint8Array<ArrayBuffer> | null = null;
  private activeNodes: AudioNode[] = [];
  private timers: number[] = [];
  private fetchAbort: AbortController | null = null;
  private stopped = false;
  private greetingStartedAt: number | null = null;
  private usingRealAnalyser = false;
  private greetingPlayed = false;
  private baseVolume = 0.85;

  constructor(private readonly options: StartupAudioOptions) {
    this.baseVolume = Math.max(0, Math.min(1, options.volume));
  }

  private ensureContext(): AudioContext | null {
    if (this.stopped || typeof window === 'undefined') return null;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    }
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      this.ctx = new AudioCtor();
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = Math.max(0.001, this.baseVolume * 0.42);
      this.sfxBus.connect(this.ctx.destination);
      return this.ctx;
    } catch {
      return null;
    }
  }

  private scheduleTimer(fn: () => void, ms: number): void {
    if (this.stopped) return;
    const id = window.setTimeout(() => {
      if (!this.stopped) fn();
    }, ms);
    this.timers.push(id);
  }

  private duckSfx(active: boolean): void {
    if (!this.ctx || !this.sfxBus) return;
    try {
      const now = this.ctx.currentTime;
      const target = active
        ? Math.max(0.001, this.baseVolume * 0.1)
        : Math.max(0.001, this.baseVolume * 0.36);
      this.sfxBus.gain.cancelScheduledValues(now);
      this.sfxBus.gain.setTargetAtTime(target, now, 0.08);
    } catch {
      // ignore
    }
  }

  /**
   * Scene 2 — Soft glass appearance tone when official logo pops in.
   */
  playLogoAppear(): void {
    if (!this.options.sfxEnabled || this.stopped || this.baseVolume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    try {
      const now = ctx.currentTime;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.24, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
      g.connect(this.sfxBus);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(528, now);
      osc1.frequency.exponentialRampToValueAtTime(660, now + 0.7);
      osc1.connect(g);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(1056, now);
      const subGain = ctx.createGain();
      subGain.gain.value = 0.22;
      osc2.connect(subGain);
      subGain.connect(g);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 1.0);
      osc2.stop(now + 1.0);
      this.activeNodes.push(osc1, osc2);
    } catch {
      // ignore autoplay blocks
    }
  }

  /**
   * Scene 3 — Subtle futuristic electronic energy sweep tracing the A ribbon.
   */
  playEnergySweep(): void {
    if (!this.options.sfxEnabled || this.stopped || this.baseVolume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    try {
      const now = ctx.currentTime;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 3.2;
      filter.frequency.setValueAtTime(280, now);
      filter.frequency.exponentialRampToValueAtTime(2200, now + 0.65);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.26, now + 0.16);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(360, now + 0.72);

      osc.connect(filter);
      filter.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.9);
      this.activeNodes.push(osc);
    } catch {
      // ignore
    }
  }

  /**
   * Scene 4 — Smooth spatial whoosh as the camera accelerates through the A.
   */
  playCameraZoom(): void {
    if (!this.options.sfxEnabled || this.stopped || this.baseVolume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    try {
      const now = ctx.currentTime;
      const bufferLen = Math.floor(ctx.sampleRate * 0.95);
      const buffer = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferLen; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.65;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.6;
      filter.frequency.setValueAtTime(190, now);
      filter.frequency.exponentialRampToValueAtTime(1650, now + 0.55);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.92);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.32, now + 0.42);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.94);

      noise.connect(filter);
      filter.connect(g);
      g.connect(this.sfxBus);
      noise.start(now);
      noise.stop(now + 0.95);
      this.activeNodes.push(noise);
    } catch {
      // ignore
    }
  }

  /**
   * Scene 5 — Controlled deep digital resonance as the AI orb coalesces.
   */
  playOrbForm(): void {
    if (!this.options.sfxEnabled || this.stopped || this.baseVolume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    try {
      const now = ctx.currentTime;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.34, now + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);
      g.connect(this.sfxBus);

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(118, now);
      sub.frequency.exponentialRampToValueAtTime(64, now + 0.85);
      sub.connect(g);

      const chime = ctx.createOscillator();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(440, now + 0.1);
      chime.frequency.exponentialRampToValueAtTime(880, now + 0.6);
      const chimeGain = ctx.createGain();
      chimeGain.gain.value = 0.16;
      chime.connect(chimeGain);
      chimeGain.connect(g);

      sub.start(now);
      chime.start(now + 0.1);
      sub.stop(now + 1.1);
      chime.stop(now + 0.95);
      this.activeNodes.push(sub, chime);
    } catch {
      // ignore
    }
  }

  /**
   * Scene 7 — Subtle harmonic completion tone when handing off to home screen.
   */
  playHomeComplete(): void {
    if (!this.options.sfxEnabled || this.stopped || this.baseVolume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    try {
      const now = ctx.currentTime;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.2, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
      g.connect(this.sfxBus);

      const freqs = [392, 587.33];
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now);
        osc.connect(g);
        osc.start(now);
        osc.stop(now + 0.75);
        this.activeNodes.push(osc);
      }
    } catch {
      // ignore
    }
  }

  /**
   * Scene 6 — Plays exact offline greeting: "Welcome, Sir. How can I help you?"
   * Runs at most once per startup sequence. Never hits any external API.
   */
  async playGreeting(): Promise<void> {
    if (this.stopped || this.greetingPlayed || !this.options.voiceEnabled || this.baseVolume <= 0.01) {
      return;
    }
    this.greetingPlayed = true;
    this.greetingStartedAt = performance.now();
    this.duckSfx(true);

    // 1. On Android APK, speak immediately via pre-warmed offline native TTS (zero network/API delay)
    if (isAndroidNativeHost()) {
      const prefersMale = this.options.greetingVoice !== 'soft_female';
      if (prefersMale) {
        const res = testWelcomeVoiceNative(STARTUP_GREETING_TEXT);
        if (res?.ok) {
          this.scheduleTimer(() => this.duckSfx(false), 2600);
          return;
        }
      }
      const rate = this.options.greetingVoice === 'deep_male' ? 0.92 : 0.98;
      const ack = speakNativeText(STARTUP_GREETING_TEXT, {
        language: 'en-US',
        speechRate: rate,
      });
      if (ack.ok) {
        this.scheduleTimer(() => this.duckSfx(false), 2600);
        return;
      }
    }

    // 2. Try optional local bundled WAV recording (zero network)
    const playedBundled = await this.tryPlayBundledWav();
    if (playedBundled || this.stopped) return;

    // 3. Browser SpeechSynthesis offline fallback with natural pause
    this.playWebSpeechGreeting();
  }

  private async tryPlayBundledWav(): Promise<boolean> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
    try {
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || './';
      const normalized = base.endsWith('/') ? base : `${base}/`;
      const url = `${normalized}assets/audio/aveylo_welcome.wav`;
      this.fetchAbort = new AbortController();
      const timeout = window.setTimeout(() => this.fetchAbort?.abort(), 350);
      const res = await fetch(url, { signal: this.fetchAbort.signal });
      window.clearTimeout(timeout);
      if (!res.ok) return false;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/html')) return false;

      const arr = await res.arrayBuffer();
      if (this.stopped || arr.byteLength < 1024) return false;

      const ctx = this.ensureContext();
      if (!ctx) return false;

      const audioBuffer = await ctx.decodeAudioData(arr);
      if (this.stopped) return false;

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;

      const gain = ctx.createGain();
      gain.gain.value = this.baseVolume;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      this.analyser = analyser;
      this.analyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.usingRealAnalyser = true;

      src.connect(gain);
      gain.connect(analyser);
      analyser.connect(ctx.destination);
      src.onended = () => {
        this.usingRealAnalyser = false;
        this.duckSfx(false);
      };
      this.greetingStartedAt = performance.now();
      src.start(0);
      this.activeNodes.push(src);
      return true;
    } catch {
      return false;
    }
  }

  private pickVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
    if (!voices.length) return null;
    const pref = this.options.greetingVoice;
    const lower = (s: string) => s.toLowerCase();

    if (pref === 'follow_selected' && this.options.preferredAppVoiceName) {
      const target = lower(this.options.preferredAppVoiceName);
      const exact = voices.find((v) => lower(v.name).includes(target));
      if (exact) return exact;
    }

    const english = voices.filter((v) => lower(v.lang).startsWith('en'));
    const pool = english.length ? english : voices;

    if (pref === 'soft_female') {
      return (
        pool.find((v) => /female|samantha|victoria|karen|zira|aria|neerja|heera|veena/i.test(v.name)) ||
        pool[0]
      );
    }

    if (pref === 'deep_male' || pref === 'follow_selected') {
      return (
        pool.find((v) => /male|daniel|david|mark|alex|rishi|prabhat|guy|george|arthur|oliver/i.test(v.name)) ||
        pool[0]
      );
    }

    return pool[0];
  }

  private playWebSpeechGreeting(): void {
    try {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        this.scheduleTimer(() => this.duckSfx(false), 2400);
        return;
      }
      const synth = window.speechSynthesis;
      synth.cancel();

      const voices = synth.getVoices?.() || [];
      const chosen = this.pickVoice(voices);
      const isDeepMale =
        this.options.greetingVoice === 'deep_male' ||
        this.options.greetingVoice === 'follow_selected';

      const makeUtter = (text: string): SpeechSynthesisUtterance => {
        const u = new SpeechSynthesisUtterance(text);
        if (chosen) u.voice = chosen;
        u.lang = chosen?.lang || 'en-IN';
        u.volume = this.baseVolume;
        u.rate = isDeepMale ? 0.93 : 0.98;
        u.pitch =
          this.options.greetingVoice === 'soft_female'
            ? 1.06
            : isDeepMale
              ? 0.86
              : 1.0;
        return u;
      };

      const u1 = makeUtter(STARTUP_GREETING_PART_1);
      u1.onend = () => {
        if (this.stopped) return;
        this.scheduleTimer(() => {
          if (this.stopped) return;
          try {
            const u2 = makeUtter(STARTUP_GREETING_PART_2);
            u2.onend = () => this.duckSfx(false);
            u2.onerror = () => this.duckSfx(false);
            synth.speak(u2);
          } catch {
            this.duckSfx(false);
          }
        }, STARTUP_GREETING_PAUSE_MS);
      };
      u1.onerror = () => this.duckSfx(false);
      synth.speak(u1);
    } catch {
      this.duckSfx(false);
    }
  }

  /**
   * Returns current normalized amplitude (0..1) synchronized to the greeting voice.
   */
  getAmplitude(nowMs: number = performance.now()): number {
    if (this.stopped || this.greetingStartedAt === null) return 0;

    if (this.usingRealAnalyser && this.analyser && this.analyserData) {
      try {
        this.analyser.getByteTimeDomainData(this.analyserData);
        let sum = 0;
        for (let i = 0; i < this.analyserData.length; i++) {
          const n = (this.analyserData[i] - 128) / 128;
          sum += n * n;
        }
        const rms = Math.sqrt(sum / this.analyserData.length);
        return Math.min(1, rms * 3.4);
      } catch {
        // fall through to envelope
      }
    }

    return getGreetingEnvelopeAmplitude(nowMs - this.greetingStartedAt);
  }

  stopAll(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.usingRealAnalyser = false;

    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers = [];

    try {
      this.fetchAbort?.abort();
    } catch {
      // ignore
    }
    this.fetchAbort = null;

    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }

    if (isAndroidNativeHost()) {
      try {
        stopNativeSpeech();
      } catch {
        // ignore
      }
    }

    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeNodes = [];

    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.sfxBus = null;
    this.analyser = null;
    this.analyserData = null;
  }
}
