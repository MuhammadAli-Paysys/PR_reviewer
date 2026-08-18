import { DiffParserService } from './diff-parser.service';

describe('DiffParserService', () => {
  let service: DiffParserService;

  beforeEach(() => {
    service = new DiffParserService();
  });

  describe('parse', () => {
    it('parses a single hunk with context, added, and removed lines', () => {
      const patch = [
        '@@ -20,6 +20,10 @@ import { Foo } from "./foo";',
        ' import { Bar } from "./bar";',
        ' import { Baz } from "./baz";',
        '-import { Old } from "./old";',
        '+import { New } from "./new";',
        '+import { New2 } from "./new2";',
        '+import { New3 } from "./new3";',
        ' import { Qux } from "./qux";',
      ].join('\n');

      const result = service.parse(patch);

      expect(result.hunks).toHaveLength(1);
      const hunk = result.hunks[0]!;

      expect(hunk.oldStart).toBe(20);
      expect(hunk.oldCount).toBe(6);
      expect(hunk.newStart).toBe(20);
      expect(hunk.newCount).toBe(10);
      expect(hunk.sectionHeading).toBe('import { Foo } from "./foo";');
      expect(hunk.lines).toHaveLength(7);
    });

    it('assigns correct new-file line numbers', () => {
      const patch = [
        '@@ -10,3 +10,5 @@',
        ' line10',
        '-line11',
        '+line11new',
        '+line12new',
        ' line13',
      ].join('\n');

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;
      const lines = hunk.lines;

      // Context line at old 10 / new 10
      expect(lines[0]).toMatchObject({ type: 'context', oldLineNumber: 10, newLineNumber: 10 });
      // Removed line at old 11
      expect(lines[1]).toMatchObject({ type: 'removed', oldLineNumber: 11, newLineNumber: null });
      // Added line at new 11
      expect(lines[2]).toMatchObject({ type: 'added', oldLineNumber: null, newLineNumber: 11 });
      // Added line at new 12
      expect(lines[3]).toMatchObject({ type: 'added', oldLineNumber: null, newLineNumber: 12 });
      // Context line at old 12 / new 13
      expect(lines[4]).toMatchObject({ type: 'context', oldLineNumber: 12, newLineNumber: 13 });
    });

    it('parses multiple hunks', () => {
      const patch = [
        '@@ -1,3 +1,3 @@',
        ' a',
        '-b',
        '+B',
        ' c',
        '@@ -10,3 +10,3 @@',
        ' x',
        '-y',
        '+Y',
        ' z',
      ].join('\n');

      const result = service.parse(patch);

      expect(result.hunks).toHaveLength(2);
      expect(result.hunks[0]!.oldStart).toBe(1);
      expect(result.hunks[1]!.oldStart).toBe(10);
    });

    it('handles hunk header without counts (defaults to 1)', () => {
      const patch = '@@ -5 +5 @@\n+hello';

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;

      expect(hunk.oldCount).toBe(1);
      expect(hunk.newCount).toBe(1);
    });

    it('handles hunk header without section heading', () => {
      const patch = '@@ -1,1 +1,1 @@\n+hello';

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;

      expect(hunk.sectionHeading).toBe(null);
    });

    it('handles "\\ No newline at end of file" marker', () => {
      const patch = [
        '@@ -1,1 +1,1 @@',
        '-old',
        '\\ No newline at end of file',
        '+new',
      ].join('\n');

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;

      // The \ marker should be skipped, leaving 2 content lines.
      expect(hunk.lines).toHaveLength(2);
      expect(hunk.lines[0]!.type).toBe('removed');
      expect(hunk.lines[1]!.type).toBe('added');
    });

    it('handles pure addition (new file)', () => {
      const patch = [
        '@@ -0,0 +1,3 @@',
        '+import { Foo } from "./foo";',
        '+import { Bar } from "./bar";',
        '+export class App {}',
      ].join('\n');

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;

      expect(hunk.lines).toHaveLength(3);
      expect(hunk.lines.every((l) => l.type === 'added')).toBe(true);
      expect(hunk.lines[0]!.newLineNumber).toBe(1);
      expect(hunk.lines[1]!.newLineNumber).toBe(2);
      expect(hunk.lines[2]!.newLineNumber).toBe(3);
    });

    it('handles pure deletion', () => {
      const patch = [
        '@@ -1,3 +0,0 @@',
        '-line1',
        '-line2',
        '-line3',
      ].join('\n');

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;

      expect(hunk.lines).toHaveLength(3);
      expect(hunk.lines.every((l) => l.type === 'removed')).toBe(true);
      expect(hunk.lines.every((l) => l.newLineNumber === null)).toBe(true);
    });

    it('skips file meta lines (--- / +++)', () => {
      const patch = [
        '--- a/src/app.ts',
        '+++ b/src/app.ts',
        '@@ -1,1 +1,1 @@',
        '-old',
        '+new',
      ].join('\n');

      const result = service.parse(patch);

      expect(result.hunks).toHaveLength(1);
    });

    it('returns empty hunks for empty patch', () => {
      const result = service.parse('');

      expect(result.hunks).toHaveLength(0);
    });

    it('returns empty hunks for patch with no hunk headers', () => {
      const result = service.parse('some random text\nno hunks here');

      expect(result.hunks).toHaveLength(0);
    });
  });

  describe('getChangedLineNumbers', () => {
    it('returns sorted new-file line numbers for added lines', () => {
      const patch = [
        '@@ -10,3 +10,5 @@',
        ' line10',
        '-line11',
        '+line11new',
        '+line12new',
        ' line13',
      ].join('\n');

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;

      expect(service.getChangedLineNumbers(hunk)).toEqual([11, 12]);
    });

    it('returns empty array for pure deletion hunk', () => {
      const patch = '@@ -1,2 +0,0 @@\n-a\n-b';

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;

      expect(service.getChangedLineNumbers(hunk)).toEqual([]);
    });
  });

  describe('getNewLineRange', () => {
    it('returns the min and max new-file line numbers', () => {
      const patch = [
        '@@ -10,3 +10,5 @@',
        ' line10',
        '+line11new',
        '+line12new',
        ' line13',
      ].join('\n');

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;

      expect(service.getNewLineRange(hunk)).toEqual({ start: 10, end: 13 });
    });

    it('returns null for pure deletion hunk', () => {
      const patch = '@@ -1,2 +0,0 @@\n-a\n-b';

      const result = service.parse(patch);
      const hunk = result.hunks[0]!;

      expect(service.getNewLineRange(hunk)).toBe(null);
    });
  });
});
