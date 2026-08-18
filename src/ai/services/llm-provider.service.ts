import { Injectable, Logger } from '@nestjs/common';
import type { AIProvider, AIConfig, TokenUsage } from '../interfaces/ai-provider.interface.js';
import type { AIReviewResponse } from '../interfaces/ai-review-response.interface.js';
import {
  AIProviderError,
  AIConfigError,
  AIResponseValidationError,
} from '../ai.errors.js';
import { DEFAULT_AI_CONFIG } from '../interfaces/ai-provider.interface.js';

/**
 * Request body sent to the OpenAI-compatible chat-completions endpoint.
 * Kept private to this module.
 */
interface ChatCompletionRequest {
  model: string;
  messages: { role: 'system' | 'user'; content: string }[];
  temperature: number;
  max_tokens: number;
  response_format: { type: 'json_object' };
}

/**
 * Subset of the OpenAI chat-completion response that we care about.
 */
interface ChatCompletionResponse {
  choices: Array<{
    message: { content: string | null };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

/**
 * Concrete {@link AIProvider} that talks to an OpenAI-compatible
 * chat-completions API (OpenAI, Azure OpenAI, OpenRouter, vLLM, etc.).
 *
 * Features:
 *  - Structured output via `response_format: { type: 'json_object' }`.
 *  - Exponential back-off retry for transient failures (429, 5xx, network).
 *  - Token-usage tracking.
 *  - Configurable timeout via AbortController.
 *  - No GitHub API calls — purely an LLM client.
 *
 * The endpoint URL, API key, and model are read from environment variables
 * at construction time, following the project's existing config pattern.
 */
@Injectable()
export class LLMProvider implements AIProvider {
  private readonly logger = new Logger(LLMProvider.name);
  private readonly config: AIConfig;
  private readonly endpoint: string;

  constructor() {
    this.config = this.resolveConfig();
    this.endpoint = process.env['LLM_API_ENDPOINT'] ?? 'https://api.openai.com/v1/chat/completions';
  }

  /**
   * Send the review request to the LLM and return the parsed JSON response.
   */
  async review(
    systemPrompt: string,
    userPrompt: string,
  ): Promise<{ response: AIReviewResponse; usage: TokenUsage; model: string }> {
    const body: ChatCompletionRequest = {
      model: this.config.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: this.config.temperature,
      max_tokens: this.config.maxTokens,
      response_format: { type: 'json_object' },
    };

    const raw = await this.fetchWithRetry(body);

    const content = raw.choices?.[0]?.message?.content;
    if (content === null || content === undefined) {
      throw new AIProviderError(
        'LLM returned an empty completion (no content in choices[0].message)',
      );
    }

    const parsed = this.extractJson(content);

    const usage: TokenUsage = {
      promptTokens: raw.usage?.prompt_tokens ?? 0,
      completionTokens: raw.usage?.completion_tokens ?? 0,
      totalTokens:
        raw.usage?.total_tokens ??
        (raw.usage?.prompt_tokens ?? 0) + (raw.usage?.completion_tokens ?? 0),
    };

    this.logger.debug(
      `LLM call completed: ${usage.promptTokens} prompt + ${usage.completionTokens} completion = ${usage.totalTokens} total tokens`,
    );

    return {
      response: parsed as AIReviewResponse,
      usage,
      model: this.config.model,
    };
  }

  /**
   * Expose the resolved config (for diagnostics / tests).
   */
  getConfig(): Readonly<AIConfig> {
    return this.config;
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  /**
   * Extract a JSON object from the LLM completion text.
   *
   * Models occasionally ignore the `response_format: json_object`
   * instruction and return prose with embedded JSON, or wrap the JSON
   * in non-standard markdown fences (e.g. `!```!json`).  This method
   * tries, in order:
   *  1. Direct `JSON.parse`.
   *  2. Strip markdown code fences (standard and non-standard) then parse.
   *  3. Find the first `{` … last `}` substring and parse that.
   *  4. Aggressive cleaning: remove all non-JSON text outside braces.
   *
   * If all strategies fail, an {@link AIResponseValidationError} is
   * thrown (NOT an `AIProviderError`) so the review processor treats
   * it as a per-chunk failure and skips just this chunk instead of
   * failing the entire review.
   */
  private extractJson(content: string): unknown {
    // Strategy 1: direct parse.
    try {
      return JSON.parse(content);
    } catch {
      // continue
    }

    // Strategy 2: strip markdown code fences — standard and non-standard.
    // Handles: ```json, ```, !```!json, !```, ~~~json, etc.
    const stripped = this.stripCodeFences(content);
    try {
      return JSON.parse(stripped);
    } catch {
      // continue
    }

    // Strategy 3: extract the outermost { … } substring.
    const firstBrace = stripped.indexOf('{');
    const lastBrace = stripped.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const substring = stripped.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(substring);
      } catch {
        // continue
      }
    }

    // Strategy 4: aggressive cleaning — strip control chars and try again.
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const cleaned = stripped
        .slice(firstBrace, lastBrace + 1)
        .replace(/[\u0000-\u001F\uFEFF]/g, '') // control chars + BOM
        .replace(/,\s*([}\]])/g, '$1') // trailing commas
        .replace(/\/\/.*$/gm, '') // single-line comments
        .replace(/\/\*[\s\S]*?\*\//g, ''); // multi-line comments
      try {
        return JSON.parse(cleaned);
      } catch {
        // continue
      }
    }

    this.logger.warn(
      `Failed to parse LLM JSON response. Raw content (first 500 chars): ${content.slice(0, 500)}`,
    );

