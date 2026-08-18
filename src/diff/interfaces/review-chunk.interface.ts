/**
 * A single LLM-safe review chunk extracted from a pull-request diff.
 *
 * The chunker produces one or more `ReviewChunk` objects per file. Each
 * chunk contains a contiguous slice of the diff with enough surrounding
 * context for an AI reviewer to understand the change.
 */
export interface ReviewChunk {
  /** Path to the file in the repository (e.g. `src/app.ts`). */
  filePath: string;

  /** Programming language inferred from the file extension (e.g. `typescript`). */
  language: string;

  /** First line number in the **new** version of the file covered by this chunk. */
  startLine: number;

  /** Last line number (inclusive) in the **new** version of the file. */
  endLine: number;

  /** Line numbers (in the new file) that were added or modified. */
  changedLines: number[];

  /** The raw unified-diff text for this chunk (hunk headers + body lines). */
  diff: string;
}
