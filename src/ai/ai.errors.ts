/**
 * Errors thrown by the AI review module.
 */

/**
 * Base error for all AI-module failures.
 */
export class AIReviewError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'AIReviewError';
  }
}

/**
 * The LLM response could not be parsed or did not conform to the expected
 * schema.  The raw response is preserved for debugging.
 */
export class AIResponseValidationError extends AIReviewError {
  constructor(
    message: string,
    public readonly rawResponse: unknown,
    public readonly violations: string[] = [],
  ) {
    super(message);
    this.name = 'AIResponseValidationError';
  }
}

/**
 * A transient failure when communicating with the LLM provider
 * (timeout, rate-limit, 5xx).  The caller may retry.
 */
export class AIProviderError extends AIReviewError {
  constructor(
    message: string,
    public readonly statusCode?: number,
    cause?: unknown,
  ) {
    super(message, cause);
    this.name = 'AIProviderError';
  }
}

/**
 * The AI module is misconfigured (missing API key, unknown model, etc.).
 */
export class AIConfigError extends AIReviewError {
  constructor(message: string) {
    super(message);
    this.name = 'AIConfigError';
  }
}
