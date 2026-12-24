export type ProviderId =
  | 'xai_grok'
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'groq'
  | 'openrouter'
  | 'mistral'
  | 'custom_openai_compat';

export type CredentialSlotId =
  | 'gemini_voice'
  | 'primary_brain'
  | 'secondary_brain';

export type ProviderHealthState =
  | 'UNCONFIGURED'
  | 'READY'
  | 'ACTIVE'
  | 'DEGRADED'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'RECOVERING'
  | 'AUTH_ERROR'
  | 'BILLING_ERROR'
  | 'DISABLED';

export type ProviderErrorCategory =
  | 'missing_key'
  | 'auth_error'
  | 'billing_error'
  | 'permission_error'
  | 'not_found'
  | 'bad_request'
  | 'rate_limited'
  | 'timeout'
  | 'network_error'
  | 'server_error'
  | 'empty_response'
  | 'content_refusal'
  | 'invalid_url'
  | 'cancelled'
  | 'unknown';

export interface ClassifiedProviderError {
  category: ProviderErrorCategory;
  status: number;
  message: string;
  retryable: boolean;
  failoverEligible: boolean;
  retryAfterMs?: number;
  healthState: ProviderHealthState;
  code: string;
}

export interface ProviderMetadata {
  id: ProviderId;
  displayName: string;
  shortName: string;
  description: string;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  envKeyNames: string[];
  supportsStreaming: boolean;
  supportsModelListing: boolean;
  requiresCustomUrl: boolean;
  protocol: 'openai_compat' | 'anthropic_messages' | 'gemini_interactions';
  roleHints: ('primary' | 'secondary' | 'voice')[];
}

export interface NormalizedMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface BrainRequest {
  requestId: string;
  systemPrompt: string;
  messages: NormalizedMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface BrainUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  estimated?: boolean;
}

export interface BrainResponse {
  text: string;
  providerId: ProviderId;
  model: string;
  latencyMs: number;
  firstTokenMs?: number;
  usage?: BrainUsage;
  finishReason?: string;
  refusal?: boolean;
}

export interface CustomEndpointConfig {
  name: string;
  baseUrl: string;
  model: string;
  apiFormat: 'openai_chat_completions';
  customHeaders?: Record<string, string>;
}

export type RoutingMode = 'auto_failover' | 'primary_only' | 'backup_only';

export interface SmartFailoverPolicy {
  autoFailoverEnabled: boolean;
  routingMode: RoutingMode;
  timeoutMs: number;
  maxRetriesPerProvider: number;
  failureThreshold: number;
  recoveryCooldownMs: number;
  autoRecoverPrimary: boolean;
  crossProviderConsent: boolean;
  voiceFallbackToSystemTts: boolean;
  voiceFallbackToTextOnly: boolean;
}

export interface SlotProviderConfig {
  providerId: ProviderId;
  model: string;
  temperature: number;
  timeoutMs: number;
  enabled: boolean;
  voiceName?: string;
  voiceModel?: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  customEndpoint?: CustomEndpointConfig;
}

export interface ProviderSystemConfig {
  slots: Record<CredentialSlotId, SlotProviderConfig>;
  failover: SmartFailoverPolicy;
}

export interface MaskedCredentialInfo {
  slot: CredentialSlotId;
  configured: boolean;
  source: 'vault' | 'env' | 'shared_ref' | 'none';
  sharedFromSlot?: CredentialSlotId;
  maskedKey: string | null;
  providerId: ProviderId;
  updatedAt: number | null;
  lastVerifiedAt: number | null;
}

export interface SlotHealthMetrics {
  slot: CredentialSlotId;
  providerId: ProviderId;
  model: string;
  healthState: ProviderHealthState;
  lastError: string | null;
  lastErrorCategory: ProviderErrorCategory | null;
  lastStatusCode: number | null;
  lastLatencyMs: number | null;
  avgLatencyMs: number | null;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  consecutiveFailures: number;
  rateLimitUntil: number | null;
  circuitOpenedAt: number | null;
  nextProbeAt: number | null;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  tokensUsed: number;
}

export interface FailoverEvent {
  id: string;
  timestamp: number;
  fromSlot: CredentialSlotId;
  fromProvider: ProviderId;
  toSlot: CredentialSlotId;
  toProvider: ProviderId;
  reason: string;
  category: ProviderErrorCategory;
  recovered?: boolean;
}

export interface MaskedProviderKeyInfo {
  providerId: ProviderId;
  configured: boolean;
  source: 'vault' | 'env' | 'none';
  maskedKey: string | null;
  updatedAt: number | null;
  lastVerifiedAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
}

