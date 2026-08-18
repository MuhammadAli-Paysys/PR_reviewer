import { Injectable, Logger } from '@nestjs/common';
import type { PullRequestFileDiff } from '../../github/interfaces/pull-request-file-diff.interface.js';
import type { DiffConfig } from '../config/diff-config.interface.js';

/**
 * Filters out low-value and non-reviewable files from a pull-request
 * diff set.
 *
 * Responsibilities:
 *  - Drop files matching configured ignore patterns (lock files, build
 *    artifacts, minified bundles, binaries, generated code, …).
 *  - Drop files whose `patch` is `null` or empty (GitHub omits the
 *    patch for very large diffs; those are handled separately by the
 *    worker).
 *  - Drop pure-deletion files (`status === 'removed'` with no patch
 *    lines to review).
 *
 * This service is **pure** — no I/O, no side-effects, fully deterministic.
 */
@Injectable()
export class DiffFilterService {
  private readonly logger = new Logger(DiffFilterService.name);

  /**
   * Filter an array of file diffs, keeping only reviewable files.
   *
   * @param files   Raw file diffs from `GithubService`.
   * @param config  Diff configuration (ignored patterns, …).
   * @returns       Files that should proceed to parsing / chunking.
   */
  filter(files: PullRequestFileDiff[], config: DiffConfig): PullRequestFileDiff[] {
    const result: PullRequestFileDiff[] = [];

    for (const file of files) {
      if (this.isIgnored(file.filename, config.ignoredPatterns)) {
        this.logger.debug(`Ignoring file (matched pattern): ${file.filename}`);
        continue;
      }

      if (!this.hasReviewablePatch(file)) {
        this.logger.debug(`Skipping file (no reviewable patch): ${file.filename}`);
        continue;
      }

      result.push(file);
    }

    this.logger.log(
      `Filtered ${files.length} files → ${result.length} reviewable (${files.length - result.length} ignored)`,
    );

    return result;
  }

  /**
   * Check whether a file path matches any of the ignored patterns.
   *
   * Patterns support `*` (matches a single path segment) and `**`
   * (matches zero or more path segments).
   */
  isIgnored(filePath: string, patterns: string[]): boolean {
    return patterns.some((pattern) => this.matchPattern(filePath, pattern));
  }

  /**
   * Determine whether a file diff has a patch worth reviewing.
   *
   * Files with `null` or empty patches are skipped. Pure removals
   * (`status === 'removed'`) are also skipped because there are no
   * new-file lines to comment on.
   */
  hasReviewablePatch(file: PullRequestFileDiff): boolean {
    if (file.status === 'removed') {
      return false;
    }

    if (file.patch === null || file.patch === undefined) {
      return false;
    }

    if (file.patch.trim().length === 0) {
      return false;
    }

    return true;
  }

  // ── Private helpers ──────────────────────────────────────────────────

  /**
   * Match a file path against a single glob pattern.
   *
   * The pattern is split into segments by `/`. `**` matches zero or
   * more segments; `*` matches exactly one segment (which may itself
   * contain dots, e.g. `*.min.js` → `*` matches `app`, `.min.js` is
   * a literal suffix).
   *
   * Implementation uses a recursive segment matcher.
   */
  private matchPattern(filePath: string, pattern: string): boolean {
    const fileSegments = filePath.split('/');
    const patternSegments = pattern.split('/');
    return this.matchSegments(fileSegments, 0, patternSegments, 0);
  }

  /**
   * Recursive segment matcher.
   *
   * @param fileSegs    File path segments.
   * @param fileIdx     Current index into fileSegs.
   * @param patternSegs Pattern segments.
   * @param patternIdx  Current index into patternSegs.
   */
  private matchSegments(
    fileSegs: string[],
    fileIdx: number,
    patternSegs: string[],
    patternIdx: number,
  ): boolean {
    // Base case: both exhausted → match.
    if (patternIdx === patternSegs.length) {
      return fileIdx === fileSegs.length;
    }

    const patternSeg = patternSegs[patternIdx];

    // `**` matches zero or more path segments.
    if (patternSeg === '**') {
      // Try consuming 0, 1, 2, … file segments.
      for (let skip = fileIdx; skip <= fileSegs.length; skip++) {
        if (this.matchSegments(fileSegs, skip, patternSegs, patternIdx + 1)) {
          return true;
        }
      }
      return false;
    }

    // Base case: file exhausted but pattern not → no match (unless `**`).
    if (fileIdx === fileSegs.length) {
      return false;
    }

    // `*` or literal segment — match exactly one file segment.
    if (this.matchSegment(fileSegs[fileIdx], patternSeg)) {
      return this.matchSegments(fileSegs, fileIdx + 1, patternSegs, patternIdx + 1);
    }

    return false;
  }

  /**
   * Match a single file segment against a single pattern segment.
   *
   * `*` within a segment matches any sequence of characters (including
   * dots). A segment without `*` must match literally.
   */
  private matchSegment(fileSeg: string, patternSeg: string): boolean {
    // Fast path: exact match.
    if (patternSeg === fileSeg) return true;

    // No wildcard in pattern → literal mismatch.
    if (!patternSeg.includes('*')) return false;

    // Wildcard match within a single segment.
    return this.wildcardMatch(fileSeg, patternSeg);
  }

  /**
   * Match a string against a pattern containing `*` wildcards.
   *
   * Uses a simple two-pointer algorithm. `*` matches any sequence of
   * characters (including the empty string).
   */
  private wildcardMatch(str: string, pattern: string): boolean {
    let si = 0;
    let pi = 0;
    let starPi = -1;
    let starSi = 0;

    while (si < str.length) {
      if (pi < pattern.length && (pattern[pi] === str[si] || pattern[pi] === '*')) {
        if (pattern[pi] === '*') {
          starPi = pi;
          starSi = si;
          pi++;
        } else {
          si++;
          pi++;
        }
      } else if (starPi !== -1) {
        pi = starPi + 1;
        starSi++;
        si = starSi;
      } else {
        return false;
      }
    }

    while (pi < pattern.length && pattern[pi] === '*') {
      pi++;
    }

    return pi === pattern.length;
  }
}
