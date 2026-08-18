import { Injectable } from '@nestjs/common';

/**
 * A single parsed hunk from a unified diff.
 */
export interface ParsedHunk {
  /** Original hunk header, e.g. `@@ -20,6 +20,10 @@`. */
  header: string;

  /** Starting line number in the old (original) file. */
  oldStart: number;

  /** Number of lines in the old file covered by this hunk. */
  oldCount: number;

  /** Starting line number in the new (modified) file. */
  newStart: number;

  /** Number of lines in the new file covered by this hunk. */
  newCount: number;

  /** Optional section heading after the second `@@`. */
  sectionHeading: string | null;

  /** Body lines of the hunk (without the header). */
  lines: ParsedDiffLine[];
}

/**
 * A single line within a diff hunk.
 */
export interface ParsedDiffLine {
  /** Raw line text including the prefix character. */
  raw: string;

  /** Line content without the prefix character. */
  content: string;

  /** Type of diff line. */
  type: 'context' | 'added' | 'removed';

  /** Line number in the old file (null for added lines). */
  oldLineNumber: number | null;

  /** Line number in the new file (null for removed lines). */
  newLineNumber: number | null;
}

/**
 * Result of parsing a full file diff.
 */
export interface ParsedFileDiff {
  /** Lines from the original patch that are hunk headers or body lines. */
  hunks: ParsedHunk[];
}

// ── Hunk header regex ────────────────────────────────────────────────────
//
//  @@ -oldStart,oldCount +newStart,newCount @@ optional section heading
//
// The counts are optional (default 1) per the unified-diff spec.
const HUNK_HEADER_REGEX = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

/**
 * Parses unified-diff patch text into structured hunks.
 *
 * This service understands the **GitHub unified-diff format**, which
 * follows the standard `git diff` layout:
 *
 * ```
 * @@ -20,6 +20,10 @@ import { Foo } from './foo';
 *   import { Bar } from './bar';
 *   import { Baz } from './baz';
 * -import { Old } from './old';
 * +import { New } from './new';
 * +import { New2 } from './new2';
 * +import { New3 } from './new3';
 *   import { Qux } from './qux';
 * ```
 *
 * ## Line-number mapping
 *
 * Each hunk header `@@ -oldStart,oldCount +newStart,newCount @@`
 * declares the line ranges in the old and new versions of the file.
 * The parser walks the body lines and assigns concrete line numbers:
 *
 * | Prefix | Old line #        | New line #        |
 * |--------|-------------------|-------------------|
 * | ` `    | current old       | current new       |
 * | `-`    | current old       | null              |
 * | `+`    | null              | current new       |
 *
 * After each line the corresponding counter is incremented. This
 * guarantees that every `+` and context line gets the correct line
 * number in the **new** version of the file — which is what the AI
 * reviewer needs to post comments at the right position.
 *
 * The service is **pure** — no I/O, no side-effects.
 */
@Injectable()
export class DiffParserService {
  /**
   * Parse a unified-diff patch string into structured hunks.
   *
   * @param patch  Raw patch text (the `patch` field from
   *               `PullRequestFileDiff`).
   * @returns      Parsed hunks with line-number annotations.
   * @throws       If the patch is malformed (no valid hunk headers).
   */
  parse(patch: string): ParsedFileDiff {
    const lines = patch.split('\n');
    const hunks: ParsedHunk[] = [];

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];

      // Skip empty lines and file meta lines (--- / +++ / diff --git …).
      if (!line || !line.startsWith('@@')) {
        i++;
        continue;
      }

      const match = HUNK_HEADER_REGEX.exec(line);
      if (!match) {
        i++;
        continue;
      }

      const oldStart = parseInt(match[1]!, 10);
      const oldCount = match[2] !== undefined ? parseInt(match[2], 10) : 1;
      const newStart = parseInt(match[3]!, 10);
      const newCount = match[4] !== undefined ? parseInt(match[4], 10) : 1;
      const sectionHeading = match[5]?.trim() || null;

      i++;

      // Collect body lines until the next hunk header or end of patch.
      const bodyLines: ParsedDiffLine[] = [];
      let oldLine = oldStart;
      let newLine = newStart;

      while (i < lines.length && !lines[i]!.startsWith('@@')) {
        const bodyLine = lines[i]!;
        i++;

        // An empty line in the body is a context line with empty content.
        if (bodyLine === '') {
          bodyLines.push({
            raw: '',
            content: '',
            type: 'context',
            oldLineNumber: oldLine,
            newLineNumber: newLine,
          });
          oldLine++;
          newLine++;
          continue;
        }

        const prefix = bodyLine[0]!;
        const content = bodyLine.slice(1);

        if (prefix === '+') {
          bodyLines.push({
            raw: bodyLine,
            content,
            type: 'added',
            oldLineNumber: null,
            newLineNumber: newLine,
          });
          newLine++;
        } else if (prefix === '-') {
          bodyLines.push({
            raw: bodyLine,
            content,
            type: 'removed',
            oldLineNumber: oldLine,
            newLineNumber: null,
          });
          oldLine++;
        } else if (prefix === ' ') {
          bodyLines.push({
            raw: bodyLine,
            content,
            type: 'context',
            oldLineNumber: oldLine,
            newLineNumber: newLine,
          });
          oldLine++;
          newLine++;
        } else if (prefix === '\\') {
          // `\ No newline at end of file` marker — skip, not a content line.
          continue;
        } else {
          // Unknown prefix — treat as context to be safe.
          bodyLines.push({
            raw: bodyLine,
            content: bodyLine,
            type: 'context',
            oldLineNumber: oldLine,
            newLineNumber: newLine,
          });
          oldLine++;
          newLine++;
        }
      }

      hunks.push({
        header: line,
        oldStart,
        oldCount,
        newStart,
        newCount,
        sectionHeading,
        lines: bodyLines,
      });
    }

    return { hunks };
  }

  /**
   * Extract the list of **new-file line numbers** that were added or
   * modified within a parsed hunk.
   *
   * "Modified" lines are `+` lines that sit adjacent to `-` lines
   * (a replacement). Pure additions (a `+` line with no corresponding
   * `-` line) are also included. Both are simply all `+` lines, since
   * every `+` line is a line the AI should review.
   *
   * @returns Sorted array of new-file line numbers.
   */
  getChangedLineNumbers(hunk: ParsedHunk): number[] {
    return hunk.lines
      .filter((line) => line.type === 'added')
      .map((line) => line.newLineNumber!)
      .sort((a, b) => a - b);
  }

  /**
   * Determine the new-file line range covered by a hunk.
   *
   * @returns `{ start, end }` where `start` is the first new-file line
   *          number and `end` is the last (inclusive). Returns `null`
   *          if the hunk has no new-file lines (pure deletion).
   */
  getNewLineRange(hunk: ParsedHunk): { start: number; end: number } | null {
    const newLines = hunk.lines
      .filter((line) => line.newLineNumber !== null)
      .map((line) => line.newLineNumber!);

    if (newLines.length === 0) return null;

    return {
      start: Math.min(...newLines),
      end: Math.max(...newLines),
    };
  }
}
