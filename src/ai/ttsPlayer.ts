/**
 * Low-latency Gemini TTS sentence queue player with Web Audio RMS hologram sync,
 * barge-in cancellation, and optional browser system TTS fallback.
 */

import { connectionManager } from '../services/connectionManager';

export interface SpeakQueueOptions {
  voice?: string;
  language?: 'hinglish' | 'hi' | 'en' | 'bn';
  style?: string;
  allowSystemFallback?: boolean;
  onRms?: (rms: number) => void;
  onSpeakingChange?: (speaking: boolean) => void;
  onFallbackNotice?: (msg: string) => void;
}

const ABBREVIATIONS = /\b(?:dr|mr|mrs|ms|prof|sr|jr|vs|etc|e\.g|i\.e|no|st|rd|fig)$/i;

/**
 * Splits streaming text into speakable sentences while preserving code blocks, numbers, and abbreviations.
 */
export function splitIntoSpeakableSentences(buffer: string, flushAll = false): {
  ready: string[];
  remainder: string;
} {
  const ready: string[] = [];
  let remainder = buffer;

  // Strip fenced code blocks from spoken queue so Aveylo does not read punctuation noise
  const cleaned = remainder.replace(/```[\s\S]*?```/g, ' (code snippet shown on screen) ');
  if (cleaned !== remainder) {
    remainder = cleaned;
  }

  const endRegex = /([.!?।]+)(\s+|$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = endRegex.exec(remainder)) !== null) {
    const endPos = match.index + match[0].length;
    const candidate = remainder.slice(lastIndex, match.index + match[1].length).trim();

    if (!flushAll && !match[2]) {
      // Wait for trailing whitespace or end-of-turn flush
      break;
    }
    if (match[1] === '.') {
      const beforeDot = remainder.slice(lastIndex, match.index).trim();
      if (ABBREVIATIONS.test(beforeDot)) continue;
      // Avoid splitting decimal numbers like 3.14
      if (/\d$/.test(beforeDot) && /^\d/.test(remainder.slice(match.index + 1))) continue;
    }

    if (candidate.length >= 2) {
      ready.push(candidate.replace(/[*#_`~>]/g, '').trim());
    }
    lastIndex = endPos;
  }

  const rest = remainder.slice(lastIndex);
  if (flushAll && rest.trim().length > 0) {
    ready.push(rest.replace(/[*#_`~>]/g, '').trim());
    return { ready, remainder: '' };
  }
  return { ready, remainder: rest };
}

class GeminiTtsQueuePlayer {
  private queue: Array<{ text: string; opts: SpeakQueueOptions; gen: number }> = [];
  private isProcessing = false;
  private generation = 0;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeAbort: AbortController | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rmsRaf: number | null = null;
  private warnedFallback = false;

  private ensureContext(): AudioContext {
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.connect(this.audioCtx.destination);
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private startRmsMeter(onRms?: (rms: number) => void): void {
    if (!onRms || !this.analyser) return;
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    const tick = () => {
      if (!this.analyser) return;
      this.analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.min(1, Math.sqrt(sum / data.length) * 3.2);
      onRms(rms);
      this.rmsRaf = requestAnimationFrame(tick);
    };
    this.stopRmsMeter();
    this.rmsRaf = requestAnimationFrame(tick);
  }

  private stopRmsMeter(onRms?: (rms: number) => void): void {
    if (this.rmsRaf !== null) {
      cancelAnimationFrame(this.rmsRaf);
      this.rmsRaf = null;
    }
    onRms?.(0);
  }

  public enqueue(text: string, opts: SpeakQueueOptions): void {
    const clean = text.trim();
    if (!clean) return;
    this.queue.push({ text: clean, opts, gen: this.generation });
    if (!this.isProcessing) {
      void this.drain();
    }
  }

  public cancel(onRms?: (rms: number) => void, onSpeakingChange?: (s: boolean) => void): void {
    this.generation += 1;
    this.queue = [];
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.stop();
      } catch {
        // already stopped
      }
      this.activeSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.stopRmsMeter(onRms);
    onSpeakingChange?.(false);
    this.isProcessing = false;
  }

  public resetFallbackWarning(): void {
    this.warnedFallback = false;
  }

  private async playBase64Audio(base64: string, opts: SpeakQueueOptions, gen: number): Promise<void> {
    if (gen !== this.generation) return;
    const ctx = this.ensureContext();
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
    if (gen !== this.generation) return;

    await new Promise<void>((resolve) => {
      const source = ctx.createBufferSource();
      source.buffer = decoded;
      if (this.analyser) {
        source.connect(this.analyser);
      } else {
        source.connect(ctx.destination);
      }
      this.activeSource = source;
      this.startRmsMeter(opts.onRms);
      source.onended = () => {
        if (this.activeSource === source) this.activeSource = null;
        this.stopRmsMeter(opts.onRms);
        resolve();
      };
      source.start(0);
    });
  }

  private speakSystemFallback(text: string, opts: SpeakQueueOptions, gen: number): Promise<void> {
    return new Promise((resolve) => {
      if (gen !== this.generation || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = opts.language === 'hi' ? 'hi-IN' : opts.language === 'bn' ? 'bn-IN' : 'en-IN';
      utter.rate = 1.0;
      const voices = window.speechSynthesis.getVoices();
      const female = voices.find(
        (v) =>
          v.lang.startsWith(utter.lang.slice(0, 2)) &&
          /female|samantha|lekha|veena|zira|heera|aditi|kavya/i.test(v.name)
      );
      if (female) utter.voice = female;
      opts.onRms?.(0.38);
      utter.onend = () => {
        opts.onRms?.(0);
        resolve();
      };
      utter.onerror = () => {
        opts.onRms?.(0);
        resolve();
      };
      window.speechSynthesis.speak(utter);
    });
  }

  private async drain(): Promise<void> {
    this.isProcessing = true;
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      if (item.gen !== this.generation) continue;
      item.opts.onSpeakingChange?.(true);

      const controller = new AbortController();
      this.activeAbort = controller;
      try {
        const ttsUrl = connectionManager.resolveApiUrl('/api/tts/speak');
        if (!ttsUrl) {
          throw new Error('Standalone mode: using device TTS fallback');
        }
        const res = await fetch(ttsUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: item.text,
            voice: item.opts.voice || 'Leda',
            language: item.opts.language || 'hinglish',
            style: item.opts.style,
          }),
        });
        if (item.gen !== this.generation) break;
        if (!res.ok) {
          throw new Error(`TTS HTTP ${res.status}`);
        }
        const json = (await res.json()) as { audioBase64?: string };
        if (json.audioBase64) {
          await this.playBase64Audio(json.audioBase64, item.opts, item.gen);
        } else {
          throw new Error('Empty audio payload.');
        }
      } catch (err) {
        if (item.gen !== this.generation) break;
        if (item.opts.allowSystemFallback) {
          if (!this.warnedFallback) {
            this.warnedFallback = true;
            item.opts.onFallbackNotice?.('Gemini voice temporarily unavailable — using device voice fallback.');
          }
          await this.speakSystemFallback(item.text, item.opts, item.gen);
        } else if (!this.warnedFallback) {
          this.warnedFallback = true;
          item.opts.onFallbackNotice?.('Gemini voice unavailable. Response displayed as text.');
        }
      } finally {
        if (this.activeAbort === controller) this.activeAbort = null;
      }
    }
    this.isProcessing = false;
    this.stopRmsMeter();
  }

  public async playTestWavBase64(base64: string, onRms?: (rms: number) => void): Promise<void> {
    this.cancel(onRms);
    await this.playBase64Audio(base64, { onRms }, this.generation);
  }
}

export const geminiTtsPlayer = new GeminiTtsQueuePlayer();
