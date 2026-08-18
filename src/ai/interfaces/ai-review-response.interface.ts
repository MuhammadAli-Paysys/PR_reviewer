import type { AIFinding } from './ai-finding.interface.js';

/**
 * The structured response expected from the LLM provider.
 *
 * The provider must return a JSON object that conforms to this shape.
 * {@link AIResponseValidator} checks every field before the findings are
 * accepted.
 */
export interface AIReviewResponse {
  findings: AIFinding[];
}

/**
 * Token-usage statistics reported by the provider for a single call.
 *
 * Values are in tokens.  `totalTokens` may be derived by the provider if
 * the upstream API does not return it directly.
 */
export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/**
 * The full result of an AI review pass for a single chunk.
 */
export interface AIReviewResult {
  findings: AIFinding[];
  usage: TokenUsage;
  model: string;
}
