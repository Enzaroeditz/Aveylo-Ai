import type {
  MemoryEntry,
  ModelOption,
  OrbIntensity,
  PersonalityMode,
  PreferredLanguage,
  ResponseLength,
  VoiceName,
  VoiceStyle,
} from '../types/moshi';

export interface LiveHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface GeminiLiveCallbacks {
  onSetupComplete?: () => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onAudioData?: (base64Pcm24k: string) => void;
  onTurnComplete?: () => void;
  onInterrupted?: () => void;
  onError?: (message: string) => void;
  onDisconnected?: (reason?: string) => void;
}

export interface LiveSessionConfig {
  modelOption: ModelOption;
  voice: VoiceName;
  voiceStyle?: VoiceStyle;
  userName: string;
  personality: PersonalityMode;
  preferredLanguage?: PreferredLanguage;
  responseLength?: ResponseLength;
  speechRate?: number;
  orbIntensity?: OrbIntensity;
  zenMode?: boolean;
  soundEffects?: boolean;
  reducedMotion?: boolean;
  overlayEnabled?: boolean;
  wakeWordEnabled?: boolean;
  memories?: MemoryEntry[];
  recentHistory?: LiveHistoryTurn[];
}

export class GeminiLiveBridgeClient {
  private ws: WebSocket | null = null;
  private callbacks: GeminiLiveCallbacks = {};
  public isConnected = false;
  public isSetupComplete = false;
  private isSpeaking = false;
  private manualDisconnect = false;
  private keepaliveTimer: number | null = null;
  private audioBuffer: string[] = [];

  public setCallbacks(callbacks: GeminiLiveCallbacks): void {
    this.callbacks = callbacks;
  }

  public connect(config: LiveSessionConfig): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.manualDisconnect = false;
    this.isSetupComplete = false;
    this.isSpeaking = false;
    this.audioBuffer = [];

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws/live`;

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.isConnected = true;
      ws.send(
        JSON.stringify({
          type: 'connect',
          config,
        })
      );
      this.startKeepalive();
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type?: string;
          data?: string;
          text?: string;
          message?: string;
          reason?: string;
        };

        switch (msg.type) {
          case 'setupComplete': {
            this.isSetupComplete = true;
            for (const chunk of this.audioBuffer) {
              this.sendRawAudioChunk(chunk);
            }
            this.audioBuffer = [];
            this.callbacks.onSetupComplete?.();
            break;
          }
          case 'audio': {
            if (msg.data) {
              this.isSpeaking = true;
              this.callbacks.onAudioData?.(msg.data);
            }
            break;
          }
          case 'inputTranscript': {
            if (msg.text) {
              this.callbacks.onInputTranscript?.(msg.text);
            }
            break;
          }
          case 'outputTranscript': {
            if (msg.text) {
              this.callbacks.onOutputTranscript?.(msg.text);
            }
            break;
          }
          case 'turnComplete': {
            this.isSpeaking = false;
            this.callbacks.onTurnComplete?.();
            break;
          }
          case 'interrupted': {
            this.isSpeaking = false;
            this.callbacks.onInterrupted?.();
            break;
          }
          case 'error': {
            this.isSpeaking = false;
            this.callbacks.onError?.(msg.message || 'Unknown Gemini Live error');
            break;
          }
          case 'closed': {
            this.isConnected = false;
            this.isSetupComplete = false;
            this.isSpeaking = false;
            this.callbacks.onDisconnected?.(msg.reason);
            break;
          }
        }
      } catch (err) {
        console.error('[GeminiLiveBridgeClient] Parse error:', err);
      }
    };

    ws.onerror = () => {
      this.isConnected = false;
      this.isSetupComplete = false;
      this.callbacks.onError?.('WebSocket connection error');
    };

    ws.onclose = () => {
      this.stopKeepalive();
      this.isConnected = false;
      this.isSetupComplete = false;
      this.isSpeaking = false;
      this.ws = null;
      if (!this.manualDisconnect) {
        this.callbacks.onDisconnected?.('Connection closed');
      }
    };
  }

  public sendAudioChunk(base64Pcm16k: string): void {
    if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (!this.isSetupComplete) {
      this.audioBuffer.push(base64Pcm16k);
      if (this.audioBuffer.length > 50) this.audioBuffer.shift();
      return;
    }
    if (this.isSpeaking) return;
    this.sendRawAudioChunk(base64Pcm16k);
  }

  private sendRawAudioChunk(base64Pcm16k: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'audio', data: base64Pcm16k }));
  }

  public sendText(text: string): void {
    if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'text', text }));
  }

  public interrupt(): void {
    this.isSpeaking = false;
    if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'interrupt' }));
  }

  public disconnect(): void {
    this.manualDisconnect = true;
    this.stopKeepalive();
    this.isConnected = false;
    this.isSetupComplete = false;
    this.isSpeaking = false;
    this.audioBuffer = [];
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'disconnect' }));
      }
      this.ws.close(1000, 'Disconnecting');
      this.ws = null;
    }
  }

  private startKeepalive(): void {
    this.stopKeepalive();
    // Send silent 16kHz PCM frame every 8s when idle to keep Live session warm
    const silentBytes = new Uint8Array(1600);
    let binary = '';
    for (let i = 0; i < silentBytes.length; i++) {
      binary += String.fromCharCode(0);
    }
    const silentBase64 = btoa(binary);

    this.keepaliveTimer = window.setInterval(() => {
      if (this.isConnected && this.isSetupComplete && !this.isSpeaking) {
        this.sendRawAudioChunk(silentBase64);
      }
    }, 8000);
  }

  private stopKeepalive(): void {
    if (this.keepaliveTimer !== null) {
      window.clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }
}
