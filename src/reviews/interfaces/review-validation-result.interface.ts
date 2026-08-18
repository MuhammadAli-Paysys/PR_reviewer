import type { ReviewFinding } from '../interfaces/review-finding.interface.js';

/**
 * The result of validating a batch of AI-generated findings.
 */
export interface ReviewValidationResult {
  /** Findings that passed all validation rules, sorted by severity. */
  accepted: ReviewFinding[];

  /** Findings that were rejected, with a human-readable reason. */
  rejected: {
    finding: ReviewFinding;
    reason: string;
  }[];
}
