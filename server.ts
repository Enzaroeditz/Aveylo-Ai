import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import {
  AI_MODEL_CONFIG,
  ALLOWED_MODEL_OPTIONS,
  ALLOWED_PERSONALITIES,
  ALLOWED_VOICE_STYLES,
  ALLOWED_VOICES,
  buildMoshiSystemPrompt,
  getGeminiApiKey,
  getLiveAi,
  getSharedAi,
  sanitizeRecentHistory,
} from './server/aiConfig';
import {
  buildIshaSystemPrompt,
  type IshaLanguage,
  type IshaResponseLength,
  type IshaSpeakingStyle,
} from './server/ishaPrompt';
import { classifyGeminiError } from './server/ishaErrors';
import {
  runMoshiChatWithTools,
  sanitizeDeviceState,
  sanitizeMemories,
  sanitizePrimeContacts,
} from './server/chatService';
import { planAutonomousTaskSteps } from './server/agentPlanner';
import { createRateLimiter } from './server/rateLimiter';
import { createDefaultToolRegistry } from './server/toolRegistry';
import { isValidOrbIntensity } from './src/memory/hiddenCapabilitiesMemory';
import type { ModelOption, PersonalityMode, VoiceStyle } from './src/types/moshi';
import { credentialVault, redactSecrets } from './server/providers/credentialVault';
import { listProviderModels, probeProviderConnection } from './server/providers/adapters';
import { failoverRouter } from './server/providers/failoverRouter';
import { synthesizeWithGeminiTts } from './server/providers/geminiTts';
import { sanitizeCustomHeaders, validateCustomEndpointUrl } from './server/providers/urlSecurity';
import {
  isValidProviderId,
  isValidSlotId,
  PROVIDER_MAP,
  type NormalizedMessage,
  type ProviderId,
} from './server/providers/types';
import {
  categorizeGeminiModels,
  VERIFIED_BRAIN_MODELS,
  VERIFIED_LIVE_MODELS,
} from './src/config/geminiConfig';

try {
  process.loadEnvFile?.();
} catch {
  // .env file is optional; environment variables may be injected externally
}

const PORT = 3000;
const HOST = '0.0.0.0';
const MAX_WS_PAYLOAD_BYTES = 256 * 1024;

