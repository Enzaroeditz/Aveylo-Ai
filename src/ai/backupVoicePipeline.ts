import {
  isAndroidNativeHost,
  speakNativeText,
  stopNativeSpeech,
} from '../bridge/moshiNativeBridge';
import type { VoiceEngineState } from './voiceStateMachine';

export type BackupVoiceEngineName = 'Android TTS' | 'Browser Speech';

interface WebSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface WebSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((ev: WebSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechCtor = new () => WebSpeechRecognition;

export interface BackupVoiceCallbacks {
  onStateChange?: (state: VoiceEngineState, engine: BackupVoiceEngineName) => void;
  onTranscriptFinal?: (text: string) => void;
  onTranscriptInterim?: (text: string) => void;
  onError?: (message: string) => void;
}

export function mapLanguageToBcp47(lang: 'hinglish' | 'hi' | 'en' | 'bn'): string {
  switch (lang) {
    case 'hi':
      return 'hi-IN';
    case 'bn':
      return 'bn-IN';
    case 'en':
      return 'en-IN';
    case 'hinglish':
    default:
      return 'en-IN';
  }
}

export function getBackupVoiceEngineName(): BackupVoiceEngineName {
  return isAndroidNativeHost() ? 'Android TTS' : 'Browser Speech';
}

export function speakWithBackupEngine(
  text: string,
  options: {
    language: 'hinglish' | 'hi' | 'en' | 'bn';
    speechRate?: number;
    onStart?: () => void;
    onEnd?: () => void;
  }
): BackupVoiceEngineName {
  const clean = text.trim();
  if (!clean) {
    options.onEnd?.();
    return getBackupVoiceEngineName();
  }

  if (isAndroidNativeHost()) {
    options.onStart?.();
    const ack = speakNativeText(clean, {
      language: options.language,
      speechRate: options.speechRate ?? 1.0,
    });
    if (ack.ok) {
      // Rough fallback timer so UI returns to idle after native utterance finishes
      const estimatedMs = Math.min(16_000, Math.max(1200, clean.length * 65));
      window.setTimeout(() => options.onEnd?.(), estimatedMs);
      return 'Android TTS';
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = mapLanguageToBcp47(options.language);
      utter.rate = Math.min(1.4, Math.max(0.75, options.speechRate ?? 1.0));
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang.toLowerCase().startsWith(utter.lang.slice(0, 2).toLowerCase())) ||
        voices.find((v) => /female|samantha|zira|google.*hindi|india/i.test(v.name));
      if (preferred) utter.voice = preferred;
      utter.onstart = () => options.onStart?.();
      utter.onend = () => options.onEnd?.();
      utter.onerror = () => options.onEnd?.();
      window.speechSynthesis.speak(utter);
      return 'Browser Speech';
    } catch {
      options.onEnd?.();
    }
  }

  options.onEnd?.();
  return 'Browser Speech';
}

export function stopBackupSpeech(): void {
  if (isAndroidNativeHost()) {
    stopNativeSpeech();
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export class BackupVoicePipeline {
  private recognition: WebSpeechRecognition | null = null;
  private active = false;
  private callbacks: BackupVoiceCallbacks = {};
  private language: 'hinglish' | 'hi' | 'en' | 'bn' = 'hinglish';

  public isRunning(): boolean {
    return this.active;
  }

  public getEngineName(): BackupVoiceEngineName {
    return getBackupVoiceEngineName();
  }

  public isRecognitionSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
    };
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }

  public start(language: 'hinglish' | 'hi' | 'en' | 'bn', callbacks: BackupVoiceCallbacks): boolean {
    this.callbacks = callbacks;
    this.language = language;
    const engine = this.getEngineName();

    if (!this.isRecognitionSupported()) {
      callbacks.onError?.('Speech recognition is unavailable in this browser. Type your message and Aveylo will reply using ' + engine + '.');
      callbacks.onStateChange?.('ERROR', engine);
      return false;
    }

    const w = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return false;

    this.stop();
    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = mapLanguageToBcp47(this.language);

    rec.onstart = () => {
      this.active = true;
      this.callbacks.onStateChange?.('LISTENING', engine);
    };

    rec.onresult = (ev) => {
      let interim = '';
      let finalChunk = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const transcript = res[0]?.transcript || '';
        if (res.isFinal) finalChunk += transcript;
        else interim += transcript;
      }
      if (interim.trim()) {
        this.callbacks.onTranscriptInterim?.(interim.trim());
      }
      if (finalChunk.trim()) {
        this.callbacks.onStateChange?.('UNDERSTANDING', engine);
        this.callbacks.onTranscriptFinal?.(finalChunk.trim());
      }
    };

    rec.onerror = (ev) => {
      this.active = false;
      const err = ev.error || 'recognition_error';
      if (err === 'aborted' || err === 'no-speech') {
        this.callbacks.onStateChange?.('IDLE', engine);
        return;
      }
      this.callbacks.onError?.(
        err === 'not-allowed'
          ? 'Microphone permission denied for Backup Voice recognition.'
          : `Backup voice recognition error: ${err}.`
      );
      this.callbacks.onStateChange?.('ERROR', engine);
    };

    rec.onend = () => {
      this.active = false;
      this.recognition = null;
    };

    try {
      this.recognition = rec;
      rec.start();
      return true;
    } catch {
      this.active = false;
      callbacks.onError?.('Could not start Backup Voice microphone.');
      callbacks.onStateChange?.('ERROR', engine);
      return false;
    }
  }

  public stop(): void {
    this.active = false;
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
    stopBackupSpeech();
  }
}
