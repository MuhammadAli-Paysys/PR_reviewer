import { ReviewPromptBuilder } from './review-prompt-builder.service';
import type { AIReviewInput } from '../interfaces/ai-review-input.interface';

describe('ReviewPromptBuilder', () => {
  let builder: ReviewPromptBuilder;

  beforeEach(() => {
    builder = new ReviewPromptBuilder();
  });

  const makeInput = (overrides: Partial<AIReviewInput> = {}): AIReviewInput => ({
    repository: { owner: 'acme', name: 'widgets' },
    pullRequest: {
      number: 42,
      title: 'Fix login bug',
      description: 'Resolves the null-pointer in the auth flow.',
      baseBranch: 'main',
      headBranch: 'fix/login',
    },
    chunk: {
      filePath: 'src/auth/login.ts',
      language: 'typescript',
      startLine: 10,
      endLine: 20,
      changedLines: [12, 15],
      diff: '@@ -10,3 +10,3 @@\n+const x = 1;',
    },
    ...overrides,
  });

  describe('build', () => {
    it('includes repository owner and name', () => {
      const prompt = builder.build(makeInput());
      expect(prompt).toContain('Owner: acme');
      expect(prompt).toContain('Name: widgets');
    });

    it('includes pull request metadata', () => {
      const prompt = builder.build(makeInput());
      expect(prompt).toContain('Number: #42');
      expect(prompt).toContain('Title: Fix login bug');
      expect(prompt).toContain('Description: Resolves the null-pointer in the auth flow.');
      expect(prompt).toContain('Base branch: main');
      expect(prompt).toContain('Head branch: fix/login');
    });

    it('handles missing description', () => {
      const prompt = builder.build(
        makeInput({
          pullRequest: {
            number: 1,
            title: 'No desc',
            baseBranch: 'main',
            headBranch: 'dev',
          },
        }),
      );
      expect(prompt).toContain('Description: (none provided)');
    });

    it('includes file metadata', () => {
      const prompt = builder.build(makeInput());
      expect(prompt).toContain('Path: src/auth/login.ts');
      expect(prompt).toContain('Language: typescript');
      expect(prompt).toContain('Lines (new file): 10-20');
      expect(prompt).toContain('Changed lines (new file): 12, 15');
    });

    it('handles empty changed lines', () => {
      const prompt = builder.build(
        makeInput({
          chunk: {
            filePath: 'src/app.ts',
            language: 'typescript',
            startLine: 1,
            endLine: 5,
            changedLines: [],
            diff: '@@ -1,1 +1,1 @@',
          },
        }),
      );
      expect(prompt).toContain('Changed lines (new file): (none)');
    });

    it('includes the diff in a code fence', () => {
      const diff = '@@ -10,3 +10,3 @@\n+const x = 1;';
      const prompt = builder.build(makeInput({ chunk: { ...makeInput().chunk, diff } }));
      expect(prompt).toContain('```diff');
      expect(prompt).toContain(diff);
      expect(prompt).toContain('```');
    });

    it('includes additional context when provided', () => {
      const prompt = builder.build(
        makeInput({ additionalContext: 'This file was recently refactored.' }),
      );
      expect(prompt).toContain('## Additional Context');
      expect(prompt).toContain('This file was recently refactored.');
    });

    it('omits additional context section when not provided', () => {
      const prompt = builder.build(makeInput());
      expect(prompt).not.toContain('## Additional Context');
    });

    it('includes instructions about changed lines and JSON output', () => {
      const prompt = builder.build(makeInput());
      expect(prompt).toContain('changed lines');
      expect(prompt).toContain('JSON');
    });

    it('produces a non-empty string', () => {
      const prompt = builder.build(makeInput());
      expect(prompt.length).toBeGreaterThan(100);
    });
  });
});