export interface ProvidersStatusSnapshot {
  config: ProviderSystemConfig;
  credentials: Record<CredentialSlotId, MaskedCredentialInfo>;
  providers: Record<ProviderId, MaskedProviderKeyInfo>;
  health: Record<CredentialSlotId, SlotHealthMetrics>;
  activeBrainSlot: 'primary_brain' | 'secondary_brain' | 'none';
  activeProviderId: ProviderId | null;
  failoverCount: number;
  recentFailovers: FailoverEvent[];
  catalog: ProviderMetadata[];
  vaultPersistence: 'encrypted_file' | 'memory_ephemeral';
  geminiLiveEnvConfigured: boolean;
}

export const PROVIDER_CATALOG: ProviderMetadata[] = [
  {
    id: 'xai_grok',
    displayName: 'xAI Grok',
    shortName: 'Grok',
    description: 'Primary reasoning and conversational brain by xAI (separate from Groq).',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3-mini',
    suggestedModels: ['grok-3-mini', 'grok-3', 'grok-2-latest'],
    envKeyNames: ['XAI_API_KEY', 'GROK_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: true,
    requiresCustomUrl: false,
    protocol: 'openai_compat',
    roleHints: ['primary', 'secondary'],
  },
  {
    id: 'gemini',
    displayName: 'Google Gemini',
    shortName: 'Gemini',
    description: 'Primary speaking voice (TTS) and optional intelligent reasoning brain.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-helium',
    suggestedModels: ['gemini-helium', 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-carbon'],
    envKeyNames: ['GEMINI_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: false,
    requiresCustomUrl: false,
    protocol: 'gemini_interactions',
    roleHints: ['voice', 'secondary', 'primary'],
  },
  {
    id: 'openai',
    displayName: 'OpenAI',
    shortName: 'OpenAI',
    description: 'GPT models via OpenAI Chat Completions API.',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    envKeyNames: ['OPENAI_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: true,
    requiresCustomUrl: false,
    protocol: 'openai_compat',
    roleHints: ['secondary', 'primary'],
  },
  {
    id: 'anthropic',
    displayName: 'Anthropic Claude',
    shortName: 'Claude',
    description: 'Claude models via Anthropic Messages API.',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    suggestedModels: ['claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest', 'claude-sonnet-4-20250514'],
    envKeyNames: ['ANTHROPIC_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: false,
    requiresCustomUrl: false,
    protocol: 'anthropic_messages',
    roleHints: ['secondary', 'primary'],
  },
  {
    id: 'deepseek',
    displayName: 'DeepSeek',
    shortName: 'DeepSeek',
    description: 'DeepSeek Chat & Reasoning models (OpenAI-compatible).',
    defaultBaseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    envKeyNames: ['DEEPSEEK_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: true,
    requiresCustomUrl: false,
    protocol: 'openai_compat',
    roleHints: ['secondary', 'primary'],
  },
  {
    id: 'groq',
    displayName: 'Groq',
    shortName: 'Groq',
    description: 'Ultra-fast inference on Groq Cloud (separate from xAI Grok).',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b'],
    envKeyNames: ['GROQ_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: true,
    requiresCustomUrl: false,
    protocol: 'openai_compat',
    roleHints: ['secondary', 'primary'],
  },
  {
    id: 'openrouter',
    displayName: 'OpenRouter',
    shortName: 'OpenRouter',
    description: 'Multi-model routing gateway via OpenRouter.',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    suggestedModels: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-haiku', 'meta-llama/llama-3.3-70b-instruct'],
    envKeyNames: ['OPENROUTER_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: true,
    requiresCustomUrl: false,
    protocol: 'openai_compat',
    roleHints: ['secondary', 'primary'],
  },
  {
    id: 'mistral',
    displayName: 'Mistral AI',
    shortName: 'Mistral',
    description: 'Mistral models via La Plateforme API.',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    suggestedModels: ['mistral-small-latest', 'mistral-medium-latest', 'mistral-large-latest'],
    envKeyNames: ['MISTRAL_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: true,
    requiresCustomUrl: false,
    protocol: 'openai_compat',
    roleHints: ['secondary', 'primary'],
  },
  {
    id: 'custom_openai_compat',
    displayName: 'Custom Provider (HTTPS)',
    shortName: 'Custom',
    description: 'Any OpenAI-compatible HTTPS API endpoint with safety validation.',
    defaultBaseUrl: '',
    defaultModel: '',
    suggestedModels: [],
    envKeyNames: [],
    supportsStreaming: true,
    supportsModelListing: true,
    requiresCustomUrl: true,
    protocol: 'openai_compat',
    roleHints: ['secondary', 'primary'],
  },
];

export const PROVIDER_MAP: Record<ProviderId, ProviderMetadata> = Object.fromEntries(
  PROVIDER_CATALOG.map((p) => [p.id, p])
) as Record<ProviderId, ProviderMetadata>;

export function isValidProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && value in PROVIDER_MAP;
}

export function isValidSlotId(value: unknown): value is CredentialSlotId {
  return value === 'gemini_voice' || value === 'primary_brain' || value === 'secondary_brain';
}
