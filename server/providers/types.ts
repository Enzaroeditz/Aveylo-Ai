export type ProviderId =
  | 'gemini'
  | 'openai';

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
  protocol: 'openai_compat' | 'gemini_interactions';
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
    id: 'gemini',
    displayName: 'Google Gemini',
    shortName: 'Gemini',
    description: 'Primary Live voice engine and optional reasoning brain.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-helium', 'gemini-4-hydrogen'],
    envKeyNames: ['GEMINI_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: false,
    requiresCustomUrl: false,
    protocol: 'gemini_interactions',
    roleHints: ['voice', 'primary', 'secondary'],
  },
  {
    id: 'openai',
    displayName: 'OpenAI',
    shortName: 'OpenAI',
    description: 'GPT models via OpenAI Chat Completions API (text reasoning only).',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    envKeyNames: ['OPENAI_API_KEY'],
    supportsStreaming: true,
    supportsModelListing: true,
    requiresCustomUrl: false,
    protocol: 'openai_compat',
    roleHints: ['primary', 'secondary'],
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
