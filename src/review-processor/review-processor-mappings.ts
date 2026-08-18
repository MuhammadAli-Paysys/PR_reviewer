/**
 * Maps AI-review severity / category values to the database enum values
 * used by `CommentSeverity` and `CommentCategory` in the Prisma schema.
 *
 * The AI module uses lowercase severity names (`critical`, `high`, …)
 * while the database uses uppercase (`CRITICAL`, `HIGH`, …).  Similarly,
 * the AI categories are a subset of the database categories.  These
 * mappings keep the conversion in one place so the processor does not
 * scatter string literals.
 */

import { CommentSeverity, CommentCategory, RiskLevel } from '../../generated/prisma/client.js';

/** AI severity → Prisma `CommentSeverity` enum value. */
export const SEVERITY_TO_DB: Record<string, CommentSeverity> = {
  critical: CommentSeverity.CRITICAL,
  high: CommentSeverity.ERROR,
  medium: CommentSeverity.WARNING,
  low: CommentSeverity.INFO,
};

/** AI category → Prisma `CommentCategory` enum value. */
export const CATEGORY_TO_DB: Record<string, CommentCategory> = {
  correctness: CommentCategory.CORRECTNESS,
  security: CommentCategory.SECURITY,
  performance: CommentCategory.PERFORMANCE,
  reliability: CommentCategory.MAINTAINABILITY,
  maintainability: CommentCategory.MAINTAINABILITY,
};

/**
 * Calculate an overall `RiskLevel` for a review based on the accepted
 * findings.
 *
 * The mapping is deterministic:
 *
 * | Condition                              | RiskLevel |
 * |----------------------------------------|-----------|
 * | No findings                            | NONE      |
 * | At least one `critical` finding       | CRITICAL  |
 * | At least one `high` finding           | HIGH      |
 * | At least one `medium` finding         | MEDIUM    |
 * | Only `low` findings                   | LOW       |
 *
 * @param severities  Array of AI-severity strings from accepted findings.
 */
export function calculateRiskLevel(severities: string[]): RiskLevel {
  if (severities.length === 0) return RiskLevel.NONE;

  const has = (s: string) => severities.includes(s);

  if (has('critical')) return RiskLevel.CRITICAL;
  if (has('high')) return RiskLevel.HIGH;
  if (has('medium')) return RiskLevel.MEDIUM;
  return RiskLevel.LOW;
}
