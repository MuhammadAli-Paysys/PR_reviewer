import { Injectable, Logger } from '@nestjs/common';
import type { AIFinding } from '../../ai/interfaces/ai-finding.interface.js';
import type { ReviewFinding } from '../interfaces/review-finding.interface.js';
import { toReviewFinding } from '../interfaces/review-finding.interface.js';
import type { ReviewValidationResult } from '../interfaces/review-validation-result.interface.js';
import {
  type ReviewValidationConfig,
  type Severity,
  SEVERITY_ORDER,
  CATEGORY_VALUES,
  DEFAULT_REVIEW_VALIDATION_CONFIG,
} from '../config/review-validation-config.interface.js';

/**
 * Deterministic validation layer that sits between the AI reviewer and
 * stored/published findings.
 *
 * Pipeline (all rules are deterministic — no LLM calls):
 *
 *  1.  Reject findings whose line is not in the changed-lines set.
 *  2.  Reject findings below the confidence threshold.
 *  3.  Reject findings below the minimum severity.
 *  4.  Reject findings in excluded categories.
 *  5.  Reject findings with empty / meaningless required fields.
 *  6.  Remove duplicates (same file, nearby lines, similar title).
 *  7.  Limit findings per file.
 *  8.  Limit total findings per PR.
 *  9.  Sort accepted findings by severity (critical → low).
 *  10. Prevent the same finding from being stored more than once.
 *
 * The service is pure: it does not mutate its inputs and does not call
 * any external APIs.  An optional AI-based second pass can be layered on
 * top by the caller — this class handles only deterministic rules.
 */
@Injectable()
export class ReviewValidationService {
  private readonly logger = new Logger(ReviewValidationService.name);

