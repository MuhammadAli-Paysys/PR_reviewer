import type { AIReviewInput } from './ai-review-input.interface.js';
import type { AIReviewResponse, TokenUsage } from './ai-review-response.interface.js';

export type { TokenUsage };

/**
 * Abstract provider interface for LLM-backed code review.
 *
 * The concrete implementation (e.g. {@link LLMProvider}) is registered as
 * a NestJS provider and can be swapped at the DI container level.  This
 * keeps the rest of the system decoupled from any specific SDK or vendor.
 *
 * Contract:
 *  - The implementation MUST NOT call any GitHub APIs.
 *  - The implementation MUST return structured JSON, not free-form text.
 *  - Transient failures (timeouts, rate-limits, 5xx) should be surfaced
 *    as thrown errors so the caller can retry.
 */
export interface AIProvider {
  /**
   * Send the review request to the LLM and return a structured response.
   *
   * @param systemPrompt  The system-level instructions that define reviewer
   *                       behaviour (kept outside the service implementation).
   * @param userPrompt    The user-level message containing the diff and
   *                       metadata built by {@link ReviewPromptBuilder}.
   * @param options       Optional request options.
   * @returns The raw structured response and token-usage statistics.
   */
  review(
    systemPrompt: string,
    userPrompt: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ response: AIReviewResponse; usage: TokenUsage; model: string }>;
}

/**
 * Injection token used when registering a concrete {@link AIProvider}.
 *
 * Using a symbol token allows the implementation to be swapped without
 * changing the consumer code.
 */
export const AI_PROVIDER = Symbol('AI_PROVIDER');

/**
 * Configuration for the AI review module.
 */
export interface AIConfig {
  /** API key for the LLM provider. */
  apiKey: string;
  /** Model identifier (e.g. `gpt-4o`, `claude-3-5-sonnet-20241022`). */
  model: string;
  /** Maximum tokens in the completion. */
  maxTokens: number;
  /** Sampling temperature (0 = deterministic). */
  temperature: number;
  /** Maximum retry attempts for transient failures. */
  maxRetries: number;
  /** Base delay in ms for exponential back-off. */
  retryBaseDelayMs: number;
  /** Request timeout in ms. */
  timeoutMs: number;
}

/** Sensible defaults; `apiKey` and `model` must be supplied at runtime. */
export const DEFAULT_AI_CONFIG: Omit<AIConfig, 'apiKey' | 'model'> = {
  maxTokens: 4096,
  temperature: 0,
  maxRetries: 3,
  retryBaseDelayMs: 1000,
  timeoutMs: 120_000,
};
