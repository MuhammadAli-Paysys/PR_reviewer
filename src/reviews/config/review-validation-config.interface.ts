/**
 * Configuration for the deterministic review-validation layer.
 *
 * Every threshold has a sensible default so the service can run without
 * explicit configuration.  All values are overridable at call time via
 * the `config` parameter of
 * {@link ReviewValidationService.validate | validate()}.
 */

/** Severity ranking — lower index = higher priority. */
export const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low'] as const;

export type Severity = (typeof SEVERITY_ORDER)[number];

export const CATEGORY_VALUES = [
  'correctness',
  'security',
  'performance',
  'reliability',
  'maintainability',
] as const;

export type Category = (typeof CATEGORY_VALUES)[number];

export interface ReviewValidationConfig {
  /** Reject findings with confidence below this value. Default: 0.80 */
  confidenceThreshold: number;

  /** Reject findings with severity below this threshold. Default: 'low' (accept all) */
  minSeverity: Severity;

  /**
   * Categories to *exclude* from the review.
   * Default: [] (all categories accepted)
   */
  excludedCategories: Category[];

  /** Maximum number of findings accepted per file. Default: 10 */
  maxFindingsPerFile: number;

  /** Maximum total findings accepted per PR. Default: 50 */
  maxFindingsPerPR: number;

  /**
   * Maximum line difference for two findings on the same file to be
   * considered duplicates. Default: 3
   */
  duplicateLineThreshold: number;

  /**
   * Minimum string-similarity ratio (0–1) for two finding titles to be
   * considered duplicates.  Uses a normalised Levenshtein ratio.
   * Default: 0.6
   */
  duplicateTitleSimilarity: number;
}

export const DEFAULT_REVIEW_VALIDATION_CONFIG: ReviewValidationConfig = {
  confidenceThreshold: 0.8,
  minSeverity: 'low',
  excludedCategories: [],
  maxFindingsPerFile: 10,
  maxFindingsPerPR: 50,
  duplicateLineThreshold: 3,
  duplicateTitleSimilarity: 0.6,
};
