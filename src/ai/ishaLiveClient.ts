import type {
  IshaLanguage,
  IshaMemoryItem,
  IshaResponseLength,
  IshaSpeakingStyle,
  IshaVoiceName,
} from '../types/isha';
import { connectionManager } from '../services/connectionManager';
import { classifyVoiceError, computeBackoffWithJitterMs } from './voiceStateMachine';

export interface IshaLiveConfig {
  userName: string;
  nickname: string;
  voice: IshaVoiceName;
  speakingStyle: IshaSpeakingStyle;
  preferredLanguage: IshaLanguage;
  responseLength: IshaResponseLength;
  speechRate: number;
  expressiveness: number;
  incognito: boolean;
  interests: string[];
  memories: IshaMemoryItem[];
  recentHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export interface IshaLiveCallbacks {
  onSetupComplete?: (meta: { connectMs: number; model: string; voice: string }) => void;
  onAudioData?: (base64Pcm24k: string, latencyMs?: number) => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onInterrupted?: () => void;
  onTurnComplete?: () => void;
  onError?: (err: { code: string; message: string; hint?: string }) => void;
  onReconnecting?: (attempt: number, maxAttempts: number) => void;
  onDisconnected?: (reason?: string) => void;
}

export class IshaLiveClient {
  private ws: WebSocket | null = null;
  private callbacks: IshaLiveCallbacks = {};
  private lastConfig: IshaLiveConfig | null = null;
  private manualClose = false;
  private reconnectAttempts = 0;
  private maxReconnects = 4;
  private reconnectTimer: number | null = null;
  private preSetupAudio: string[] = [];

  public isConnected = false;
  public isSetupComplete = false;

  public setCallbacks(cb: IshaLiveCallbacks): void {
    this.callbacks = cb;
  }

  public connect(config: IshaLiveConfig, isRetry = false): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.lastConfig = config;
    if (!isRetry) {
      this.manualClose = false;
      this.reconnectAttempts = 0;
    }
    this.isSetupComplete = false;
    this.preSetupAudio = [];

    const url = connectionManager.resolveWebSocketUrl('/ws/live');
    if (!url) {
      this.manualClose = true;
      this.callbacks.onError?.({
        code: 'STANDALONE_NO_BACKEND',
        message: 'No WebSocket voice backend is configured. Use Android Native Voice or Backup Voice.',
      });
      this.callbacks.onDisconnected?.('No backend configured');
      return;
    }
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.isConnected = true;
      this.reconnectAttempts = 0;
      ws.send(
        JSON.stringify({
          type: 'connect',
          config: {
            persona: 'aveylo',
            ...config,
            memories: config.incognito ? [] : config.memories.slice(0, 20),
          },
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type?: string;
          data?: string;
          text?: string;
          code?: string;
          message?: string;
          hint?: string;
          reason?: string;
          connectMs?: number;
          latencyMs?: number;
          model?: string;
          voice?: string;
        };

        switch (msg.type) {
          case 'setupComplete':
            this.isSetupComplete = true;
            for (const chunk of this.preSetupAudio) {
              this.sendRawAudio(chunk, false);
            }
            this.preSetupAudio = [];
            this.callbacks.onSetupComplete?.({
              connectMs: msg.connectMs ?? 0,
              model: msg.model ?? 'models/gemini-2.5-flash-native-audio-preview-12-2025',
              voice: msg.voice ?? config.voice,
            });
            break;
          case 'audio':
            if (msg.data) {
              this.callbacks.onAudioData?.(msg.data, msg.latencyMs);
            }
            break;
          case 'inputTranscript':
            if (msg.text) this.callbacks.onInputTranscript?.(msg.text);
            break;
          case 'outputTranscript':
            if (msg.text) this.callbacks.onOutputTranscript?.(msg.text);
            break;
          case 'interrupted':
            this.callbacks.onInterrupted?.();
            break;
          case 'turnComplete':
            this.callbacks.onTurnComplete?.();
            break;
          case 'error': {
            const code = msg.code || 'LIVE_ERROR';
            const classified = classifyVoiceError(code, msg.message);
            this.callbacks.onError?.({
              code: classified.code,
              message: msg.message || classified.message,
              hint: msg.hint,
            });
            // Non-retryable credential/billing/quota/model errors disable auto-reconnect immediately
            if (classified.permanent) {
              this.manualClose = true;
              if (this.reconnectTimer !== null) {
                window.clearTimeout(this.reconnectTimer);
                this.reconnectTimer = null;
              }
            }
            break;
          }
          case 'closed':
            this.isConnected = false;
            this.isSetupComplete = false;
            if (!this.manualClose) {
              this.scheduleReconnect(msg.reason);
            } else {
              this.callbacks.onDisconnected?.(msg.reason);
            }
            break;
        }
      } catch {
        // ignore malformed frame
      }
    };

    ws.onerror = () => {
      this.isConnected = false;
      this.isSetupComplete = false;
    };

    ws.onclose = () => {
      this.ws = null;
      this.isConnected = false;
      this.isSetupComplete = false;
      if (!this.manualClose) {
        this.scheduleReconnect('Connection interrupted');
      } else {
        this.callbacks.onDisconnected?.('Ended by user');
      }
    };
  }

  private scheduleReconnect(reason?: string): void {
    if (!this.lastConfig || this.manualClose) {
      this.callbacks.onDisconnected?.(reason);
      return;
    }
    if (this.reconnectAttempts >= this.maxReconnects) {
      this.callbacks.onDisconnected?.(reason || 'Could not reconnect to voice engine.');
      return;
    }
    this.reconnectAttempts += 1;
    const delayMs = computeBackoffWithJitterMs(this.reconnectAttempts, { baseMs: 650, maxMs: 8000 });
    this.callbacks.onReconnecting?.(this.reconnectAttempts, this.maxReconnects);
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.manualClose && this.lastConfig) {
        this.connect(this.lastConfig, true);
      }
    }, delayMs);
  }

  public sendAudioChunk(base64Pcm16k: string, speechEnd = false): void {
    if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (!this.isSetupComplete) {
      this.preSetupAudio.push(base64Pcm16k);
      if (this.preSetupAudio.length > 40) this.preSetupAudio.shift();
      return;
    }
    this.sendRawAudio(base64Pcm16k, speechEnd);
  }

  private sendRawAudio(data: string, speechEnd: boolean): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'audio', data, ...(speechEnd ? { speechEnd: true } : {}) }));
  }

  public sendVideoFrame(base64Jpeg: string): void {
    if (!this.isConnected || !this.isSetupComplete || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this.ws.send(JSON.stringify({ type: 'video', data: base64Jpeg, mimeType: 'image/jpeg' }));
  }

  public sendText(text: string): void {
    if (!this.isConnected || !this.isSetupComplete || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this.ws.send(JSON.stringify({ type: 'text', text }));
  }

  public sendContextUpdate(config: Partial<IshaLiveConfig>): void {
    if (!this.isConnected || !this.isSetupComplete || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this.ws.send(JSON.stringify({ type: 'contextUpdate', config }));
  }

  public interrupt(): void {
    if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'interrupt' }));
  }

  public disconnect(): void {
    this.manualClose = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.isConnected = false;
    this.isSetupComplete = false;
    this.preSetupAudio = [];
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'disconnect' }));
      }
      this.ws.close(1000, 'User ended session');
      this.ws = null;
    }
  }
}
