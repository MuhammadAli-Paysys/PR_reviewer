import { DiffFilterService } from './diff-filter.service';
import { DEFAULT_DIFF_CONFIG } from '../config/diff-config.interface';
import type { PullRequestFileDiff } from '../../github/interfaces/pull-request-file-diff.interface';

describe('DiffFilterService', () => {
  let service: DiffFilterService;

  beforeEach(() => {
    service = new DiffFilterService();
  });

  const makeFile = (
    filename: string,
    patch: string | null = '@@ -1,1 +1,1 @@\n+hello',
    status: PullRequestFileDiff['status'] = 'modified',
  ): PullRequestFileDiff => ({
    filename,
    status,
    additions: 1,
    deletions: 0,
    changes: 1,
    patch,
  });

  describe('isIgnored', () => {
    it.each([
      ['package-lock.json', true],
      ['yarn.lock', true],
      ['pnpm-lock.yaml', true],
      ['dist/main.js', true],
      ['build/index.js', true],
      ['coverage/lcov.info', true],
      ['generated/prisma/client.ts', true],
      ['src/app.generated.ts', true],
      ['vendor/jquery.min.js', true],
      ['assets/logo.png', true],
      ['fonts/inter.woff2', true],
      ['binaries/app.exe', true],
    ])('isIgnored("%s") === %s', (filePath, expected) => {
      expect(
        service.isIgnored(filePath, DEFAULT_DIFF_CONFIG.ignoredPatterns),
      ).toBe(expected);
    });

    it.each([
      ['src/app.ts', false],
      ['src/reviews/reviews.service.ts', false],
      ['lib/utils.js', false],
      ['index.ts', false],
      ['README.md', false],
      ['Dockerfile', false],
    ])('isIgnored("%s") === %s (not ignored)', (filePath, expected) => {
      expect(
        service.isIgnored(filePath, DEFAULT_DIFF_CONFIG.ignoredPatterns),
      ).toBe(expected);
    });

    it('supports custom patterns', () => {
      expect(service.isIgnored('src/test.ts', ['src/test.ts'])).toBe(true);
      expect(service.isIgnored('src/app.ts', ['src/test.ts'])).toBe(false);
    });

    it('handles ** wildcard across multiple segments', () => {
      expect(service.isIgnored('a/b/c/d/file.js', ['a/**/*.js'])).toBe(true);
      expect(service.isIgnored('a/file.js', ['a/**/*.js'])).toBe(true);
    });

    it('handles * wildcard within a segment', () => {
      expect(service.isIgnored('app.min.js', ['*.min.js'])).toBe(true);
      expect(service.isIgnored('app.min.css', ['*.min.js'])).toBe(false);
    });
  });

  describe('hasReviewablePatch', () => {
    it('returns true for modified file with a patch', () => {
      expect(service.hasReviewablePatch(makeFile('src/app.ts'))).toBe(true);
    });

    it('returns true for added file with a patch', () => {
      expect(service.hasReviewablePatch(makeFile('src/new.ts', '@@ -0,0 +1,1 @@\n+new', 'added'))).toBe(true);
    });

    it('returns false for removed files', () => {
      expect(service.hasReviewablePatch(makeFile('src/old.ts', '@@ -1,1 +0,0 @@\n-old', 'removed'))).toBe(false);
    });

    it('returns false for null patch', () => {
      expect(service.hasReviewablePatch(makeFile('src/big.ts', null))).toBe(false);
    });

    it('returns false for empty patch', () => {
      expect(service.hasReviewablePatch(makeFile('src/empty.ts', ''))).toBe(false);
    });

    it('returns false for whitespace-only patch', () => {
      expect(service.hasReviewablePatch(makeFile('src/ws.ts', '   \n  '))).toBe(false);
    });
  });

  describe('filter', () => {
    it('keeps reviewable files and drops ignored ones', () => {
      const files = [
        makeFile('src/app.ts'),
        makeFile('package-lock.json'),
        makeFile('dist/main.js'),
        makeFile('src/reviews/reviews.service.ts'),
        makeFile('assets/logo.png'),
      ];

      const result = service.filter(files, DEFAULT_DIFF_CONFIG);

      expect(result).toHaveLength(2);
      expect(result[0].filename).toBe('src/app.ts');
      expect(result[1].filename).toBe('src/reviews/reviews.service.ts');
    });

    it('drops files with null patches', () => {
      const files = [
        makeFile('src/app.ts'),
        makeFile('src/big.ts', null),
      ];

      const result = service.filter(files, DEFAULT_DIFF_CONFIG);

      expect(result).toHaveLength(1);
      expect(result[0].filename).toBe('src/app.ts');
    });

    it('drops removed files', () => {
      const files = [
        makeFile('src/app.ts'),
        makeFile('src/deleted.ts', '@@ -1,1 +0,0 @@\n-gone', 'removed'),
      ];

      const result = service.filter(files, DEFAULT_DIFF_CONFIG);

      expect(result).toHaveLength(1);
      expect(result[0].filename).toBe('src/app.ts');
    });

    it('returns empty array when all files are ignored', () => {
      const files = [
        makeFile('package-lock.json'),
        makeFile('dist/main.js'),
      ];

      const result = service.filter(files, DEFAULT_DIFF_CONFIG);

      expect(result).toHaveLength(0);
    });

    it('handles renamed files with patches', () => {
      const files = [
        makeFile('src/renamed.ts', '@@ -1,1 +1,1 @@\n+renamed', 'renamed'),
      ];

      const result = service.filter(files, DEFAULT_DIFF_CONFIG);

      expect(result).toHaveLength(1);
    });

    it('respects custom ignored patterns', () => {
      const customConfig = {
        ...DEFAULT_DIFF_CONFIG,
        ignoredPatterns: ['**/*.test.ts'],
      };

      const files = [
        makeFile('src/app.ts'),
        makeFile('src/app.test.ts'),
      ];

      const result = service.filter(files, customConfig);

      expect(result).toHaveLength(1);
      expect(result[0].filename).toBe('src/app.ts');
    });
  });
});