async function startServer() {
  const app = express();
  const toolRegistry = createDefaultToolRegistry();
  const chatRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
  });

  app.use(express.json({ limit: '6mb' }));

  // Clean JSON parse error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        error: 'Invalid JSON request body.',
        code: 'INVALID_JSON',
      });
      return;
    }
    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: unknown }).type === 'entity.too.large'
    ) {
      res.status(413).json({
        error: 'Request payload is too large.',
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req, res) => {
    const providerSnap = failoverRouter.getStatusSnapshot();
    const geminiReady = Boolean(getGeminiApiKey());
    res.json({
      ok: true,
      app: 'Aveylo',
      version: '1.0.0',
      hasApiKey: geminiReady,
      hasAnyChatProvider: geminiReady,
      model: AI_MODEL_CONFIG.fastModel,
      reasoningModel: AI_MODEL_CONFIG.textModel,
      liveModel: AI_MODEL_CONFIG.liveModel,
      toolsCount: toolRegistry.getDeclarations().length,
      supportedLanguages: ['hinglish', 'hi', 'en', 'bn'],
      multiProvider: false,
      activeBrainSlot: providerSnap.activeBrainSlot,
      primaryBrain: 'gemini',
      voiceEngine: 'gemini',
    });
  });

  app.get('/api/gemini/models', chatRateLimiter.middleware, async (_req, res) => {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      res.json({
        brainModels: VERIFIED_BRAIN_MODELS,
        liveModels: VERIFIED_LIVE_MODELS,
        source: 'fallback',
        fetchedAt: new Date().toISOString(),
        warning: 'Please configure your Gemini API key in Settings to refresh live models.',
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
        {
          method: 'GET',
          headers: {
            'x-goog-api-key': apiKey,
          },
          signal: controller.signal,
        }
      );
      if (!response.ok) {
        res.json({
          brainModels: VERIFIED_BRAIN_MODELS,
          liveModels: VERIFIED_LIVE_MODELS,
          source: 'fallback',
          fetchedAt: new Date().toISOString(),
          warning: `Gemini model discovery returned HTTP ${response.status}; showing verified compatibility models.`,
        });
        return;
      }
      const payload = (await response.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          description?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      const categorized = categorizeGeminiModels(Array.isArray(payload.models) ? payload.models : []);
      res.json(categorized);
    } catch (err: unknown) {
      res.json({
        brainModels: VERIFIED_BRAIN_MODELS,
        liveModels: VERIFIED_LIVE_MODELS,
        source: 'fallback',
        fetchedAt: new Date().toISOString(),
        warning:
          err instanceof Error
            ? `Model refresh unavailable (${redactSecrets(err.message)}). Showing verified compatibility models.`
            : 'Model refresh unavailable. Showing verified compatibility models.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.get('/api/voices', (_req, res) => {
    res.json({
      voices: [
        { id: 'Aoede', name: 'Aveylo Aoede', tone: 'Soft & Warm', description: 'Gentle, natural Indian companion delivery' },
        { id: 'Leda', name: 'Aveylo Leda', tone: 'Expressive & Caring', description: 'Balanced conversational warmth' },
        { id: 'Kore', name: 'Aveylo Kore', tone: 'Clear & Calm', description: 'Crisp articulation for study and coding' },
        { id: 'Achernar', name: 'Aveylo Achernar', tone: 'Quiet & Gentle', description: 'Soft, soothing late-night cadence' },
        { id: 'Zephyr', name: 'Aveylo Zephyr', tone: 'Bright & Friendly', description: 'Light, smiling everyday energy' },
        { id: 'Callirrhoe', name: 'Aveylo Callirrhoe', tone: 'Relaxed & Smooth', description: 'Easygoing natural pauses' },
      ],
    });
  });

  app.get('/api/tools', (_req, res) => {
    res.json({
      tools: toolRegistry.getPublicMetadata(),
    });
  });

  app.post('/api/chat', chatRateLimiter.middleware, async (req, res) => {

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        error: 'Request body must be a JSON object.',
        code: 'INVALID_BODY',
      });
      return;
    }

    const {
      message,
      userName = 'Sir',
      modelOption,
      voice = 'Leda',
      voiceStyle = 'default',
      personality = 'gf',
      preferredLanguage = 'hinglish',
      responseLength = 'concise',
      speechRate,
      orbIntensity,
      zenMode,
      soundEffects,
      reducedMotion,
      overlayEnabled,
      wakeWordEnabled,
      history = [],
      primeContacts = [],
      deviceState = {},
      memories = [],
    } = req.body as Record<string, unknown>;

    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({
        error: 'Message text is required.',
        code: 'EMPTY_MESSAGE',
      });
      return;
    }

    if (message.trim().length > AI_MODEL_CONFIG.maxMessageChars) {
      res.status(400).json({
        error: `Message exceeds maximum length of ${AI_MODEL_CONFIG.maxMessageChars} characters.`,
        code: 'MESSAGE_TOO_LONG',
      });
      return;
    }

    if (!getGeminiApiKey()) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    const safePersonality: PersonalityMode = ALLOWED_PERSONALITIES.has(
      personality as PersonalityMode
    )
      ? (personality as PersonalityMode)
      : 'gf';

    try {
      const result = await runMoshiChatWithTools(
        {
          message: message.trim(),
          userName: typeof userName === 'string' ? userName.slice(0, 48) : 'Sir',
          modelOption: ALLOWED_MODEL_OPTIONS.has(modelOption as ModelOption)
            ? (modelOption as ModelOption)
            : undefined,
          voice:
            typeof voice === 'string' && ALLOWED_VOICES.has(voice)
              ? voice
              : 'Leda',
          voiceStyle: ALLOWED_VOICE_STYLES.has(voiceStyle as VoiceStyle)
            ? (voiceStyle as VoiceStyle)
            : 'default',
          personality: safePersonality,
          preferredLanguage:
            preferredLanguage === 'en' ||
            preferredLanguage === 'hi' ||
            preferredLanguage === 'bn' ||
            preferredLanguage === 'hinglish'
              ? preferredLanguage
              : 'hinglish',
          responseLength:
            responseLength === 'concise' || responseLength === 'balanced' || responseLength === 'detailed'
              ? responseLength
              : 'concise',
          speechRate:
            typeof speechRate === 'number' && Number.isFinite(speechRate)
              ? Math.min(1.4, Math.max(0.7, speechRate))
              : undefined,
          orbIntensity: isValidOrbIntensity(orbIntensity) ? orbIntensity : undefined,
          zenMode: typeof zenMode === 'boolean' ? zenMode : undefined,
          soundEffects: typeof soundEffects === 'boolean' ? soundEffects : undefined,
          reducedMotion: typeof reducedMotion === 'boolean' ? reducedMotion : undefined,
          overlayEnabled: typeof overlayEnabled === 'boolean' ? overlayEnabled : undefined,
          wakeWordEnabled: typeof wakeWordEnabled === 'boolean' ? wakeWordEnabled : undefined,
          history,
          primeContacts: sanitizePrimeContacts(primeContacts),
          deviceState: sanitizeDeviceState(deviceState),
          memories: sanitizeMemories(memories),
        },
        toolRegistry
      );
      res.json(result);
    } catch (err: unknown) {
      const classified = classifyGeminiError(err);
      console.error(`[Aveylo /api/chat] Request failed (${classified.status} ${classified.code})`);
      res.status(classified.status).json({
        error: classified.message,
        code: classified.code,
        hint: classified.hint,
        retryable: classified.retryable,
      });
    }
  });

  // Streaming multimodal AI Brain endpoint (SSE via @google/genai Interactions API)
  app.post('/api/chat/stream', chatRateLimiter.middleware, async (req, res) => {
    if (!getGeminiApiKey()) {
      res.status(503).json({
        error: 'Gemini API key is not configured in server secrets.',
        code: 'MISSING_API_KEY',
        hint: 'Add GEMINI_API_KEY in Settings > Secrets.',
        retryable: false,
      });
      return;
    }

    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : null;

    if (!body) {
      res.status(400).json({ error: 'Request body must be a JSON object.', code: 'INVALID_REQUEST' });
      return;
    }

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const attachmentsRaw = Array.isArray(body.attachments) ? body.attachments : [];

    if (!message && attachmentsRaw.length === 0) {
      res.status(400).json({ error: 'Message text or attachment is required.', code: 'EMPTY_MESSAGE' });
      return;
    }

    if (message.length > AI_MODEL_CONFIG.maxMessageChars) {
      res.status(400).json({
        error: `Message exceeds ${AI_MODEL_CONFIG.maxMessageChars} characters.`,
        code: 'MESSAGE_TOO_LONG',
      });
      return;
    }

    const safeLang: IshaLanguage =
      body.preferredLanguage === 'en' ||
      body.preferredLanguage === 'hi' ||
      body.preferredLanguage === 'bn'
        ? body.preferredLanguage
        : 'hinglish';
    const safeStyle: IshaSpeakingStyle =
      body.speakingStyle === 'gentle' ||
      body.speakingStyle === 'playful' ||
      body.speakingStyle === 'calm' ||
      body.speakingStyle === 'crisp'
        ? body.speakingStyle
        : 'warm';
    const safeLength: IshaResponseLength =
      body.responseLength === 'balanced' || body.responseLength === 'detailed'
        ? body.responseLength
        : 'concise';
    const useWebSearch = Boolean(body.useWebSearch);
    const incognito = Boolean(body.incognito);
    const modelChoice =
      body.modelId === AI_MODEL_CONFIG.textModel || body.modelId === 'gemini-2.5-flash'
        ? AI_MODEL_CONFIG.textModel
        : AI_MODEL_CONFIG.fastModel;
    const thinkingLevel =
      body.thinkingLevel === 'minimal' ||
      body.thinkingLevel === 'low' ||
      body.thinkingLevel === 'medium'
        ? body.thinkingLevel
        : 'low';

    const historyTurns = sanitizeRecentHistory(body.history);
    const memories = Array.isArray(body.memories)
      ? body.memories
          .slice(0, 20)
          .filter((m): m is { key: string; value: string; category?: string; tier?: 'short_term' | 'long_term' } =>
            Boolean(m && typeof m === 'object' && typeof (m as { key?: unknown }).key === 'string' && typeof (m as { value?: unknown }).value === 'string')
          )
          .map((m) => ({
            key: m.key.slice(0, 60),
            value: m.value.slice(0, 200),
            category: typeof m.category === 'string' ? m.category : 'fact',
            tier: m.tier === 'short_term' ? ('short_term' as const) : ('long_term' as const),
          }))
      : [];

    const systemInstruction = buildIshaSystemPrompt({
      userName: typeof body.userName === 'string' ? body.userName : 'Surya',
      nickname: typeof body.nickname === 'string' ? body.nickname : 'Zavirox',
      preferredLanguage: safeLang,
      speakingStyle: safeStyle,
      expressiveness: typeof body.expressiveness === 'number' ? body.expressiveness : 0.72,
      responseLength: safeLength,
      incognito,
      memories,
      recentHistory: historyTurns,
      interests: Array.isArray(body.interests)
        ? body.interests.filter((i): i is string => typeof i === 'string').slice(0, 12)
        : undefined,
      mode: 'chat_stream',
    });

    type InteractionBlock =
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'document'; mime_type: string; data: string };

    const inputBlocks: InteractionBlock[] = [];
    for (const rawAtt of attachmentsRaw.slice(0, 3)) {
      if (!rawAtt || typeof rawAtt !== 'object') continue;
      const att = rawAtt as { kind?: unknown; mimeType?: unknown; data?: unknown; name?: unknown; textContent?: unknown };
      if (typeof att.textContent === 'string' && att.textContent.trim()) {
        const docName = typeof att.name === 'string' ? att.name.slice(0, 80) : 'document.txt';
        inputBlocks.push({
          type: 'text',
          text: `[Attached file: ${docName}]\n${att.textContent.slice(0, 24000)}`,
        });
        continue;
      }
      if (typeof att.data !== 'string' || !att.data || typeof att.mimeType !== 'string') continue;
      const cleanMime = att.mimeType.slice(0, 80);
      if (cleanMime.startsWith('image/')) {
        inputBlocks.push({ type: 'image', mime_type: cleanMime, data: att.data });
      } else if (cleanMime === 'application/pdf') {
        inputBlocks.push({ type: 'document', mime_type: cleanMime, data: att.data });
      }
    }

    inputBlocks.push({
      type: 'text',
      text: message || 'Please analyze the attached file and explain the key points clearly.',
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeSse = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const startedAt = Date.now();
    let sentFirstToken = false;
    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    try {
      const stream = await getSharedAi().interactions.create({
        model: modelChoice,
        input: inputBlocks,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: modelChoice === AI_MODEL_CONFIG.textModel && thinkingLevel === 'minimal' ? 'low' : thinkingLevel,
        },
        ...(useWebSearch ? { tools: [{ type: 'google_search' }] } : {}),
        stream: true,
        store: false,
      });

      const sources: Array<{ title: string; url: string }> = [];

      for await (const event of stream) {
        if (clientClosed) break;
        if (event.event_type === 'step.delta' && event.delta) {
          if (event.delta.type === 'text' && event.delta.text) {
            if (!sentFirstToken) {
              sentFirstToken = true;
              writeSse({ type: 'meta', firstTokenMs: Date.now() - startedAt, model: modelChoice });
            }
            writeSse({ type: 'delta', text: event.delta.text });
          }
          if (event.delta.type === 'text_annotation_delta' && Array.isArray(event.delta.annotations)) {
            for (const ann of event.delta.annotations) {
              if (ann.type === 'url_citation' && ann.url && !sources.some((s) => s.url === ann.url)) {
                sources.push({ title: ann.title || ann.url, url: ann.url });
              }
            }
          }
        }
      }

      if (!clientClosed) {
        writeSse({
          type: 'done',
          totalMs: Date.now() - startedAt,
          sources: sources.slice(0, 6),
        });
      }
    } catch (err: unknown) {
      const classified = classifyGeminiError(err);
      console.error(`[Aveylo /api/chat/stream] Failed (${classified.status} ${classified.code})`);
      if (!clientClosed) {
        writeSse({
          type: 'error',
          status: classified.status,
          code: classified.code,
          error: classified.message,
          hint: classified.hint,
          retryable: classified.retryable,
        });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Conversation summarization endpoint
  app.post('/api/summarize', chatRateLimiter.middleware, async (req, res) => {
    if (!getGeminiApiKey()) {
      res.status(503).json({
        error: 'Gemini API key is not configured in server secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    const body = (req.body ?? {}) as { messages?: unknown; preferredLanguage?: unknown };
    const turns = Array.isArray(body.messages)
      ? body.messages
          .slice(-40)
          .filter((m): m is { role: string; text: string } =>
            Boolean(m && typeof m === 'object' && typeof (m as { text?: unknown }).text === 'string')
          )
          .map((m) => `${m.role === 'user' ? 'User' : 'Aveylo'}: ${m.text.slice(0, 500)}`)
      : [];

    if (turns.length === 0) {
      res.status(400).json({ error: 'No conversation messages to summarize.', code: 'EMPTY_MESSAGES' });
      return;
    }

    const lang =
      body.preferredLanguage === 'hi' || body.preferredLanguage === 'en' || body.preferredLanguage === 'bn'
        ? body.preferredLanguage
        : 'hinglish';

    try {
      const interaction = await getSharedAi().interactions.create({
        model: AI_MODEL_CONFIG.fastModel,
        input: `Summarize this conversation in ${lang}. Return JSON with title (short 3-6 words), summary (2-3 crisp sentences), and keyPoints (up to 4 concise strings).\n\n${turns.join('\n')}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              keyPoints: { type: 'array', items: { type: 'string' } },
            },
            required: ['title', 'summary', 'keyPoints'],
          },
        },
      });
      const parsed = JSON.parse((interaction.output_text ?? '{}').trim()) as {
        title?: string;
        summary?: string;
        keyPoints?: string[];
      };
      res.json({
        title: String(parsed.title || 'Conversation Summary').slice(0, 80),
        summary: String(parsed.summary || '').slice(0, 600),
        keyPoints: Array.isArray(parsed.keyPoints)
          ? parsed.keyPoints.slice(0, 5).map((k) => String(k).slice(0, 160))
          : [],
      });
    } catch (err: unknown) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({
        error: classified.message,
        code: classified.code,
        hint: classified.hint,
      });
    }
  });

  // Personalized Morning Briefing endpoint (with optional live Google Search grounding)
  app.post('/api/briefing', chatRateLimiter.middleware, async (req, res) => {
    if (!getGeminiApiKey()) {
      res.status(503).json({
        error: 'Gemini API key is not configured in server secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      userName?: unknown;
      city?: unknown;
      interests?: unknown;
      tasks?: unknown;
      preferredLanguage?: unknown;
    };

    const userName = typeof body.userName === 'string' ? body.userName.slice(0, 48) : 'Surya';
    const city = typeof body.city === 'string' && body.city.trim() ? body.city.trim().slice(0, 64) : 'Kolkata, India';
    const interests = Array.isArray(body.interests)
      ? body.interests.filter((i): i is string => typeof i === 'string').slice(0, 8)
      : ['Technology', 'AI', 'Gaming', 'Programming'];
    const pendingTasks = Array.isArray(body.tasks)
      ? body.tasks.filter((t): t is string => typeof t === 'string').slice(0, 8)
      : [];
    const lang: IshaLanguage =
      body.preferredLanguage === 'hi' || body.preferredLanguage === 'en' || body.preferredLanguage === 'bn'
        ? body.preferredLanguage
        : 'hinglish';

    try {
      const today = new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      });
      const interaction = await getSharedAi().interactions.create({
        model: AI_MODEL_CONFIG.fastModel,
        system_instruction: buildIshaSystemPrompt({
          userName,
          preferredLanguage: lang,
          speakingStyle: 'warm',
          responseLength: 'balanced',
          mode: 'briefing',
        }),
        input: `Create a concise, warm daily briefing for ${userName} on ${today}.\nLocation for weather: ${city}.\nInterests for 3 quick news highlights: ${interests.join(', ')}.\nPending tasks: ${pendingTasks.length > 0 ? pendingTasks.join('; ') : 'None listed'}.\n\nFormat cleanly into 4 short plain-text sections:\n1. Greeting & Weather (${city})\n2. Tech & Interest Highlights (3 crisp bullets)\n3. Today's Focus (tasks/study suggestion)\n4. One gentle encouraging closing line.`,
        tools: [{ type: 'google_search' }],
        store: false,
      });
      res.json({
        date: today,
        city,
        briefing: (interaction.output_text ?? '').trim(),
      });
    } catch (err: unknown) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({
        error: classified.message,
        code: classified.code,
        hint: classified.hint,
      });
    }
  });

  app.post('/api/tools/confirm', chatRateLimiter.middleware, async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        error: 'Request body must be a JSON object.',
        code: 'INVALID_BODY',
      });
      return;
    }

    const {
      confirmationId,
      approved,
      primeContacts = [],
      deviceState = {},
      memories = [],
    } = req.body as Record<string, unknown>;

    if (typeof confirmationId !== 'string' || !confirmationId.trim()) {
      res.status(400).json({
        error: 'confirmationId is required.',
        code: 'INVALID_CONFIRMATION_ID',
      });
      return;
    }

    if (typeof approved !== 'boolean') {
      res.status(400).json({
        error: 'approved must be a boolean.',
        code: 'INVALID_APPROVAL',
      });
      return;
    }

    const outcome = await toolRegistry.resolveConfirmation(
      confirmationId.trim(),
      approved,
      {
        primeContacts: sanitizePrimeContacts(primeContacts),
        deviceState: sanitizeDeviceState(deviceState),
        memories: sanitizeMemories(memories),
      }
    );

    if (outcome.toolName === 'unknown' && outcome.status === 'failed') {
      res.status(404).json({
        ...outcome,
        error: outcome.message,
        code: 'CONFIRMATION_NOT_FOUND',
      });
      return;
    }

    res.json(outcome);
  });

  app.post('/api/agent/plan', chatRateLimiter.middleware, async (req, res) => {
    if (!getGeminiApiKey()) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }
    const goal =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as { goal?: unknown }).goal
        : undefined;
    if (typeof goal !== 'string' || !goal.trim()) {
      res.status(400).json({
        error: 'A task goal is required.',
        code: 'EMPTY_GOAL',
      });
      return;
    }
    try {
      const plan = await planAutonomousTaskSteps(goal);
      res.json(plan);
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'statusCode' in err && typeof (err as { statusCode?: unknown }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 500;
      const message = err instanceof Error ? err.message : 'Unable to plan autonomous steps.';
      res.status(status).json({ error: message, code: 'AGENT_PLAN_FAILED' });
    }
  });

  // =========================================================================
  // MULTI-PROVIDER AI ENGINE, CREDENTIAL VAULT, FAILOVER & DEDICATED TTS API
  // =========================================================================

  app.get('/api/providers/status', (_req, res) => {
    res.json(failoverRouter.getStatusSnapshot());
  });

  app.post('/api/providers/credentials', chatRateLimiter.middleware, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const slot = body.slot;
    const providerId = body.providerId;
    const apiKey = body.apiKey;
    const shareFromSlot = body.shareFromSlot;

    if (!isValidProviderId(providerId)) {
      res.status(400).json({ error: 'Invalid AI provider ID.', code: 'INVALID_PROVIDER' });
      return;
    }

    // Independent per-provider key storage (no slot reassignment required)
    if (slot === undefined || slot === null || slot === '') {
      if (typeof apiKey !== 'string' || !apiKey.trim()) {
        res.status(400).json({ error: 'Provide an API key to save.', code: 'MISSING_KEY' });
        return;
      }
      if (apiKey.trim().length > 512) {
        res.status(400).json({ error: 'API key length exceeds limit.', code: 'INVALID_KEY' });
        return;
      }
      try {
        credentialVault.setProviderKey(providerId, apiKey.trim());
        failoverRouter.syncHealthBaseline('gemini_voice');
        failoverRouter.syncHealthBaseline('primary_brain');
        failoverRouter.syncHealthBaseline('secondary_brain');
        const snapshot = failoverRouter.getStatusSnapshot();
        res.json({ ok: true, providerId, provider: snapshot.providers[providerId], status: snapshot });
      } catch (err: unknown) {
        res.status(400).json({
          error: err instanceof Error ? redactSecrets(err.message) : 'Failed to store credential.',
          code: 'CREDENTIAL_SAVE_FAILED',
        });
      }
      return;
    }

    if (!isValidSlotId(slot)) {
      res.status(400).json({ error: 'Invalid credential slot.', code: 'INVALID_SLOT' });
      return;
    }
    if (slot === 'gemini_voice' && providerId !== 'gemini') {
      res.status(400).json({
        error: 'The primary Voice Output Engine slot uses Google Gemini TTS.',
        code: 'VOICE_PROVIDER_LOCKED',
      });
      return;
    }

    try {
      failoverRouter.updateSlotConfig(slot, { providerId });
      if (isValidSlotId(shareFromSlot)) {
        credentialVault.setSharedReference(slot, providerId, shareFromSlot);
      } else if (typeof apiKey === 'string' && apiKey.trim()) {
        if (apiKey.trim().length > 512) {
          res.status(400).json({ error: 'API key length exceeds limit.', code: 'INVALID_KEY' });
          return;
        }
        credentialVault.setKey(slot, providerId, apiKey.trim());
      } else {
        res.status(400).json({ error: 'Provide an API key or explicit shared slot reference.', code: 'MISSING_KEY' });
        return;
      }

      failoverRouter.syncHealthBaseline(slot);
      const snapshot = failoverRouter.getStatusSnapshot();
      res.json({
        ok: true,
        slot,
        credential: snapshot.credentials[slot],
        status: snapshot,
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? redactSecrets(err.message) : 'Failed to store credential.',
        code: 'CREDENTIAL_SAVE_FAILED',
      });
    }
  });

  app.delete('/api/providers/by-provider/:providerId', (req, res) => {
    const providerId = req.params.providerId;
    if (!isValidProviderId(providerId)) {
      res.status(400).json({ error: 'Invalid provider ID.', code: 'INVALID_PROVIDER' });
      return;
    }
    credentialVault.clearProviderKey(providerId);
    failoverRouter.syncHealthBaseline('gemini_voice');
    failoverRouter.syncHealthBaseline('primary_brain');
    failoverRouter.syncHealthBaseline('secondary_brain');
    res.json({ ok: true, status: failoverRouter.getStatusSnapshot() });
  });

  app.delete('/api/providers/credentials/:slot', (req, res) => {
    const slot = req.params.slot;
    if (!isValidSlotId(slot)) {
      res.status(400).json({ error: 'Invalid credential slot.', code: 'INVALID_SLOT' });
      return;
    }
    credentialVault.clearKey(slot);
    failoverRouter.syncHealthBaseline(slot);
    res.json({ ok: true, status: failoverRouter.getStatusSnapshot() });
  });

  app.post('/api/providers/config', chatRateLimiter.middleware, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (body.slot && isValidSlotId(body.slot)) {
      const slot = body.slot;
      const patch: Record<string, unknown> = {};

      if (body.providerId !== undefined) {
        if (!isValidProviderId(body.providerId)) {
          res.status(400).json({ error: 'Invalid providerId.', code: 'INVALID_PROVIDER' });
          return;
        }
        if (slot === 'gemini_voice' && body.providerId !== 'gemini') {
          res.status(400).json({
            error: 'Primary speaking voice slot must remain Google Gemini.',
            code: 'VOICE_PROVIDER_LOCKED',
          });
          return;
        }
        patch.providerId = body.providerId;
      }

      if (typeof body.model === 'string' && body.model.trim()) {
        patch.model = body.model.trim().slice(0, 120);
      }
      if (typeof body.temperature === 'number' && Number.isFinite(body.temperature)) {
        patch.temperature = Math.max(0, Math.min(1.5, body.temperature));
      }
      if (typeof body.timeoutMs === 'number' && Number.isFinite(body.timeoutMs)) {
        patch.timeoutMs = Math.max(4000, Math.min(60_000, Math.round(body.timeoutMs)));
      }
      if (typeof body.enabled === 'boolean') {
        patch.enabled = body.enabled;
      }
      if (typeof body.voiceName === 'string' && body.voiceName.trim()) {
        patch.voiceName = body.voiceName.trim().slice(0, 40);
      }
      if (body.voiceModel === 'gemini-3.8-flash-lite-tts' || body.voiceModel === 'gemini-3.8-flash-tts') {
        patch.voiceModel = body.voiceModel;
      }

      if (body.customEndpoint && typeof body.customEndpoint === 'object' && !Array.isArray(body.customEndpoint)) {
        const ce = body.customEndpoint as Record<string, unknown>;
        const rawUrl = typeof ce.baseUrl === 'string' ? ce.baseUrl.trim() : '';
        const urlCheck = await validateCustomEndpointUrl(rawUrl);
        if (!urlCheck.valid || !urlCheck.normalizedUrl) {
          res.status(400).json({
            error: urlCheck.reason || 'Custom provider endpoint URL is invalid or unsafe.',
            code: 'INVALID_CUSTOM_ENDPOINT',
          });
          return;
        }
        patch.customEndpoint = {
          name: typeof ce.name === 'string' && ce.name.trim() ? ce.name.trim().slice(0, 60) : 'Custom Provider',
          baseUrl: urlCheck.normalizedUrl,
          model: typeof ce.model === 'string' ? ce.model.trim().slice(0, 120) : '',
          apiFormat: 'openai_chat_completions',
          customHeaders: sanitizeCustomHeaders(ce.customHeaders),
        };
      }

      failoverRouter.updateSlotConfig(slot, patch);
      failoverRouter.syncHealthBaseline(slot);
    }

    if (body.failover && typeof body.failover === 'object' && !Array.isArray(body.failover)) {
      const f = body.failover as Record<string, unknown>;
      const failoverPatch: Record<string, unknown> = {};
      if (typeof f.autoFailoverEnabled === 'boolean') failoverPatch.autoFailoverEnabled = f.autoFailoverEnabled;
      if (f.routingMode === 'auto_failover' || f.routingMode === 'primary_only' || f.routingMode === 'backup_only') {
        failoverPatch.routingMode = f.routingMode;
      }
      if (typeof f.timeoutMs === 'number' && Number.isFinite(f.timeoutMs)) {
        failoverPatch.timeoutMs = Math.max(4000, Math.min(60_000, Math.round(f.timeoutMs)));
      }
      if (typeof f.maxRetriesPerProvider === 'number' && Number.isFinite(f.maxRetriesPerProvider)) {
        failoverPatch.maxRetriesPerProvider = Math.max(0, Math.min(2, Math.round(f.maxRetriesPerProvider)));
      }
      if (typeof f.failureThreshold === 'number' && Number.isFinite(f.failureThreshold)) {
        failoverPatch.failureThreshold = Math.max(1, Math.min(5, Math.round(f.failureThreshold)));
      }
      if (typeof f.recoveryCooldownMs === 'number' && Number.isFinite(f.recoveryCooldownMs)) {
        failoverPatch.recoveryCooldownMs = Math.max(10_000, Math.min(300_000, Math.round(f.recoveryCooldownMs)));
      }
      if (typeof f.autoRecoverPrimary === 'boolean') failoverPatch.autoRecoverPrimary = f.autoRecoverPrimary;
      if (typeof f.crossProviderConsent === 'boolean') failoverPatch.crossProviderConsent = f.crossProviderConsent;
      if (typeof f.voiceFallbackToSystemTts === 'boolean') failoverPatch.voiceFallbackToSystemTts = f.voiceFallbackToSystemTts;
      if (typeof f.voiceFallbackToTextOnly === 'boolean') failoverPatch.voiceFallbackToTextOnly = f.voiceFallbackToTextOnly;

      failoverRouter.updateFailoverPolicy(failoverPatch);
    }

    res.json({ ok: true, status: failoverRouter.getStatusSnapshot() });
  });

  app.post('/api/providers/test', chatRateLimiter.middleware, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const slot = body.slot;

    // Independent per-provider probe (no slot required)
    if ((slot === undefined || slot === null || slot === '') && isValidProviderId(body.providerId)) {
      const pid = body.providerId;
      const model =
        typeof body.model === 'string' && body.model.trim()
          ? body.model.trim().slice(0, 120)
          : PROVIDER_MAP[pid].defaultModel;
      const keyInfo = credentialVault.resolveProviderKey(pid);
      if (!keyInfo.key) {
        res.status(503).json({
          ok: false,
          providerId: pid,
          code: 'MISSING_KEY',
          error: `${PROVIDER_MAP[pid].displayName} API key is not configured.`,
          status: failoverRouter.getStatusSnapshot(),
        });
        return;
      }
      try {
        const result = await probeProviderConnection({
          providerId: pid,
          apiKey: keyInfo.key,
          model,
        });
        credentialVault.recordProviderProbe(pid, true, result.latencyMs, null);
        res.json({
          ok: true,
          providerId: pid,
          latencyMs: result.latencyMs,
          model: result.model,
          message: result.message,
          status: failoverRouter.getStatusSnapshot(),
        });
      } catch (err: unknown) {
        const classified =
          typeof err === 'object' && err !== null && 'classified' in err
            ? (err as { classified?: { status?: number; message?: string; code?: string } }).classified
            : undefined;
        const msg = redactSecrets(classified?.message || (err instanceof Error ? err.message : 'Connection test failed.'));
        credentialVault.recordProviderProbe(pid, false, null, msg);
        res.status(classified?.status ?? 502).json({
          ok: false,
          providerId: pid,
          code: classified?.code ?? 'TEST_FAILED',
          error: msg,
          status: failoverRouter.getStatusSnapshot(),
        });
      }
      return;
    }

    if (!isValidSlotId(slot)) {
      res.status(400).json({ error: 'Invalid credential slot.', code: 'INVALID_SLOT' });
      return;
    }

    const cfg = failoverRouter.getConfig().slots[slot];
    if (slot === 'gemini_voice') {
      const testPhrase =
        typeof body.text === 'string' && body.text.trim()
          ? body.text.trim().slice(0, 300)
          : 'Hello Surya, main Aveylo hoon. Bolo, aaj kya karna hai?';
      try {
        const result = await synthesizeWithGeminiTts({
          text: testPhrase,
          voice: typeof body.voice === 'string' ? body.voice : cfg.voiceName || 'Leda',
          model: cfg.voiceModel || 'gemini-3.8-flash-lite-tts',
          language: body.language === 'hi' || body.language === 'en' || body.language === 'bn' ? body.language : 'hinglish',
        });
        failoverRouter.recordProbeResult('gemini_voice', true, result.latencyMs);
        res.json({
          ok: true,
          slot,
          latencyMs: result.latencyMs,
          model: result.model,
          voice: result.voice,
          audioBase64: result.audioBase64,
          mimeType: result.mimeType,
          message: `Gemini TTS voice ready (${result.latencyMs}ms).`,
          status: failoverRouter.getStatusSnapshot(),
        });
      } catch (err: unknown) {
        failoverRouter.recordProbeResult('gemini_voice', false, null, err);
        const status =
          typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
            ? (err as { status: number }).status
            : 500;
        const message = err instanceof Error ? redactSecrets(err.message) : 'Gemini TTS test failed.';
        res.status(status).json({
          ok: false,
          slot,
          error: message,
          status: failoverRouter.getStatusSnapshot(),
        });
      }
      return;
    }

    const keyInfo = credentialVault.resolveKey(slot, cfg.providerId);
    if (!keyInfo.key) {
      res.status(503).json({
        ok: false,
        slot,
        error: `${PROVIDER_MAP[cfg.providerId].displayName} API key is not configured.`,
        status: failoverRouter.getStatusSnapshot(),
      });
      return;
    }

    try {
      const result = await probeProviderConnection({
        providerId: cfg.providerId,
        apiKey: keyInfo.key,
        model: cfg.model,
        customEndpoint: cfg.customEndpoint,
      });
      failoverRouter.recordProbeResult(slot, true, result.latencyMs);
      res.json({
        ok: true,
        slot,
        latencyMs: result.latencyMs,
        model: result.model,
        message: result.message,
        status: failoverRouter.getStatusSnapshot(),
      });
    } catch (err: unknown) {
      failoverRouter.recordProbeResult(slot, false, null, err);
      const classified =
        typeof err === 'object' && err !== null && 'classified' in err
          ? (err as { classified?: { status?: number; message?: string; code?: string } }).classified
          : undefined;
      res.status(classified?.status ?? 502).json({
        ok: false,
        slot,
        code: classified?.code ?? 'TEST_FAILED',
        error: redactSecrets(classified?.message || (err instanceof Error ? err.message : 'Connection test failed.')),
        status: failoverRouter.getStatusSnapshot(),
      });
    }
  });

  app.post('/api/providers/models', chatRateLimiter.middleware, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const slot = isValidSlotId(body.slot) ? body.slot : 'primary_brain';
    const providerId: ProviderId = isValidProviderId(body.providerId)
      ? body.providerId
      : failoverRouter.getConfig().slots[slot].providerId;
    const cfg = failoverRouter.getConfig().slots[slot];
    const keyInfo = credentialVault.resolveKey(slot, providerId);
    try {
      const result = await listProviderModels({
        providerId,
        apiKey: keyInfo.key || '',
        customEndpoint: cfg.customEndpoint,
      });
      res.json(result);
    } catch (err: unknown) {
      res.json({
        models: PROVIDER_MAP[providerId].suggestedModels,
        source: 'catalog',
        error: err instanceof Error ? redactSecrets(err.message) : undefined,
      });
    }
  });

  app.post('/api/providers/route-control', (req, res) => {
    const body = (req.body ?? {}) as { action?: unknown };
    let outcome = { ok: true, message: 'No change.' };
    if (body.action === 'switch_backup') {
      outcome = failoverRouter.forceSwitchToBackup();
    } else if (body.action === 'restore_auto' || body.action === 'retry_primary') {
      outcome = failoverRouter.restoreAutoRouting();
    } else if (body.action === 'clear_diagnostics') {
      failoverRouter.clearDiagnostics();
      outcome = { ok: true, message: 'Provider diagnostics cleared.' };
    } else {
      res.status(400).json({ error: 'Unknown route-control action.', code: 'INVALID_ACTION' });
      return;
    }
    res.json({ ...outcome, status: failoverRouter.getStatusSnapshot() });
  });

  // Unified Multi-Brain Respond endpoint (Primary -> Secondary automatic failover)
  app.post('/api/ai/respond', chatRateLimiter.middleware, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const requestId = typeof body.requestId === 'string' && body.requestId.trim() ? body.requestId.trim().slice(0, 80) : `req-${Date.now()}`;
    const rawMessages = Array.isArray(body.history) ? body.history : [];

    const normalizedHistory: NormalizedMessage[] = rawMessages
      .slice(-14)
      .filter((m): m is { role?: unknown; text?: unknown } => Boolean(m && typeof m === 'object'))
      .map((m) => ({
        role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
        text: typeof m.text === 'string' ? m.text.slice(0, 2000) : '',
      }))
      .filter((m) => m.text.trim().length > 0);

    if (message) {
      normalizedHistory.push({ role: 'user', text: message.slice(0, AI_MODEL_CONFIG.maxMessageChars) });
    }
    if (normalizedHistory.length === 0) {
      res.status(400).json({ error: 'Message text is required.', code: 'EMPTY_MESSAGE' });
      return;
    }

    const safeLang: IshaLanguage =
      body.preferredLanguage === 'en' || body.preferredLanguage === 'hi' || body.preferredLanguage === 'bn'
        ? body.preferredLanguage
        : 'hinglish';
    const systemPrompt = buildIshaSystemPrompt({
      userName: typeof body.userName === 'string' ? body.userName : 'Surya',
      nickname: typeof body.nickname === 'string' ? body.nickname : 'Zavirox',
      preferredLanguage: safeLang,
      speakingStyle:
        body.speakingStyle === 'gentle' ||
        body.speakingStyle === 'playful' ||
        body.speakingStyle === 'calm' ||
        body.speakingStyle === 'crisp'
          ? body.speakingStyle
          : 'warm',
      responseLength:
        body.responseLength === 'balanced' || body.responseLength === 'detailed'
          ? body.responseLength
          : 'concise',
      incognito: Boolean(body.incognito),
      mode: 'chat_stream',
    });

    try {
      const result = await failoverRouter.execute({
        requestId,
        systemPrompt,
        messages: normalizedHistory,
      });
      res.json({
        text: result.response.text,
        providerId: result.response.providerId,
        providerName: PROVIDER_MAP[result.response.providerId].displayName,
        model: result.response.model,
        usedSlot: result.usedSlot,
        latencyMs: result.response.latencyMs,
        failoverOccurred: result.failoverOccurred,
        failoverNotice: result.failoverNotice,
        recoveryNotice: result.recoveryNotice,
        refusal: result.response.refusal,
        usage: result.response.usage,
      });
    } catch (err: unknown) {
      const classified =
        typeof err === 'object' && err !== null && 'classified' in err
          ? (err as { classified?: { status?: number; code?: string; message?: string } }).classified
          : undefined;
      res.status(classified?.status ?? 503).json({
        error: redactSecrets(classified?.message || (err instanceof Error ? err.message : 'All AI brains unavailable.')),
        code: classified?.code ?? 'AI_UNAVAILABLE',
      });
    }
  });

  // Streaming Multi-Brain SSE endpoint with safe failover before first chunk
  app.post('/api/ai/respond/stream', chatRateLimiter.middleware, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const requestId = typeof body.requestId === 'string' && body.requestId.trim() ? body.requestId.trim().slice(0, 80) : `req-${Date.now()}`;
    const rawMessages = Array.isArray(body.history) ? body.history : [];

    const normalizedHistory: NormalizedMessage[] = rawMessages
      .slice(-14)
      .filter((m): m is { role?: unknown; text?: unknown } => Boolean(m && typeof m === 'object'))
      .map((m) => ({
        role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
        text: typeof m.text === 'string' ? m.text.slice(0, 2000) : '',
      }))
      .filter((m) => m.text.trim().length > 0);

    if (message) {
      normalizedHistory.push({ role: 'user', text: message.slice(0, AI_MODEL_CONFIG.maxMessageChars) });
    }
    if (normalizedHistory.length === 0) {
      res.status(400).json({ error: 'Message text is required.', code: 'EMPTY_MESSAGE' });
      return;
    }

    const safeLang: IshaLanguage =
      body.preferredLanguage === 'en' || body.preferredLanguage === 'hi' || body.preferredLanguage === 'bn'
        ? body.preferredLanguage
        : 'hinglish';
    const systemPrompt = buildIshaSystemPrompt({
      userName: typeof body.userName === 'string' ? body.userName : 'Surya',
      nickname: typeof body.nickname === 'string' ? body.nickname : 'Zavirox',
      preferredLanguage: safeLang,
      speakingStyle:
        body.speakingStyle === 'gentle' ||
        body.speakingStyle === 'playful' ||
        body.speakingStyle === 'calm' ||
        body.speakingStyle === 'crisp'
          ? body.speakingStyle
          : 'warm',
      responseLength:
        body.responseLength === 'balanced' || body.responseLength === 'detailed'
          ? body.responseLength
          : 'concise',
      incognito: Boolean(body.incognito),
      mode: 'chat_stream',
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeSse = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const abortController = new AbortController();
    req.on('close', () => {
      abortController.abort();
    });

    try {
      const result = await failoverRouter.execute(
        {
          requestId,
          systemPrompt,
          messages: normalizedHistory,
          signal: abortController.signal,
        },
        (chunk) => {
          writeSse({ type: 'delta', text: chunk });
        }
      );
      if (!abortController.signal.aborted) {
        writeSse({
          type: 'done',
          providerId: result.response.providerId,
          providerName: PROVIDER_MAP[result.response.providerId].displayName,
          model: result.response.model,
          usedSlot: result.usedSlot,
          latencyMs: result.response.latencyMs,
          firstTokenMs: result.response.firstTokenMs,
          failoverOccurred: result.failoverOccurred,
          failoverNotice: result.failoverNotice,
          recoveryNotice: result.recoveryNotice,
          refusal: result.response.refusal,
          usage: result.response.usage,
        });
      }
    } catch (err: unknown) {
      if (!abortController.signal.aborted) {
        const classified =
          typeof err === 'object' && err !== null && 'classified' in err
            ? (err as { classified?: { status?: number; code?: string; message?: string } }).classified
            : undefined;
        writeSse({
          type: 'error',
          status: classified?.status ?? 503,
          code: classified?.code ?? 'AI_UNAVAILABLE',
          error: redactSecrets(classified?.message || (err instanceof Error ? err.message : 'All AI brains unavailable.')),
        });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  // Dedicated Gemini TTS endpoint (speaks output from ANY active brain)
  app.post('/api/tts/speak', chatRateLimiter.middleware, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = typeof body.text === 'string' ? body.text : '';
    const cfg = failoverRouter.getConfig().slots.gemini_voice;
    try {
      const result = await synthesizeWithGeminiTts({
        text,
        voice: typeof body.voice === 'string' ? body.voice : cfg.voiceName || 'Leda',
        language: body.language === 'hi' || body.language === 'en' || body.language === 'bn' ? body.language : 'hinglish',
        style: typeof body.style === 'string' ? body.style.slice(0, 200) : undefined,
        model: body.model === 'gemini-3.8-flash-tts' ? 'gemini-3.8-flash-tts' : cfg.voiceModel || 'gemini-3.8-flash-lite-tts',
      });
      failoverRouter.recordProbeResult('gemini_voice', true, result.latencyMs);
      res.json(result);
    } catch (err: unknown) {
      failoverRouter.recordProbeResult('gemini_voice', false, null, err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 503;
      const code =
        typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
          ? (err as { code: string }).code
          : 'TTS_FAILED';
      res.status(status).json({
        error: redactSecrets(err instanceof Error ? err.message : 'Voice synthesis failed.'),
        code,
        fallbackSuggested: failoverRouter.getConfig().failover.voiceFallbackToSystemTts,
      });
    }
  });

  // Mint short-lived OpenAI Realtime client secret server-side (keeps OPENAI_API_KEY off devices)
  app.post('/api/realtime/client-secret', chatRateLimiter.middleware, async (req, res) => {
    const openAiKey = process.env.OPENAI_API_KEY?.trim();
    if (!openAiKey) {
      res.status(503).json({
        error: 'OPENAI_API_KEY is not configured in server secrets.',
        code: 'OPENAI_KEY_MISSING',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const allowedModels = new Set(['gpt-realtime', 'gpt-4o-realtime-preview']);
    const requestedModel = typeof body.model === 'string' ? body.model.trim() : 'gpt-realtime';
    const model = allowedModels.has(requestedModel) ? requestedModel : 'gpt-realtime';

    const allowedVoices = new Set(['marin', 'alloy', 'ash', 'ballad', 'cedar', 'coral', 'echo', 'sage', 'shimmer', 'verse']);
    const requestedVoice = typeof body.voice === 'string' ? body.voice.trim().toLowerCase() : 'marin';
    const voice = allowedVoices.has(requestedVoice) ? requestedVoice : 'marin';

    const instructions =
      typeof body.instructions === 'string' && body.instructions.trim().length > 0
        ? body.instructions.trim().slice(0, 4000)
        : 'You are ChatGPT, the voice assistant inside MOSHI.';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openAiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          session: {
            type: 'realtime',
            model,
            instructions,
            output_modalities: ['audio'],
            audio: {
              output: {
                voice,
              },
            },
          },
        }),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        value?: string;
        expires_at?: number;
        client_secret?: { value?: string; expires_at?: number };
        error?: { message?: string };
      };

      if (!response.ok) {
        res.status(response.status >= 400 && response.status < 600 ? response.status : 502).json({
          error: redactSecrets(payload.error?.message || `OpenAI Realtime secret request failed (HTTP ${response.status}).`),
          code: 'REALTIME_SECRET_FAILED',
        });
        return;
      }

      const secretValue = payload.value || payload.client_secret?.value;
      const expiresAt = payload.expires_at ?? payload.client_secret?.expires_at ?? null;
      if (!secretValue) {
        res.status(502).json({
          error: 'OpenAI did not return a temporary client secret.',
          code: 'REALTIME_SECRET_EMPTY',
        });
        return;
      }

      res.json({
        ok: true,
        clientSecret: secretValue,
        expiresAt,
        model,
        voice,
      });
    } catch (err: unknown) {
      res.status(502).json({
        error: redactSecrets(err instanceof Error ? err.message : 'Failed to reach OpenAI Realtime API.'),
        code: 'REALTIME_SECRET_NETWORK_ERROR',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Session | null = null;
    let isClosing = false;
    let isSpeaking = false;
    let lastTurnSentAt = 0;
    let measuredFirstAudioForTurn = false;
    let connectStartedAt = 0;
    const bufferedAudio: string[] = [];

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeSession = () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
      bufferedAudio.length = 0;
      isSpeaking = false;
      lastTurnSentAt = 0;
      measuredFirstAudioForTurn = false;
    };

    clientWs.on('message', async (rawData) => {
      try {
        const rawText = rawData.toString();
        if (Buffer.byteLength(rawText, 'utf8') > MAX_WS_PAYLOAD_BYTES) {
          sendJson({ type: 'error', code: 'PAYLOAD_TOO_LARGE', message: 'WebSocket message exceeds size limit.' });
          return;
        }

        const msg = JSON.parse(rawText) as {
          type?: string;
          data?: string;
          mimeType?: string;
          text?: string;
          speechEnd?: boolean;
          config?: {
            persona?: 'aveylo' | 'isha' | 'moshi';
            modelOption?: ModelOption;
            voice?: string;
            voiceStyle?: VoiceStyle;
            speakingStyle?: IshaSpeakingStyle;
            expressiveness?: number;
            userName?: string;
            nickname?: string;
            personality?: PersonalityMode;
            preferredLanguage?: 'en' | 'hi' | 'hinglish' | 'bn';
            responseLength?: 'concise' | 'balanced' | 'detailed';
            speechRate?: number;
            orbIntensity?: unknown;
            zenMode?: boolean;
            soundEffects?: boolean;
            reducedMotion?: boolean;
            overlayEnabled?: boolean;
            wakeWordEnabled?: boolean;
            incognito?: boolean;
            interests?: string[];
            memories?: unknown;
            recentHistory?: unknown;
          };
        };

        if (!msg || typeof msg !== 'object') {
          sendJson({ type: 'error', code: 'INVALID_REQUEST', message: 'Invalid WebSocket payload.' });
          return;
        }

        if (msg.type === 'connect') {
          if (!getGeminiApiKey()) {
            sendJson({
              type: 'error',
              code: 'MISSING_API_KEY',
              message: 'Gemini API key is not configured in server secrets.',
            });
            return;
          }

          closeSession();
          connectStartedAt = Date.now();

          const isIsha = msg.config?.persona !== 'moshi';
          const modelOption: ModelOption = ALLOWED_MODEL_OPTIONS.has(
            msg.config?.modelOption as ModelOption
          )
            ? (msg.config?.modelOption as ModelOption)
            : 'flash_live';
          const defaultVoice = isIsha ? 'Aoede' : 'Leda';
          const requestedVoice = msg.config?.voice ?? defaultVoice;
          const voiceName = ALLOWED_VOICES.has(requestedVoice)
            ? requestedVoice
            : defaultVoice;
          const voiceStyle: VoiceStyle = ALLOWED_VOICE_STYLES.has(
            msg.config?.voiceStyle as VoiceStyle
          )
            ? (msg.config?.voiceStyle as VoiceStyle)
            : 'default';
          const userName =
            typeof msg.config?.userName === 'string'
              ? msg.config.userName.slice(0, 48)
              : isIsha
                ? 'Surya'
                : 'Sir';
          const personality: PersonalityMode = ALLOWED_PERSONALITIES.has(
            msg.config?.personality as PersonalityMode
          )
            ? (msg.config?.personality as PersonalityMode)
            : 'gf';

          const systemInstruction = isIsha
            ? buildIshaSystemPrompt({
                userName,
                nickname: typeof msg.config?.nickname === 'string' ? msg.config.nickname : 'Zavirox',
                preferredLanguage:
                  msg.config?.preferredLanguage === 'en' ||
                  msg.config?.preferredLanguage === 'hi' ||
                  msg.config?.preferredLanguage === 'bn'
                    ? msg.config.preferredLanguage
                    : 'hinglish',
                speakingStyle: msg.config?.speakingStyle ?? 'warm',
                expressiveness:
                  typeof msg.config?.expressiveness === 'number'
                    ? msg.config.expressiveness
                    : 0.72,
                responseLength:
                  msg.config?.responseLength === 'balanced' ||
                  msg.config?.responseLength === 'detailed'
                    ? msg.config.responseLength
                    : 'concise',
                voiceName,
                speechRate:
                  typeof msg.config?.speechRate === 'number' ? msg.config.speechRate : 1.0,
                incognito: Boolean(msg.config?.incognito),
                interests: Array.isArray(msg.config?.interests)
                  ? msg.config.interests.filter((i): i is string => typeof i === 'string').slice(0, 12)
                  : undefined,
                memories: Array.isArray(msg.config?.memories)
                  ? msg.config.memories
                      .slice(0, 20)
                      .filter(
                        (m): m is { key: string; value: string; category?: string; tier?: 'short_term' | 'long_term' } =>
                          Boolean(
                            m &&
                              typeof m === 'object' &&
                              typeof (m as { key?: unknown }).key === 'string' &&
                              typeof (m as { value?: unknown }).value === 'string'
                          )
                      )
                      .map((m) => ({
                        key: m.key.slice(0, 60),
                        value: m.value.slice(0, 200),
                        category: typeof m.category === 'string' ? m.category : 'fact',
                        tier: m.tier === 'short_term' ? 'short_term' : 'long_term',
                      }))
                  : [],
                recentHistory: sanitizeRecentHistory(msg.config?.recentHistory),
                mode: 'live_voice',
              })
            : buildMoshiSystemPrompt({
                userName,
                modelOption,
                voice: voiceName,
                voiceStyle,
                personality,
                preferredLanguage:
                  msg.config?.preferredLanguage === 'en' ||
                  msg.config?.preferredLanguage === 'hi' ||
                  msg.config?.preferredLanguage === 'hinglish'
                    ? msg.config.preferredLanguage
                    : 'hinglish',
                responseLength:
                  msg.config?.responseLength === 'concise' ||
                  msg.config?.responseLength === 'balanced' ||
                  msg.config?.responseLength === 'detailed'
                    ? msg.config.responseLength
                    : 'concise',
                speechRate:
                  typeof msg.config?.speechRate === 'number' &&
                  Number.isFinite(msg.config.speechRate)
                    ? Math.min(1.4, Math.max(0.7, msg.config.speechRate))
                    : undefined,
                orbIntensity: isValidOrbIntensity(msg.config?.orbIntensity)
                  ? msg.config.orbIntensity
                  : undefined,
                zenMode: typeof msg.config?.zenMode === 'boolean' ? msg.config.zenMode : undefined,
                soundEffects:
                  typeof msg.config?.soundEffects === 'boolean' ? msg.config.soundEffects : undefined,
                reducedMotion:
                  typeof msg.config?.reducedMotion === 'boolean'
                    ? msg.config.reducedMotion
                    : undefined,
                overlayEnabled:
                  typeof msg.config?.overlayEnabled === 'boolean'
                    ? msg.config.overlayEnabled
                    : undefined,
                wakeWordEnabled:
                  typeof msg.config?.wakeWordEnabled === 'boolean'
                    ? msg.config.wakeWordEnabled
                    : undefined,
                memories: sanitizeMemories(msg.config?.memories),
                recentHistory: sanitizeRecentHistory(msg.config?.recentHistory),
                mode: 'live_voice',
              });

          const thinkingLevel =
            modelOption === 'pro_audio' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL;

          try {
            const session = await getLiveAi().live.connect({
              model: AI_MODEL_CONFIG.liveModel,
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
                systemInstruction,
                outputAudioTranscription: {},
                inputAudioTranscription: {},
                thinkingConfig: { thinkingLevel },
              },
              callbacks: {
                onmessage: (message: LiveServerMessage) => {
                  if (isClosing) return;

                  const content = message.serverContent;
                  if (content?.modelTurn?.parts) {
                    for (const part of content.modelTurn.parts) {
                      if (part.inlineData?.data) {
                        if (!isSpeaking) {
                          isSpeaking = true;
                        }
                        let latencyMs: number | undefined;
                        if (lastTurnSentAt > 0 && !measuredFirstAudioForTurn) {
                          latencyMs = Date.now() - lastTurnSentAt;
                          measuredFirstAudioForTurn = true;
                        }
                        sendJson({
                          type: 'audio',
                          data: part.inlineData.data,
                          ...(latencyMs !== undefined ? { latencyMs } : {}),
                        });
                      }
                    }
                  }

                  if (content?.outputTranscription?.text) {
                    sendJson({
                      type: 'outputTranscript',
                      text: content.outputTranscription.text,
                    });
                  }

                  if (content?.inputTranscription?.text) {
                    lastTurnSentAt = Date.now();
                    measuredFirstAudioForTurn = false;
                    sendJson({
                      type: 'inputTranscript',
                      text: content.inputTranscription.text,
                    });
                  }

                  if (content?.interrupted) {
                    isSpeaking = false;
                    measuredFirstAudioForTurn = false;
                    sendJson({ type: 'interrupted' });
                  }

                  if (content?.turnComplete) {
                    isSpeaking = false;
                    measuredFirstAudioForTurn = false;
                    sendJson({ type: 'turnComplete' });
                  }
                },
                onerror: (err: ErrorEvent) => {
                  const classified = classifyGeminiError(err?.message || 'Gemini Live connection error');
                  console.error('[Aveylo Live] Upstream error:', classified.code);
                  sendJson({
                    type: 'error',
                    code: classified.code,
                    message: classified.message,
                    hint: classified.hint,
                  });
                },
                onclose: (event: CloseEvent) => {
                  liveSession = null;
                  isSpeaking = false;
                  if (!isClosing) {
                    sendJson({
                      type: 'closed',
                      code: event?.code ?? 1000,
                      reason: event?.reason || 'Session closed',
                    });
                  }
                },
              },
            });

            if (isClosing) {
              session.close();
              return;
            }

            liveSession = session;
            sendJson({
              type: 'setupComplete',
              connectMs: Date.now() - connectStartedAt,
              model: AI_MODEL_CONFIG.liveModel,
              voice: voiceName,
            });

            for (const chunk of bufferedAudio) {
              session.sendRealtimeInput({
                audio: { data: chunk, mimeType: 'audio/pcm;rate=16000' },
              });
            }
            bufferedAudio.length = 0;
          } catch (err: unknown) {
            const classified = classifyGeminiError(err);
            console.error('[Aveylo Live] Connect failed:', classified.code);
            sendJson({
              type: 'error',
              code: classified.code,
              message: classified.message,
              hint: classified.hint,
            });
          }
          return;
        }

        // TRUE FULL-DUPLEX: Always forward 16kHz PCM audio so Gemini Live supports natural barge-in
        if (msg.type === 'audio' && typeof msg.data === 'string') {
          if (!liveSession) {
            bufferedAudio.push(msg.data);
            if (bufferedAudio.length > 50) bufferedAudio.shift();
            return;
          }
          if (msg.speechEnd) {
            lastTurnSentAt = Date.now();
            measuredFirstAudioForTurn = false;
          }
          try {
            liveSession.sendRealtimeInput({
              audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
            });
          } catch {
            sendJson({ type: 'error', code: 'NETWORK_ERROR', message: 'Failed to forward audio stream.' });
          }
          return;
        }

        // Live JPEG camera frame input (<= 1 FPS from client)
        if (msg.type === 'video' && typeof msg.data === 'string') {
          if (!liveSession) return;
          try {
            liveSession.sendRealtimeInput({
              video: { data: msg.data, mimeType: msg.mimeType || 'image/jpeg' },
            });
          } catch {
            // ignore transient frame errors
          }
          return;
        }

        if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          if (!liveSession) return;
          const cleanText = msg.text.trim().slice(0, AI_MODEL_CONFIG.maxMessageChars);
          lastTurnSentAt = Date.now();
          measuredFirstAudioForTurn = false;
          try {
            liveSession.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: cleanText }] }],
              turnComplete: true,
            });
          } catch {
            sendJson({ type: 'error', code: 'NETWORK_ERROR', message: 'Failed to send text turn.' });
          }
          return;
        }

        if (msg.type === 'contextUpdate' && msg.config && liveSession) {
          try {
            const nextPrompt = buildIshaSystemPrompt({
              userName: typeof msg.config.userName === 'string' ? msg.config.userName : 'Surya',
              nickname: typeof msg.config.nickname === 'string' ? msg.config.nickname : 'Zavirox',
              preferredLanguage:
                msg.config.preferredLanguage === 'en' ||
                msg.config.preferredLanguage === 'hi' ||
                msg.config.preferredLanguage === 'bn'
                  ? msg.config.preferredLanguage
                  : 'hinglish',
              speakingStyle: msg.config.speakingStyle ?? 'warm',
              expressiveness:
                typeof msg.config.expressiveness === 'number' ? msg.config.expressiveness : 0.72,
              responseLength:
                msg.config.responseLength === 'balanced' ||
                msg.config.responseLength === 'detailed'
                  ? msg.config.responseLength
                  : 'concise',
              incognito: Boolean(msg.config.incognito),
              mode: 'live_voice',
            });
            liveSession.sendContextUpdate({ systemInstruction: nextPrompt });
            sendJson({ type: 'contextUpdated' });
          } catch {
            // fallback gracefully if active session doesn't accept mid-session update
          }
          return;
        }

        if (msg.type === 'interrupt') {
          isSpeaking = false;
          measuredFirstAudioForTurn = false;
          if (liveSession) {
            try {
              liveSession.sendClientContent({
                turnComplete: true,
              });
            } catch {
              // ignore interrupt error if session already closing
            }
          }
          sendJson({ type: 'interrupted' });
          return;
        }

        if (msg.type === 'disconnect') {
          closeSession();
          sendJson({ type: 'closed', code: 1000, reason: 'Disconnected by user' });
        }
      } catch {
        sendJson({ type: 'error', code: 'INVALID_REQUEST', message: 'Malformed WebSocket message.' });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      closeSession();
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, HOST, () => {
    console.log(`Aveylo server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Aveylo server:', err);
  process.exit(1);
});
