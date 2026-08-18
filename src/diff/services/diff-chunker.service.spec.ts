import { DiffChunkerService } from './diff-chunker.service';
import { DiffParserService } from './diff-parser.service';
import { DEFAULT_DIFF_CONFIG, type DiffConfig } from '../config/diff-config.interface';

describe('DiffChunkerService', () => {
  let chunker: DiffChunkerService;
  let parser: DiffParserService;

  beforeEach(() => {
    parser = new DiffParserService();
    chunker = new DiffChunkerService(parser);
  });

  const config: DiffConfig = {
    ...DEFAULT_DIFF_CONFIG,
    maxChunkSize: 10,
    contextLines: 1,
  };

  const makePatch = (lineCount: number): string => {
    const lines = ['@@ -1,1 +1,' + (lineCount + 1) + ' @@'];
    for (let i = 1; i <= lineCount; i++) {
      lines.push(`+line${i}`);
    }
    return lines.join('\n');
  };

  describe('chunk — single small hunk', () => {
    it('produces a single chunk when hunk fits within maxChunkSize', () => {
      const patch = [
        '@@ -1,3 +1,3 @@',
        ' ctx1',
        '-old',
        '+new',
        ' ctx2',
      ].join('\n');

      const parsed = parser.parse(patch);
      const chunks = chunker.chunk('src/app.ts', 'typescript', parsed.hunks, {
        ...config,
        maxChunkSize: 200,
      });

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.filePath).toBe('src/app.ts');
      expect(chunks[0]!.language).toBe('typescript');
      expect(chunks[0]!.startLine).toBe(1);
      expect(chunks[0]!.endLine).toBe(3);
      expect(chunks[0]!.changedLines).toEqual([2]);
      expect(chunks[0]!.diff).toContain('@@ -1,3 +1,3 @@');
      expect(chunks[0]!.diff).toContain('+new');
    });
  });

  describe('chunk — merging adjacent hunks', () => {
    it('merges multiple small hunks into one chunk', () => {
      const patch = [
        '@@ -1,2 +1,2 @@',
        ' a',
        '+b',
        '@@ -10,2 +10,2 @@',
        ' c',
        '+d',
      ].join('\n');

      const parsed = parser.parse(patch);
      const chunks = chunker.chunk('src/app.ts', 'typescript', parsed.hunks, {
        ...config,
        maxChunkSize: 200,
      });

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.changedLines).toEqual([2, 11]);
      expect(chunks[0]!.startLine).toBe(1);
      expect(chunks[0]!.endLine).toBe(11);
      expect(chunks[0]!.diff).toContain('@@ -1,2 +1,2 @@');
      expect(chunks[0]!.diff).toContain('@@ -10,2 +10,2 @@');
    });

    it('splits into separate chunks when combined size exceeds maxChunkSize', () => {
      const patch = [
        '@@ -1,2 +1,2 @@',
        ' a',
        '+b',
        '@@ -10,2 +10,2 @@',
        ' c',
        '+d',
      ].join('\n');

      const parsed = parser.parse(patch);
      // Each hunk is 3 lines (header + 2 body). maxChunkSize=5 means
      // only one hunk fits per chunk.
      const chunks = chunker.chunk('src/app.ts', 'typescript', parsed.hunks, {
        ...config,
        maxChunkSize: 5,
      });

      expect(chunks).toHaveLength(2);
      expect(chunks[0]!.changedLines).toEqual([2]);
      expect(chunks[1]!.changedLines).toEqual([11]);
    });
  });

  describe('chunk — splitting large hunks', () => {
    it('splits a hunk that exceeds maxChunkSize', () => {
      // 20 added lines + 1 header = 21 lines. maxChunkSize=10.
      const patch = makePatch(20);
      const parsed = parser.parse(patch);
      const chunks = chunker.chunk('src/app.ts', 'typescript', parsed.hunks, {
        ...config,
        maxChunkSize: 10,
        contextLines: 1,
      });

      expect(chunks.length).toBeGreaterThan(1);

      // Each chunk should not exceed maxChunkSize lines in the diff.
      for (const chunk of chunks) {
        const lineCount = chunk.diff.split('\n').length;
        // Allow some overlap from context lines.
        expect(lineCount).toBeLessThanOrEqual(10 + 2); // +2 for context overlap
      }
    });

    it('preserves changed line numbers across splits', () => {
      const patch = makePatch(20);
      const parsed = parser.parse(patch);
      const chunks = chunker.chunk('src/app.ts', 'typescript', parsed.hunks, {
        ...config,
        maxChunkSize: 10,
        contextLines: 1,
      });

      // All 20 added lines should be covered across chunks.
      const allChanged = chunks.flatMap((c) => c.changedLines);
      const uniqueChanged = [...new Set(allChanged)].sort((a, b) => a - b);

      expect(uniqueChanged).toEqual(
        Array.from({ length: 20 }, (_, i) => i + 1),
      );
    });
  });

  describe('chunk — edge cases', () => {
    it('returns empty array for no hunks', () => {
      const chunks = chunker.chunk('src/app.ts', 'typescript', [], config);
      expect(chunks).toHaveLength(0);
    });

    it('handles pure deletion hunk (no new lines)', () => {
      const patch = [
        '@@ -1,2 +0,0 @@',
        '-line1',
        '-line2',
      ].join('\n');

      const parsed = parser.parse(patch);
      const chunks = chunker.chunk('src/app.ts', 'typescript', parsed.hunks, {
        ...config,
        maxChunkSize: 200,
      });

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.changedLines).toEqual([]);
      // Fallback: startLine = newStart (0), endLine = startLine.
      expect(chunks[0]!.startLine).toBe(0);
      expect(chunks[0]!.endLine).toBe(0);
    });

    it('deduplicates changed line numbers', () => {
      const patch = [
        '@@ -1,3 +1,3 @@',
        ' ctx',
        '+new',
        ' ctx',
      ].join('\n');

      const parsed = parser.parse(patch);
      const chunks = chunker.chunk('src/app.ts', 'typescript', parsed.hunks, {
        ...config,
        maxChunkSize: 200,
      });

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.changedLines).toEqual([2]);
    });
  });
});
