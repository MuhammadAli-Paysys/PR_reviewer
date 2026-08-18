import { Injectable, Logger } from '@nestjs/common';
import type { ReviewChunk } from '../interfaces/review-chunk.interface.js';
import type { DiffConfig } from '../config/diff-config.interface.js';
import {
  DiffParserService,
  type ParsedHunk,
} from './diff-parser.service.js';

/**
 * Splits parsed diff hunks into LLM-safe review chunks.
 *
 * Goals:
 *  1. **Never exceed `maxChunkSize` lines** per chunk (including the
 *     hunk header). This keeps each chunk within a typical LLM context
 *     window.
 *  2. **Avoid breaking logical hunks** whenever possible. If a hunk
 *     fits within `maxChunkSize`, it is emitted as a single chunk.
 *  3. **Merge adjacent small hunks** into a single chunk when they
 *     fit within the limit, preserving logical context between them.
 *  4. **Split large hunks** at line boundaries, keeping `contextLines`
 *     of surrounding context on each side of the split.
 *
 * The chunker is **pure** and deterministic.
 */
@Injectable()
export class DiffChunkerService {
  private readonly logger = new Logger(DiffChunkerService.name);

  constructor(private readonly parser: DiffParserService) {}

  /**
   * Chunk a single file's parsed hunks into review chunks.
   *
   * @param filePath  Path to the file in the repo.
   * @param language  Programming language (from file extension).
   * @param hunks     Parsed hunks from `DiffParserService`.
   * @param config    Diff configuration.
   * @returns         One or more `ReviewChunk` objects.
   */
  chunk(
    filePath: string,
    language: string,
    hunks: ParsedHunk[],
    config: DiffConfig,
  ): ReviewChunk[] {
    if (hunks.length === 0) return [];

    const chunks: ReviewChunk[] = [];

    // First, split any hunks that individually exceed maxChunkSize.
    const splitHunks: ParsedHunk[] = [];
    for (const hunk of hunks) {
      const hunkLineCount = hunk.lines.length + 1; // +1 for header
      if (hunkLineCount > config.maxChunkSize) {
        const parts = this.splitLargeHunk(hunk, config);
        splitHunks.push(...parts);
        this.logger.debug(
          `Split large hunk (${hunkLineCount} lines) into ${parts.length} parts for ${filePath}`,
        );
      } else {
        splitHunks.push(hunk);
      }
    }

    // Then, greedily merge adjacent hunks into chunks.
    let currentHunks: ParsedHunk[] = [];
    let currentLineCount = 0;

    for (const hunk of splitHunks) {
      const hunkLineCount = hunk.lines.length + 1; // +1 for header

      if (currentHunks.length === 0) {
        currentHunks = [hunk];
        currentLineCount = hunkLineCount;
      } else if (currentLineCount + hunkLineCount <= config.maxChunkSize) {
        // Merge into current chunk.
        currentHunks.push(hunk);
        currentLineCount += hunkLineCount;
      } else {
        // Flush current chunk, start a new one.
        chunks.push(this.buildChunk(filePath, language, currentHunks));
        currentHunks = [hunk];
        currentLineCount = hunkLineCount;
      }
    }

    // Flush remaining.
    if (currentHunks.length > 0) {
      chunks.push(this.buildChunk(filePath, language, currentHunks));
    }

    this.logger.debug(
      `Chunked ${filePath}: ${hunks.length} hunks → ${chunks.length} chunks`,
    );

    return chunks;
  }

  // ── Private helpers ──────────────────────────────────────────────────

  /**
   * Split a hunk that exceeds `maxChunkSize` into smaller parts.
   *
   * The split happens at line boundaries. Each part retains the
   * `contextLines` from the end of the previous part to preserve
   * continuity. Each part gets a synthetic hunk header with corrected
   * line numbers.
   */
  private splitLargeHunk(hunk: ParsedHunk, config: DiffConfig): ParsedHunk[] {
    const parts: ParsedHunk[] = [];
    const maxBodyLines = config.maxChunkSize - 1; // -1 for header
    const context = config.contextLines;

    let startIdx = 0;

    while (startIdx < hunk.lines.length) {
      // Take up to maxBodyLines lines.
      let endIdx = Math.min(startIdx + maxBodyLines, hunk.lines.length);

      // If this is not the last part, add trailing context lines.
      if (endIdx < hunk.lines.length) {
        endIdx = Math.min(endIdx + context, hunk.lines.length);
      }

      // If this is not the first part, include leading context.
      if (startIdx > 0) {
        startIdx = Math.max(startIdx - context, 0);
      }

      const partLines = hunk.lines.slice(startIdx, endIdx);

      // Compute old/new start lines for the synthetic header.
      const firstLine = partLines[0];
      const oldStart = firstLine?.oldLineNumber ?? hunk.oldStart;
      const newStart = firstLine?.newLineNumber ?? hunk.newStart;

      // Count old and new lines in this part.
      let oldCount = 0;
      let newCount = 0;
      for (const line of partLines) {
        if (line.type === 'context') {
          oldCount++;
          newCount++;
        } else if (line.type === 'added') {
          newCount++;
        } else if (line.type === 'removed') {
          oldCount++;
        }
      }

      const header = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;

      parts.push({
        header,
        oldStart,
        oldCount,
        newStart,
        newCount,
        sectionHeading: hunk.sectionHeading,
        lines: partLines,
      });

      startIdx = endIdx;
    }

    return parts;
  }

  /**
   * Build a `ReviewChunk` from one or more merged hunks.
   */
  private buildChunk(
    filePath: string,
    language: string,
    hunks: ParsedHunk[],
  ): ReviewChunk {
    // Collect all changed (added) line numbers across all hunks.
    const changedLines: number[] = [];
    for (const hunk of hunks) {
      changedLines.push(...this.parser.getChangedLineNumbers(hunk));
    }

    // Determine the new-file line range across all hunks.
    let startLine = Infinity;
    let endLine = -Infinity;
    for (const hunk of hunks) {
      const range = this.parser.getNewLineRange(hunk);
      if (range) {
        startLine = Math.min(startLine, range.start);
        endLine = Math.max(endLine, range.end);
      }
    }

    // Fallback if the chunk is pure deletion (no new lines).
    if (startLine === Infinity || endLine === -Infinity) {
      startLine = hunks[0]!.newStart;
      endLine = startLine;
    }

    // Reconstruct the diff text from the hunks.
    const diffText = hunks
      .map((hunk) => {
        const bodyLines = hunk.lines.map((line) => line.raw).join('\n');
        return `${hunk.header}\n${bodyLines}`;
      })
      .join('\n');

    return {
      filePath,
      language,
      startLine,
      endLine,
      changedLines: [...new Set(changedLines)].sort((a, b) => a - b),
      diff: diffText,
    };
  }
}
