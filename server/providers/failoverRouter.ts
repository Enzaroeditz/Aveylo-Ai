import {
  classifyThrownError,
  invokeProviderAdapter,
  isProviderAdapterError,
  type AdapterCallContext,
} from './adapters';
import { credentialVault } from './credentialVault';
import {
  PROVIDER_CATALOG,
  PROVIDER_MAP,
  type BrainRequest,
  type BrainResponse,
  type CredentialSlotId,
  type FailoverEvent,
  type ProviderHealthState,
  type ProviderId,
  type ProviderSystemConfig,
  type ProvidersStatusSnapshot,
  type SlotHealthMetrics,
  type SlotProviderConfig,
} from './types';

export interface FailoverExecutionResult {
  response: BrainResponse;
  usedSlot: 'primary_brain' | 'secondary_brain';
  failoverOccurred: boolean;
  failoverNotice?: string;
  recoveryNotice?: string;
}

export interface FailoverRouterDeps {
  invoke?: (req: BrainRequest, ctx: AdapterCallContext) => Promise<BrainResponse>;
  resolveKey?: (slot: CredentialSlotId, providerId: ProviderId) => { key: string | undefined; source: 'vault' | 'env' | 'shared_ref' | 'none' };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_CONFIG: ProviderSystemConfig = {
  slots: {
    gemini_voice: {
      providerId: 'gemini',
      model: 'gemini-3.8-flash-lite-tts',
      voiceName: 'Leda',
      voiceModel: 'gemini-3.8-flash-lite-tts',
      temperature: 0.7,
      timeoutMs: 18_000,
      enabled: true,
    },
    primary_brain: {
      providerId: 'gemini',
      model: 'gemini-2.5-flash',
      temperature: 0.7,
      timeoutMs: 20_000,
      enabled: true,
    },
    secondary_brain: {
      providerId: 'openai',
      model: 'gpt-4o-mini',
      temperature: 0.7,
      timeoutMs: 20_000,
      enabled: true,
    },
  },
  failover: {
    autoFailoverEnabled: true,
    routingMode: 'auto_failover',
    timeoutMs: 20_000,
    maxRetriesPerProvider: 1,
    failureThreshold: 2,
    recoveryCooldownMs: 45_000,
    autoRecoverPrimary: true,
    crossProviderConsent: true,
    voiceFallbackToSystemTts: true,
    voiceFallbackToTextOnly: true,
  },
};

function createEmptyMetrics(slot: CredentialSlotId, config: SlotProviderConfig): SlotHealthMetrics {
  return {
    slot,
    providerId: config.providerId,
    model: config.model,
    healthState: 'UNCONFIGURED',
    lastError: null,
    lastErrorCategory: null,
    lastStatusCode: null,
    lastLatencyMs: null,
    avgLatencyMs: null,
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    consecutiveFailures: 0,
    rateLimitUntil: null,
    circuitOpenedAt: null,
    nextProbeAt: null,
    lastSuccessAt: null,
    lastFailureAt: null,
    tokensUsed: 0,
  };
}

export class ProviderFailoverRouter {
  private config: ProviderSystemConfig;
  private metrics: Record<CredentialSlotId, SlotHealthMetrics>;
  private activeBrainSlot: 'primary_brain' | 'secondary_brain' | 'none' = 'none';
  private recentFailovers: FailoverEvent[] = [];
  private failoverCount = 0;
  private latencySamples: Record<CredentialSlotId, number[]> = {
    gemini_voice: [],
    primary_brain: [],
    secondary_brain: [],
  };
  // Deduplicates requestId to prevent duplicate side effects / double executions
  private processedRequests = new Map<string, { timestamp: number; result: FailoverExecutionResult }>();
  private readonly invokeFn: (req: BrainRequest, ctx: AdapterCallContext) => Promise<BrainResponse>;
  private readonly resolveKeyFn: (slot: CredentialSlotId, providerId: ProviderId) => { key: string | undefined; source: 'vault' | 'env' | 'shared_ref' | 'none' };
  private readonly nowFn: () => number;
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(deps: FailoverRouterDeps = {}) {
    this.config = structuredClone(DEFAULT_CONFIG);
    this.metrics = {
      gemini_voice: createEmptyMetrics('gemini_voice', this.config.slots.gemini_voice),
      primary_brain: createEmptyMetrics('primary_brain', this.config.slots.primary_brain),
      secondary_brain: createEmptyMetrics('secondary_brain', this.config.slots.secondary_brain),
    };
    this.invokeFn = deps.invoke ?? invokeProviderAdapter;
    this.resolveKeyFn = deps.resolveKey ?? ((slot, providerId) => credentialVault.resolveKey(slot, providerId));
    this.nowFn = deps.now ?? (() => Date.now());
    this.sleepFn = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  public getConfig(): ProviderSystemConfig {
    return structuredClone(this.config);
  }

  public updateSlotConfig(slot: CredentialSlotId, patch: Partial<SlotProviderConfig>): void {
    const current = this.config.slots[slot];
    const next: SlotProviderConfig = {
      ...current,
      ...patch,
    };
    const providerChanged = patch.providerId && patch.providerId !== current.providerId;
    if (providerChanged) {
      const meta = PROVIDER_MAP[next.providerId];
      next.model = patch.model?.trim() || meta.defaultModel || next.model;
      this.metrics[slot] = createEmptyMetrics(slot, next);
      this.latencySamples[slot] = [];
    } else {
      this.metrics[slot].model = next.model;
    }
    this.config.slots[slot] = next;

    // Prevent the same provider from occupying both primary and secondary brain roles
    if (
      (slot === 'primary_brain' || slot === 'secondary_brain') &&
      next.enabled &&
      next.providerId
    ) {
      const otherSlot: CredentialSlotId = slot === 'primary_brain' ? 'secondary_brain' : 'primary_brain';
      if (this.config.slots[otherSlot].providerId === next.providerId) {
        const alternate: ProviderId = next.providerId === 'gemini' ? 'openai' : 'gemini';
        this.config.slots[otherSlot] = {
          ...this.config.slots[otherSlot],
          providerId: alternate,
          model: PROVIDER_MAP[alternate].defaultModel,
        };
        this.metrics[otherSlot] = createEmptyMetrics(otherSlot, this.config.slots[otherSlot]);
        this.latencySamples[otherSlot] = [];
        this.syncHealthBaseline(otherSlot);
      }
    }

    if (!next.enabled) {
      this.metrics[slot].healthState = 'DISABLED';
    } else if (this.metrics[slot].healthState === 'DISABLED') {
      this.syncHealthBaseline(slot);
    }
  }

  public updateFailoverPolicy(patch: Partial<ProviderSystemConfig['failover']>): void {
    this.config.failover = {
      ...this.config.failover,
      ...patch,
    };
  }

  public syncHealthBaseline(slot: CredentialSlotId): ProviderHealthState {
    const cfg = this.config.slots[slot];
    const m = this.metrics[slot];
    m.providerId = cfg.providerId;
    m.model = cfg.model;

    if (!cfg.enabled) {
      m.healthState = 'DISABLED';
      return m.healthState;
    }
    const keyInfo = this.resolveKeyFn(slot, cfg.providerId);
    if (!keyInfo.key) {
      m.healthState = 'UNCONFIGURED';
      return m.healthState;
    }
    if (m.healthState === 'UNCONFIGURED' || m.healthState === 'DISABLED') {
      m.healthState = 'READY';
    }
    return m.healthState;
  }

  public recordProbeResult(
    slot: CredentialSlotId,
    ok: boolean,
    latencyMs: number | null,
    err?: unknown
  ): void {
    const m = this.metrics[slot];
    const now = this.nowFn();
    if (ok) {
      m.healthState = this.activeBrainSlot === slot ? 'ACTIVE' : 'READY';
      m.lastError = null;
      m.lastErrorCategory = null;
      m.lastStatusCode = 200;
      m.consecutiveFailures = 0;
      m.circuitOpenedAt = null;
      m.nextProbeAt = null;
      m.rateLimitUntil = null;
      m.lastSuccessAt = now;
      if (latencyMs !== null) {
        this.pushLatency(slot, latencyMs);
      }
      credentialVault.markVerified(slot);
    } else {
      const classified = classifyThrownError(m.providerId, err);
      m.healthState = classified.healthState;
      m.lastError = classified.message;
      m.lastErrorCategory = classified.category;
      m.lastStatusCode = classified.status;
      m.lastFailureAt = now;
      m.consecutiveFailures += 1;
    }
  }

  public forceSwitchToBackup(): { ok: boolean; message: string } {
    this.syncHealthBaseline('secondary_brain');
    if (this.metrics.secondary_brain.healthState === 'UNCONFIGURED') {
      return { ok: false, message: 'Secondary brain is not configured with an API key yet.' };
    }
    this.config.failover.routingMode = 'backup_only';
    this.activeBrainSlot = 'secondary_brain';
    this.metrics.secondary_brain.healthState = 'ACTIVE';
    return {
      ok: true,
      message: `Switched active brain to ${PROVIDER_MAP[this.config.slots.secondary_brain.providerId].displayName}.`,
    };
  }

  public restoreAutoRouting(): { ok: boolean; message: string } {
    this.config.failover.routingMode = 'auto_failover';
    this.metrics.primary_brain.circuitOpenedAt = null;
    this.metrics.primary_brain.nextProbeAt = null;
    this.metrics.primary_brain.consecutiveFailures = 0;
    this.metrics.primary_brain.rateLimitUntil = null;
    this.syncHealthBaseline('primary_brain');
    if (this.metrics.primary_brain.healthState !== 'UNCONFIGURED') {
      this.metrics.primary_brain.healthState = 'READY';
    }
    return {
      ok: true,
      message: `Auto-failover routing restored (Primary: ${PROVIDER_MAP[this.config.slots.primary_brain.providerId].displayName}).`,
    };
  }

  public clearDiagnostics(): void {
    this.recentFailovers = [];
    this.failoverCount = 0;
    for (const slot of ['gemini_voice', 'primary_brain', 'secondary_brain'] as CredentialSlotId[]) {
      const cfg = this.config.slots[slot];
      this.metrics[slot] = createEmptyMetrics(slot, cfg);
      this.latencySamples[slot] = [];
      this.syncHealthBaseline(slot);
    }
  }

  public getStatusSnapshot(): ProvidersStatusSnapshot {
    (['gemini_voice', 'primary_brain', 'secondary_brain'] as CredentialSlotId[]).forEach((s) =>
      this.syncHealthBaseline(s)
    );

    const active =
      this.activeBrainSlot !== 'none'
        ? this.activeBrainSlot
        : this.metrics.primary_brain.healthState !== 'UNCONFIGURED' &&
            this.metrics.primary_brain.healthState !== 'DISABLED' &&
            this.config.failover.routingMode !== 'backup_only'
          ? 'primary_brain'
          : this.metrics.secondary_brain.healthState !== 'UNCONFIGURED' &&
              this.metrics.secondary_brain.healthState !== 'DISABLED'
            ? 'secondary_brain'
            : 'none';

    return {
      config: this.getConfig(),
      credentials: {
        gemini_voice: credentialVault.getMaskedInfo('gemini_voice', this.config.slots.gemini_voice.providerId),
        primary_brain: credentialVault.getMaskedInfo('primary_brain', this.config.slots.primary_brain.providerId),
        secondary_brain: credentialVault.getMaskedInfo('secondary_brain', this.config.slots.secondary_brain.providerId),
      },
      providers: credentialVault.getAllProviderMaskedInfo(),
      health: structuredClone(this.metrics),
      activeBrainSlot: active,
      activeProviderId: active === 'none' ? null : this.config.slots[active].providerId,
      failoverCount: this.failoverCount,
      recentFailovers: [...this.recentFailovers].slice(-12),
      catalog: PROVIDER_CATALOG,
      vaultPersistence: credentialVault.getPersistenceMode(),
      geminiLiveEnvConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    };
  }

  private pushLatency(slot: CredentialSlotId, latencyMs: number): void {
    const arr = this.latencySamples[slot];
    arr.push(latencyMs);
    if (arr.length > 20) arr.shift();
    const avg = Math.round(arr.reduce((sum, n) => sum + n, 0) / arr.length);
    this.metrics[slot].lastLatencyMs = latencyMs;
    this.metrics[slot].avgLatencyMs = avg;
  }

  private isCircuitOpen(slot: CredentialSlotId, now: number): boolean {
    const m = this.metrics[slot];
    if (m.rateLimitUntil && now < m.rateLimitUntil) return true;
    if (m.circuitOpenedAt && m.nextProbeAt && now < m.nextProbeAt) return true;
    return false;
  }

  private markSuccess(slot: 'primary_brain' | 'secondary_brain', response: BrainResponse, wasRecovering: boolean): void {
    const m = this.metrics[slot];
    const otherSlot = slot === 'primary_brain' ? 'secondary_brain' : 'primary_brain';
    m.totalRequests += 1;
    m.successfulRequests += 1;
    m.consecutiveFailures = 0;
    m.circuitOpenedAt = null;
    m.nextProbeAt = null;
    m.rateLimitUntil = null;
    m.lastError = null;
    m.lastErrorCategory = null;
    m.lastStatusCode = 200;
    m.lastSuccessAt = this.nowFn();
    m.healthState = 'ACTIVE';
    if (response.usage?.totalTokens) {
      m.tokensUsed += response.usage.totalTokens;
    }
    this.pushLatency(slot, response.latencyMs);
    this.activeBrainSlot = slot;

    if (this.metrics[otherSlot].healthState === 'ACTIVE') {
      this.metrics[otherSlot].healthState = 'READY';
    }

    if (wasRecovering && slot === 'primary_brain') {
      this.recentFailovers.push({
        id: `rec-${Date.now()}`,
        timestamp: this.nowFn(),
        fromSlot: 'secondary_brain',
        fromProvider: this.config.slots.secondary_brain.providerId,
        toSlot: 'primary_brain',
        toProvider: this.config.slots.primary_brain.providerId,
        reason: 'Primary brain recovered and resumed active service.',
        category: 'unknown',
        recovered: true,
      });
    }
  }

  private markFailure(slot: 'primary_brain' | 'secondary_brain', err: unknown): ReturnType<typeof classifyThrownError> {
    const cfg = this.config.slots[slot];
    const m = this.metrics[slot];
    const now = this.nowFn();
    const classified = isProviderAdapterError(err)
      ? err.classified
      : classifyThrownError(cfg.providerId, err);

    m.totalRequests += 1;
    m.failedRequests += 1;
    m.consecutiveFailures += 1;
    m.lastFailureAt = now;
    m.lastError = classified.message;
    m.lastErrorCategory = classified.category;
    m.lastStatusCode = classified.status;

    if (classified.category === 'rate_limited') {
      m.healthState = 'RATE_LIMITED';
      m.rateLimitUntil = now + (classified.retryAfterMs ?? this.config.failover.recoveryCooldownMs);
    } else if (classified.category === 'auth_error' || classified.category === 'permission_error') {
      m.healthState = 'AUTH_ERROR';
    } else if (classified.category === 'billing_error') {
      m.healthState = 'BILLING_ERROR';
    } else if (m.consecutiveFailures >= this.config.failover.failureThreshold) {
      m.healthState = 'UNAVAILABLE';
      m.circuitOpenedAt = now;
      m.nextProbeAt = now + this.config.failover.recoveryCooldownMs;
    } else {
      m.healthState = classified.healthState;
    }
    return classified;
  }

  private async attemptSlot(
    slot: 'primary_brain' | 'secondary_brain',
    req: BrainRequest,
    onDelta?: (text: string) => void
  ): Promise<BrainResponse> {
    const cfg = this.config.slots[slot];
    const keyInfo = this.resolveKeyFn(slot, cfg.providerId);
    if (!keyInfo.key) {
      throw Object.assign(new Error(`${PROVIDER_MAP[cfg.providerId].displayName} API key is not configured.`), {
        classified: {
          category: 'missing_key',
          status: 503,
          code: 'MISSING_API_KEY',
          message: `${PROVIDER_MAP[cfg.providerId].displayName} API key is not configured.`,
          retryable: false,
          failoverEligible: true,
          healthState: 'UNCONFIGURED',
        },
      });
    }

    const maxRetries = Math.max(0, Math.min(2, this.config.failover.maxRetriesPerProvider));
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let emittedAnyDelta = false;
      try {
        const response = await this.invokeFn(req, {
          providerId: cfg.providerId,
          apiKey: keyInfo.key,
          model: cfg.model,
          customEndpoint: cfg.customEndpoint,
          temperature: cfg.temperature,
          maxTokens: req.maxTokens,
          timeoutMs: cfg.timeoutMs || this.config.failover.timeoutMs,
          signal: req.signal,
          onDelta: onDelta
            ? (chunk) => {
                emittedAnyDelta = true;
                onDelta(chunk);
              }
            : undefined,
        });
        return response;
      } catch (err) {
        lastError = err;
        const classified = isProviderAdapterError(err)
          ? err.classified
          : classifyThrownError(cfg.providerId, err);
        if (classified.category === 'cancelled') throw err;
        // Never retry if tokens were already streamed to client or error is non-retryable
        if (emittedAnyDelta || !classified.retryable || attempt >= maxRetries) {
          throw err;
        }
        const waitMs = Math.min(classified.retryAfterMs ?? 350 * (attempt + 1), 2500);
        if (waitMs > 0) await this.sleepFn(waitMs);
      }
    }
    throw lastError;
  }