    throw new AIResponseValidationError(
      `LLM completion is not valid JSON: "${content.slice(0, 300)}..."`,
      content,
      ['not-valid-json'],
    );
  }

  /**
   * Strip markdown code fences from LLM output.
   *
   * Handles standard fences (```json, ```) and non-standard variants
   * that some models produce (e.g. `!```!json`, `~~~json`).
   */
  private stripCodeFences(content: string): string {
    return content
      // Remove opening fences: ```json, ```, !```!json, !```, ~~~json, ~~~
      .replace(/^\s*!?~~~(?:json)?\s*!?\n?/gi, '')
      .replace(/^\s*!?```(?:json)?\s*!?\n?/gi, '')
      // Remove closing fences: ```, !```, ~~~
      .replace(/!?```\s*$/g, '')
      .replace(/!?~~~\s*$/g, '')
      // Remove any remaining inline fence markers
      .replace(/!?```(?:json)?/g, '')
      .replace(/!?~~~/g, '')
      .trim();
  }

  /**
   * Resolve configuration from environment variables.
   */
  private resolveConfig(): AIConfig {
    const apiKey = process.env['LLM_API_KEY'];
    if (!apiKey || apiKey.trim() === '') {
      throw new AIConfigError(
        'LLM_API_KEY environment variable is not set. The AI review module requires a valid API key.',
      );
    }

    const model = process.env['LLM_MODEL'];
    if (!model || model.trim() === '') {
      throw new AIConfigError(
        'LLM_MODEL environment variable is not set. Specify the model identifier (e.g. gpt-4o).',
      );
    }

    const maxTokens = this.parseInt(process.env['LLM_MAX_TOKENS'], DEFAULT_AI_CONFIG.maxTokens);
    const temperature = this.parseFloat(
      process.env['LLM_TEMPERATURE'],
      DEFAULT_AI_CONFIG.temperature,
    );
    const maxRetries = this.parseInt(process.env['LLM_MAX_RETRIES'], DEFAULT_AI_CONFIG.maxRetries);
    const retryBaseDelayMs = this.parseInt(
      process.env['LLM_RETRY_BASE_DELAY_MS'],
      DEFAULT_AI_CONFIG.retryBaseDelayMs,
    );
    const timeoutMs = this.parseInt(process.env['LLM_TIMEOUT_MS'], DEFAULT_AI_CONFIG.timeoutMs);

    return {
      apiKey,
      model,
      maxTokens,
      temperature,
      maxRetries,
      retryBaseDelayMs,
      timeoutMs,
    };
  }

  private parseInt(raw: string | undefined, fallback: number): number {
    if (raw === undefined || raw.trim() === '') return fallback;
    const n = Number.parseInt(raw, 10);
    return Number.isNaN(n) ? fallback : n;
  }

  private parseFloat(raw: string | undefined, fallback: number): number {
    if (raw === undefined || raw.trim() === '') return fallback;
    const n = Number.parseFloat(raw);
    return Number.isNaN(n) ? fallback : n;
  }

  /**
   * Execute the fetch request with exponential-back-off retry.
   *
   * Retries on:
   *  - HTTP 429 (rate limit)
   *  - HTTP 5xx (server error)
   *  - Network errors / AbortError (timeout)
   */
  private async fetchWithRetry(body: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      try {
        const result = await this.doFetch(body);
        return result;
      } catch (err) {
        lastError = err;

        const shouldRetry = this.isRetryable(err, attempt);
        if (!shouldRetry) {
          throw err;
        }

        const delay = this.config.retryBaseDelayMs * 2 ** attempt;
        this.logger.warn(
          `LLM request failed (attempt ${attempt + 1}/${this.config.maxRetries + 1}), retrying in ${delay}ms: ${err instanceof Error ? err.message : String(err)}`,
        );
        await this.sleep(delay);
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new AIProviderError('LLM request failed after all retries');
  }

  /**
   * Single fetch attempt with timeout.
   */
  private async doFetch(body: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      let res: Response;
      try {
        res = await fetch(this.endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new AIProviderError(
            `LLM request timed out after ${this.config.timeoutMs}ms`,
            undefined,
            err,
          );
        }
        throw new AIProviderError(
          `LLM request failed: ${err instanceof Error ? err.message : String(err)}`,
          undefined,
          err,
        );
      }

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        if (res.status === 429 || res.status >= 500) {
          throw new AIProviderError(
            `LLM API returned ${res.status}: ${text.slice(0, 500)}`,
            res.status,
          );
        }
        // Non-retryable HTTP error (4xx except 429).
        throw new AIProviderError(
          `LLM API returned ${res.status}: ${text.slice(0, 500)}`,
          res.status,
        );
      }

      const json = (await res.json()) as ChatCompletionResponse;
      return json;
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Determine whether an error is retryable.
   *
   * Retryable conditions:
   *  - HTTP 429 (rate limit)
   *  - HTTP 5xx (server error)
   *  - Network errors (no status code — timeout, connection refused, DNS)
   *
   * Non-retryable:
   *  - HTTP 4xx except 429 (client errors — bad request, auth, etc.)
   */
  private isRetryable(err: unknown, attempt: number): boolean {
    if (attempt >= this.config.maxRetries) return false;
    if (err instanceof AIProviderError) {
      // No status code → network error / timeout → retryable
      if (err.statusCode === undefined) return true;
      return err.statusCode === 429 || err.statusCode >= 500;
    }
    // Unknown error types are treated as retryable (defensive).
    return true;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