  /**
   * Validate a batch of AI findings.
   *
   * @param findings      Raw findings from the AI reviewer (possibly across
   *                       multiple diff chunks).
   * @param changedLines  Map of filePath → set of changed line numbers.
   *                       Findings whose line is not in the set for their
   *                       file are rejected.
   * @param config        Optional configuration override.  Defaults to
   *                       {@link DEFAULT_REVIEW_VALIDATION_CONFIG}.
   * @returns Accepted (sorted) and rejected findings.
   */
  validate(
    findings: AIFinding[],
    changedLines: Map<string, Set<number>>,
    config: Partial<ReviewValidationConfig> = {},
  ): ReviewValidationResult {
    const cfg: ReviewValidationConfig = {
      ...DEFAULT_REVIEW_VALIDATION_CONFIG,
      ...config,
    };

    const accepted: ReviewFinding[] = [];
    const rejected: ReviewValidationResult['rejected'] = [];

    // Track accepted findings per file for per-file limit and dedup.
    const perFileCount = new Map<string, number>();
    // Track accepted finding signatures for idempotency.
    const seenSignatures = new Set<string>();

    for (const raw of findings) {
      const finding = toReviewFinding(raw);

      // Rule 1: line must be a changed line
      const lineSet = changedLines.get(finding.filePath);
      if (!lineSet || !lineSet.has(finding.line)) {
        rejected.push({
          finding,
          reason: `Line ${finding.line} is not in the changed lines for ${finding.filePath}`,
        });
        continue;
      }

      // Rule 2: confidence threshold
      if (finding.confidence < cfg.confidenceThreshold) {
        rejected.push({
          finding,
          reason: `Confidence ${finding.confidence} is below threshold ${cfg.confidenceThreshold}`,
        });
        continue;
      }

      // Rule 3: severity threshold
      if (!this.meetsMinSeverity(finding.severity, cfg.minSeverity)) {
        rejected.push({
          finding,
          reason: `Severity "${finding.severity}" is below minimum "${cfg.minSeverity}"`,
        });
        continue;
      }

      // Rule 4: excluded categories
      if (cfg.excludedCategories.includes(finding.category)) {
        rejected.push({
          finding,
          reason: `Category "${finding.category}" is excluded by configuration`,
        });
        continue;
      }

      // Rule 5: meaningful content
      const contentIssue = this.checkMeaningfulContent(finding);
      if (contentIssue) {
        rejected.push({ finding, reason: contentIssue });
        continue;
      }

      // Rule 10: idempotency — prevent exact same finding from being stored twice
      const sig = this.signature(finding);
      if (seenSignatures.has(sig)) {
        rejected.push({
          finding,
          reason: 'Identical finding already accepted (idempotency guard)',
        });
        continue;
      }

      // Rule 6: dedup (near-duplicate: same file, nearby line, similar title)
      const dupOf = this.findDuplicate(finding, accepted, cfg);
      if (dupOf !== undefined) {
        rejected.push({
          finding,
          reason: `Duplicate of accepted finding at ${dupOf.filePath}:${dupOf.line} ("${dupOf.title}")`,
        });
        continue;
      }

      // Rule 7: per-file limit
      const currentCount = perFileCount.get(finding.filePath) ?? 0;
      if (currentCount >= cfg.maxFindingsPerFile) {
        rejected.push({
          finding,
          reason: `Per-file limit reached (${cfg.maxFindingsPerFile}) for ${finding.filePath}`,
        });
        continue;
      }

      // Rule 8: per-PR limit
      if (accepted.length >= cfg.maxFindingsPerPR) {
        rejected.push({
          finding,
          reason: `Total per-PR limit reached (${cfg.maxFindingsPerPR})`,
        });
        continue;
      }

      // Accept
      accepted.push(finding);
      perFileCount.set(finding.filePath, currentCount + 1);
      seenSignatures.add(sig);
    }

    // Rule 9: sort by severity (critical → low), then by file:line
    accepted.sort((a, b) => this.compareFindings(a, b));

    this.logger.log(
      `Validation complete: ${accepted.length} accepted, ${rejected.length} rejected`,
    );

    return { accepted, rejected };
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  /** Check whether `severity` >= `minSeverity`. */
  private meetsMinSeverity(severity: Severity, min: Severity): boolean {
    return SEVERITY_ORDER.indexOf(severity) <= SEVERITY_ORDER.indexOf(min);
  }

  /** Check that required fields contain meaningful (non-trivial) content. */
  private checkMeaningfulContent(finding: ReviewFinding): string | null {
    if (finding.title.trim().length < 3) {
      return `Title too short ("${finding.title}")`;
    }
    if (finding.description.trim().length < 10) {
      return `Description too short ("${finding.description}")`;
    }
    if (finding.suggestion.trim().length < 5) {
      return `Suggestion too short ("${finding.suggestion}")`;
    }
    // Reject placeholder-like content
    if (/^(n\/?a|none|todo|fixme|placeholder|\.{3,}|[-*]+)$/i.test(finding.title.trim())) {
      return `Title appears to be a placeholder ("${finding.title}")`;
    }
    if (/^(n\/?a|none|todo|fixme|placeholder|\.{3,}|[-*]+)$/i.test(finding.suggestion.trim())) {
      return `Suggestion appears to be a placeholder ("${finding.suggestion}")`;
    }
    return null;
  }

  /**
   * Find an already-accepted finding that is a duplicate of `candidate`.
   *
   * Two findings are duplicates when:
   *  - They are on the same file.
   *  - Their line numbers are within `duplicateLineThreshold`.
   *  - Their titles have a similarity ratio >= `duplicateTitleSimilarity`.
   */
  private findDuplicate(
    candidate: ReviewFinding,
    accepted: ReviewFinding[],
    cfg: ReviewValidationConfig,
  ): ReviewFinding | undefined {
    for (const existing of accepted) {
      if (existing.filePath !== candidate.filePath) continue;

      const lineDiff = Math.abs(existing.line - candidate.line);
      if (lineDiff > cfg.duplicateLineThreshold) continue;

      const similarity = this.titleSimilarity(existing.title, candidate.title);
      if (similarity >= cfg.duplicateTitleSimilarity) {
        return existing;
      }
    }
    return undefined;
  }

  /**
   * Normalised Levenshtein similarity ratio between two strings.
   * Returns a value in [0, 1] where 1 = identical.
   */
  private titleSimilarity(a: string, b: string): number {
    const s1 = a.toLowerCase().trim();
    const s2 = b.toLowerCase().trim();
    if (s1 === s2) return 1;
    if (s1.length === 0 || s2.length === 0) return 0;

    const dist = this.levenshtein(s1, s2);
    const maxLen = Math.max(s1.length, s2.length);
    return 1 - dist / maxLen;
  }

  /** Classic Levenshtein distance with O(min(m,n)) space. */
  private levenshtein(a: string, b: string): number {
    const m = a.length;
    const n = b.length;

    if (m === 0) return n;
    if (n === 0) return m;

    // Ensure `a` is the shorter string for less memory.
    if (m > n) {
      [a, b] = [b, a];
      return this.levenshtein(a, b);
    }

    let prev = new Array<number>(m + 1);
    let curr = new Array<number>(m + 1);

    for (let i = 0; i <= m; i++) prev[i] = i;

    for (let j = 1; j <= n; j++) {
      curr[0] = j;
      const bChar = b.charCodeAt(j - 1);
      for (let i = 1; i <= m; i++) {
        const cost = a.charCodeAt(i - 1) === bChar ? 0 : 1;
        curr[i] = Math.min(
          prev[i] + 1, // deletion
          curr[i - 1] + 1, // insertion
          prev[i - 1] + cost, // substitution
        );
      }
      [prev, curr] = [curr, prev];
    }

    return prev[m];
  }

  /** Deterministic signature for idempotency. */
  private signature(f: ReviewFinding): string {
    return `${f.filePath}:${f.line}:${f.severity}:${f.category}:${f.title.toLowerCase().trim()}`;
  }

  /** Sort comparator: severity first, then file, then line. */
  private compareFindings(a: ReviewFinding, b: ReviewFinding): number {
    const sevDiff = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
    if (sevDiff !== 0) return sevDiff;
    if (a.filePath !== b.filePath) return a.filePath.localeCompare(b.filePath);
    return a.line - b.line;
  }
}
