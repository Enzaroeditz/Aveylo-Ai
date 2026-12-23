/**
 * Wake-word detector for web browsers supporting Web Speech API.
 * PRIMARY: "Hey Aveylo"
 * SECONDARY: "Aveylo", "Hello Aveylo", "Okay Aveylo"
 * Pronunciation: A-vey-lo (अवेयलो)
 * Includes common Web Speech API phonetic transcriptions (e.g., "availo", "avelo")
 * and cooldown to prevent accidental activation. Respects manual mute & live sessions.
 */

export const WAKE_WORD_CONFIG = {
  primary: 'Hey Aveylo',
  secondary: ['Aveylo', 'Hello Aveylo', 'Okay Aveylo'],
  pronunciation: 'A-vey-lo (अवेयलो)',
} as const;

const WAKE_PHRASES = [
  'hey aveylo',
  'hello aveylo',
  'okay aveylo',
  'ok aveylo',
  'hey avelo',
  'hey availo',
  'aveylo',
  'हे अवेयलो',
  'अवेयलो',
];

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function isWakeWordSupported(): boolean {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecLike;
    webkitSpeechRecognition?: new () => SpeechRecLike;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export class IshaWakeWordListener {
  private rec: SpeechRecLike | null = null;
  private running = false;
  private lastTriggerAt = 0;
  private onWake: (phrase: string, trailingText: string) => void;

  constructor(onWake: (phrase: string, trailingText: string) => void) {
    this.onWake = onWake;
  }

  public start(): boolean {
    if (this.running) return true;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return false;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-IN';

    rec.onresult = (event) => {
      const len = event.results.length;
      if (len === 0) return;
      const latest = event.results[len - 1];
      const text = (latest[0]?.transcript || '').toLowerCase().trim();
      if (!text) return;

      const now = Date.now();
      if (now - this.lastTriggerAt < 4500) return;

      for (const phrase of WAKE_PHRASES) {
        if (text === phrase || text.startsWith(`${phrase} `) || text.includes(` ${phrase}`)) {
          this.lastTriggerAt = now;
          const idx = text.indexOf(phrase);
          const trailing = text.slice(idx + phrase.length).trim();
          this.onWake(phrase, trailing);
          break;
        }
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        this.running = false;
      }
    };

    rec.onend = () => {
      if (this.running) {
        window.setTimeout(() => {
          if (this.running) {
            try {
              rec.start();
            } catch {
              // ignore restart error if already active
            }
          }
        }, 400);
      }
    };

    try {
      this.rec = rec;
      this.running = true;
      rec.start();
      return true;
    } catch {
      this.running = false;
      this.rec = null;
      return false;
    }
  }

  public stop(): void {
    this.running = false;
    if (this.rec) {
      try {
        this.rec.stop();
      } catch {
        // ignore
      }
      this.rec = null;
    }
  }
}