  public async execute(
    req: BrainRequest,
    onDelta?: (text: string) => void
  ): Promise<FailoverExecutionResult> {
    // Idempotency check to avoid duplicate execution for repeated requestIds
    const now = this.nowFn();
    for (const [k, v] of this.processedRequests.entries()) {
      if (now - v.timestamp > 60_000) this.processedRequests.delete(k);
    }
    if (req.requestId && this.processedRequests.has(req.requestId)) {
      return this.processedRequests.get(req.requestId)!.result;
    }

    this.syncHealthBaseline('primary_brain');
    this.syncHealthBaseline('secondary_brain');

    const policy = this.config.failover;
    const primaryCfg = this.config.slots.primary_brain;
    const secondaryCfg = this.config.slots.secondary_brain;
    const primaryName = PROVIDER_MAP[primaryCfg.providerId].displayName;
    const secondaryName = PROVIDER_MAP[secondaryCfg.providerId].displayName;

    const primaryReady =
      primaryCfg.enabled &&
      this.metrics.primary_brain.healthState !== 'UNCONFIGURED' &&
      this.metrics.primary_brain.healthState !== 'DISABLED';
    const secondaryReady =
      secondaryCfg.enabled &&
      this.metrics.secondary_brain.healthState !== 'UNCONFIGURED' &&
      this.metrics.secondary_brain.healthState !== 'DISABLED' &&
      policy.crossProviderConsent;

    // Decide ordered candidates
    let order: Array<'primary_brain' | 'secondary_brain'> = [];
    let primaryRecovering = false;

    if (policy.routingMode === 'primary_only') {
      if (primaryReady) order = ['primary_brain'];
    } else if (policy.routingMode === 'backup_only') {
      if (secondaryReady) order = ['secondary_brain'];
    } else {
      // auto_failover mode
      const primaryInCircuit =
        primaryReady &&
        (this.metrics.primary_brain.circuitOpenedAt !== null ||
          this.metrics.primary_brain.healthState === 'UNAVAILABLE' ||
          this.metrics.primary_brain.healthState === 'RATE_LIMITED');
      if (primaryInCircuit) {
        const cooldownElapsed =
          (!this.metrics.primary_brain.nextProbeAt || now >= this.metrics.primary_brain.nextProbeAt) &&
          (!this.metrics.primary_brain.rateLimitUntil || now >= this.metrics.primary_brain.rateLimitUntil);
        if (cooldownElapsed && policy.autoRecoverPrimary) {
          this.metrics.primary_brain.healthState = 'RECOVERING';
          primaryRecovering = true;
          order = secondaryReady ? ['primary_brain', 'secondary_brain'] : ['primary_brain'];
        } else if (secondaryReady) {
          order = ['secondary_brain'];
        } else {
          order = ['primary_brain'];
        }
      } else {
        if (primaryReady) order.push('primary_brain');
        if (policy.autoFailoverEnabled && secondaryReady) order.push('secondary_brain');
      }
    }

    if (order.length === 0) {
      throw Object.assign(
        new Error('No AI brain is currently configured. Add an API key in Config → AI Engine & API Management.'),
        {
          classified: {
            category: 'missing_key',
            status: 503,
            code: 'NO_BRAIN_CONFIGURED',
            message: 'No AI brain is currently configured. Add an API key in Config → AI Engine & API Management.',
            retryable: false,
            failoverEligible: false,
            healthState: 'UNCONFIGURED',
          },
        }
      );
    }

    let firstFailure: ReturnType<typeof classifyThrownError> | null = null;
    let failedFromSlot: 'primary_brain' | 'secondary_brain' | null = null;

    for (let i = 0; i < order.length; i++) {
      const slot = order[i];
      let emittedThisSlot = false;
      try {
        const response = await this.attemptSlot(
          slot,
          req,
          onDelta
            ? (chunk) => {
                emittedThisSlot = true;
                onDelta(chunk);
              }
            : undefined
        );
        this.markSuccess(slot, response, slot === 'primary_brain' && primaryRecovering);

        const failoverOccurred = Boolean(firstFailure && failedFromSlot === 'primary_brain' && slot === 'secondary_brain');
        if (failoverOccurred && firstFailure) {
          this.failoverCount += 1;
          this.recentFailovers.push({
            id: `fo-${Date.now()}-${this.failoverCount}`,
            timestamp: this.nowFn(),
            fromSlot: 'primary_brain',
            fromProvider: primaryCfg.providerId,
            toSlot: 'secondary_brain',
            toProvider: secondaryCfg.providerId,
            reason: firstFailure.message,
            category: firstFailure.category,
          });
          if (this.recentFailovers.length > 25) this.recentFailovers.shift();
        }

        const result: FailoverExecutionResult = {
          response,
          usedSlot: slot,
          failoverOccurred,
          ...(failoverOccurred
            ? {
                failoverNotice: `${primaryName} was temporarily unavailable. Continuing smoothly with ${secondaryName}.`,
              }
            : {}),
          ...(primaryRecovering && slot === 'primary_brain'
            ? { recoveryNotice: `${primaryName} recovered and is active again.` }
            : {}),
        };

        if (req.requestId && !response.refusal) {
          this.processedRequests.set(req.requestId, { timestamp: this.nowFn(), result });
        }
        return result;
      } catch (err) {
        const classified = this.markFailure(slot, err);
        if (classified.category === 'cancelled') throw err;
        // Content refusals must never failover or bypass safety boundaries
        if (classified.category === 'content_refusal') throw err;
        // Do not failover mid-stream after partial text was already delivered
        if (emittedThisSlot) throw err;

        const hasBackup = i < order.length - 1;
        if (hasBackup && classified.failoverEligible && policy.autoFailoverEnabled) {
          firstFailure = classified;
          failedFromSlot = slot;
          continue;
        }
        throw err;
      }
    }

    throw new Error('All configured AI providers failed.');
  }
}

export const failoverRouter = new ProviderFailoverRouter();
