import { GoogleGenAI } from '@google/genai';
import { classifyThrownError, isProviderAdapterError } from './adapters';
import { credentialVault } from './credentialVault';

export type GeminiTtsModel = 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';

export interface TtsSpeakRequest {
  text: string;
  voice?: string;
  language?: 'hinglish' | 'hi' | 'en' | 'bn';
  style?: string;
  model?: GeminiTtsModel;
}

export interface TtsSpeakResult {
  audioBase64: string;
  mimeType: string;
  model: GeminiTtsModel;
  voice: string;
  latencyMs: number;
}

const ALLOWED_TTS_VOICES = new Set(['Leda', 'Kore', 'Achernar', 'Aoede', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);
const audioClientsByKey = new Map<string, GoogleGenAI>();

function getAudioAiForKey(apiKey: string): GoogleGenAI {
  const cached = audioClientsByKey.get(apiKey);
  if (cached) return cached;
  // Audio TTS requires v1beta (@google/genai >= 3.0.0 defaults to v1).
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  if (audioClientsByKey.size > 4) {
    const first = audioClientsByKey.keys().next().value;
    if (first) audioClientsByKey.delete(first);
  }
  audioClientsByKey.set(apiKey, client);
  return client;
}

function mapLanguageCode(lang?: 'hinglish' | 'hi' | 'en' | 'bn'): string {
  switch (lang) {
    case 'hi':
      return 'hi-IN';
    case 'bn':
      return 'bn-IN';
    case 'en':
      return 'en-IN';
    default:
      return 'en-IN';
  }
}

export async function synthesizeWithGeminiTts(req: TtsSpeakRequest): Promise<TtsSpeakResult> {
  const startedAt = Date.now();
  const cleanText = req.text.trim();
  if (!cleanText) {
    throw Object.assign(new Error('Text is required for speech synthesis.'), {
      status: 400,
      code: 'EMPTY_TTS_TEXT',
    });
  }

  const keyInfo = credentialVault.resolveKey('gemini_voice', 'gemini');
  if (!keyInfo.key) {
    throw Object.assign(
      new Error('Gemini Voice API key is not configured. Configure it in Config → AI Engine & API Management.'),
      {
        status: 503,
        code: 'MISSING_GEMINI_VOICE_KEY',
      }
    );
  }

  const model: GeminiTtsModel =
    req.model === 'gemini-3.8-flash-tts' ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';
  const voice = req.voice && ALLOWED_TTS_VOICES.has(req.voice) ? req.voice : 'Leda';
  const languageCode = mapLanguageCode(req.language);
  const styleHint =
    req.style?.trim() ||
    'Soft, natural, warm, caring Indian female assistant speaking clearly with gentle pauses.';

  const audioAi = getAudioAiForKey(keyInfo.key);

  try {
    const interaction = await audioAi.interactions.create({
      model,
      input: [
        {
          type: 'text',
          text: cleanText.slice(0, 1500),
          annotations: [
            {
              type: 'speech_metadata',
              style: styleHint,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: languageCode,
            voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      throw Object.assign(new Error('Gemini TTS did not return audio data.'), {
        status: 502,
        code: 'EMPTY_TTS_AUDIO',
      });
    }

    return {
      audioBase64: audio.data,
      mimeType: 'audio/wav',
      model,
      voice,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err: unknown) {
    if (isProviderAdapterError(err)) throw err;
    const classified = classifyThrownError('gemini', err, keyInfo.key);
    throw Object.assign(new Error(classified.message), {
      status: classified.status,
      code: classified.code,
      classified,
    });
  }
}
