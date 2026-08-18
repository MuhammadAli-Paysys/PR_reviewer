import type { AIFinding } from '../../ai/interfaces/ai-finding.interface.js';

/**
 * A validated, de-duplicated finding ready to be stored or published.
 *
 * This is the post-validation analogue of {@link AIFinding}.  It is
 * produced by {@link ReviewValidationService} after all deterministic
 * filtering rules have been applied.
 */
export interface ReviewFinding {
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

/**
 * Convert an {@link AIFinding} to a {@link ReviewFinding}.
 *
 * The shapes are identical today; the conversion exists so that the
 * validation layer owns the output type and callers do not depend on
 * the raw AI interface.
 */
export function toReviewFinding(f: AIFinding): ReviewFinding {
  return {
    filePath: f.filePath,
    line: f.line,
    severity: f.severity,
    category: f.category,
    title: f.title,
    description: f.description,
    suggestion: f.suggestion,
    confidence: f.confidence,
  };
}
