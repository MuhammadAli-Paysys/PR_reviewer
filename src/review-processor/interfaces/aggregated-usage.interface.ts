/**
 * Aggregated token-usage and timing statistics collected across all
 * AI-review calls for a single pull-request review.
 */
export interface AggregatedUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  model: string;
  /** Processing duration in milliseconds. */
  processingDurationMs: number;
}

/**
 * A candidate finding produced by the AI reviewer, before deterministic
 * validation.  This is simply an {@link AIFinding} tagged with the
 * chunk it came from, so the processor can build the changed-lines map
 * for the validation service.
 */
export interface CandidateFinding {
  filePath: string;
  line: number;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category:
    | 'correctness'
    | 'security'
    | 'performance'
    | 'reliability'
    | 'maintainability';
  title: string;
  description: string;
  suggestion: string;
  confidence: number;
}
