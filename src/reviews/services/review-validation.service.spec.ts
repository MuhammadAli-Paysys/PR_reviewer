import { ReviewValidationService } from './review-validation.service.js';
import type { AIFinding } from '../../ai/interfaces/ai-finding.interface.js';
import {
  DEFAULT_REVIEW_VALIDATION_CONFIG,
} from '../config/review-validation-config.interface.js';

describe('ReviewValidationService', () => {
  let service: ReviewValidationService;

  /** Build a valid AIFinding with overridable fields. */
  const makeFinding = (overrides: Partial<AIFinding> = {}): AIFinding => ({
    filePath: 'src/app.ts',
    line: 10,
    severity: 'high',
    category: 'correctness',
    title: 'Unused variable detected',
    description: 'The variable x is declared but never used in the function.',
    suggestion: 'Remove the unused variable or use it in the expression.',
    confidence: 0.9,
    ...overrides,
  });

  /** Build a changed-lines map with one file by default. */
  const makeChangedLines = (
    file: string = 'src/app.ts',
    lines: number[] = [10],
  ): Map<string, Set<number>> => {
    const map = new Map<string, Set<number>>();
    map.set(file, new Set(lines));
    return map;
  };

  beforeEach(() => {
    service = new ReviewValidationService();
  });

  // =========================================================================
  // Rule 1: changed-lines filter
  // =========================================================================
  describe('Rule 1 — changed-lines filter', () => {
    it('accepts a finding whose line is in the changed-lines set', () => {
      const result = service.validate(
        [makeFinding({ line: 42 })],
        makeChangedLines('src/app.ts', [42]),
      );
      expect(result.accepted).toHaveLength(1);
      expect(result.rejected).toHaveLength(0);
    });

    it('rejects a finding whose line is not in the changed-lines set', () => {
      const result = service.validate(
        [makeFinding({ line: 99 })],
        makeChangedLines('src/app.ts', [10, 20]),
      );
      expect(result.accepted).toHaveLength(0);
      expect(result.rejected).toHaveLength(1);
      expect(result.rejected[0].reason).toContain('not in the changed lines');
    });

    it('rejects a finding whose file is not in the changed-lines map', () => {
      const result = service.validate(
        [makeFinding({ filePath: 'src/other.ts', line: 1 })],
        makeChangedLines('src/app.ts', [1]),
      );
      expect(result.accepted).toHaveLength(0);
      expect(result.rejected[0].reason).toContain('not in the changed lines');
    });
  });

  // =========================================================================
  // Rule 2: confidence threshold
  // =========================================================================
  describe('Rule 2 — confidence threshold', () => {
    it('accepts a finding at exactly the threshold', () => {
      const result = service.validate(
        [makeFinding({ confidence: 0.8 })],
        makeChangedLines(),
      );
      expect(result.accepted).toHaveLength(1);
    });

    it('rejects a finding below the threshold', () => {
      const result = service.validate(
        [makeFinding({ confidence: 0.79 })],
        makeChangedLines(),
      );
      expect(result.accepted).toHaveLength(0);
      expect(result.rejected[0].reason).toContain('Confidence');
    });

    it('honours a custom confidence threshold', () => {
      const result = service.validate(
        [makeFinding({ confidence: 0.85 })],
        makeChangedLines(),
        { confidenceThreshold: 0.9 },
      );
      expect(result.accepted).toHaveLength(0);
    });
  });

  // =========================================================================
  // Rule 3: severity threshold
  // =========================================================================
  describe('Rule 3 — severity threshold', () => {
    it('accepts findings at or above the minimum severity', () => {
      const result = service.validate(
        [
          makeFinding({ severity: 'critical', title: 'SQL injection vulnerability' }),
          makeFinding({ severity: 'high', line: 11, title: 'Hardcoded API key detected' }),
        ],
        makeChangedLines('src/app.ts', [10, 11]),
        { minSeverity: 'high' },
      );
      expect(result.accepted).toHaveLength(2);
    });

    it('rejects findings below the minimum severity', () => {
      const result = service.validate(
        [
          makeFinding({ severity: 'medium' }),
          makeFinding({ severity: 'low', line: 11 }),
        ],
        makeChangedLines('src/app.ts', [10, 11]),
        { minSeverity: 'high' },
      );
      expect(result.accepted).toHaveLength(0);
      expect(result.rejected).toHaveLength(2);
      expect(result.rejected[0].reason).toContain('Severity');
    });
  });

  // =========================================================================
  // Rule 4: excluded categories
  // =========================================================================
  describe('Rule 4 — excluded categories', () => {
    it('rejects findings in excluded categories', () => {
      const result = service.validate(
        [makeFinding({ category: 'maintainability' })],
        makeChangedLines(),
        { excludedCategories: ['maintainability'] },
      );
      expect(result.accepted).toHaveLength(0);
      expect(result.rejected[0].reason).toContain('excluded');
    });

    it('accepts findings in non-excluded categories', () => {
      const result = service.validate(
        [makeFinding({ category: 'security' })],
        makeChangedLines(),
        { excludedCategories: ['maintainability'] },
      );
      expect(result.accepted).toHaveLength(1);
    });
  });

  // =========================================================================
  // Rule 5: meaningful content
  // =========================================================================
  describe('Rule 5 — meaningful content', () => {
    it('rejects a finding with a too-short title', () => {
      const result = service.validate(
        [makeFinding({ title: 'ab' })],
        makeChangedLines(),
      );
      expect(result.accepted).toHaveLength(0);
      expect(result.rejected[0].reason).toContain('Title too short');
    });

    it('rejects a finding with a too-short description', () => {
      const result = service.validate(
        [makeFinding({ description: 'short' })],
        makeChangedLines(),
      );
      expect(result.accepted).toHaveLength(0);
      expect(result.rejected[0].reason).toContain('Description too short');
    });

    it('rejects a finding with a too-short suggestion', () => {
      const result = service.validate(
        [makeFinding({ suggestion: 'fix' })],
        makeChangedLines(),
      );
      expect(result.accepted).toHaveLength(0);
      expect(result.rejected[0].reason).toContain('Suggestion too short');
    });

    it('rejects placeholder titles', () => {
      for (const title of ['n/a', 'none', 'todo', 'fixme', 'placeholder', '...', '---']) {
        const result = service.validate(
          [makeFinding({ title })],
          makeChangedLines(),
        );
        expect(result.accepted).toHaveLength(0);
        expect(result.rejected[0].reason).toContain('placeholder');
      }
    });

    it('rejects placeholder suggestions', () => {
      const result = service.validate(
        [makeFinding({ suggestion: 'placeholder' })],
        makeChangedLines(),
      );
      expect(result.accepted).toHaveLength(0);
      expect(result.rejected[0].reason).toContain('placeholder');
    });
  });

  // =========================================================================
  // Rule 6: deduplication
  // =========================================================================
  describe('Rule 6 — deduplication', () => {
    it('removes exact-duplicate titles on nearby lines', () => {
      const result = service.validate(
        [
          makeFinding({ line: 10, title: 'Unused variable detected' }),
          makeFinding({ line: 12, title: 'Unused variable detected' }),
        ],
        makeChangedLines('src/app.ts', [10, 12]),
      );
      expect(result.accepted).toHaveLength(1);
      expect(result.rejected).toHaveLength(1);
      expect(result.rejected[0].reason).toContain('Duplicate');
    });

    it('keeps findings on the same file but far-apart lines', () => {
      const result = service.validate(
        [
          makeFinding({ line: 10, title: 'Unused variable detected' }),
          makeFinding({ line: 100, title: 'Unused variable detected' }),
        ],
        makeChangedLines('src/app.ts', [10, 100]),
      );
      expect(result.accepted).toHaveLength(2);
    });

    it('removes findings with similar (but not identical) titles', () => {
      const result = service.validate(
        [
          makeFinding({ line: 10, title: 'Unused variable detected' }),
          makeFinding({ line: 11, title: 'Unused variable found' }),
        ],
        makeChangedLines('src/app.ts', [10, 11]),
      );
      expect(result.accepted).toHaveLength(1);
      expect(result.rejected).toHaveLength(1);
    });

    it('keeps findings with dissimilar titles on nearby lines', () => {
      const result = service.validate(
        [
          makeFinding({ line: 10, title: 'Unused variable detected' }),
          makeFinding({ line: 11, title: 'SQL injection vulnerability' }),
        ],
        makeChangedLines('src/app.ts', [10, 11]),
      );
      expect(result.accepted).toHaveLength(2);
    });

    it('respects duplicateLineThreshold', () => {
      const result = service.validate(
        [
          makeFinding({ line: 10, title: 'Unused variable detected' }),
          makeFinding({ line: 14, title: 'Unused variable detected' }),
        ],
        makeChangedLines('src/app.ts', [10, 14]),
        { duplicateLineThreshold: 3 },
      );
      // |14-10| = 4 > 3 → not a duplicate
      expect(result.accepted).toHaveLength(2);
    });

    it('respects duplicateTitleSimilarity', () => {
      const result = service.validate(
        [
          makeFinding({ line: 10, title: 'Unused variable detected' }),
          makeFinding({ line: 11, title: 'Unused variable detected' }),
        ],
        makeChangedLines('src/app.ts', [10, 11]),
        { duplicateTitleSimilarity: 1.0 }, // require exact match
      );
      // exact match → still duplicate
      expect(result.accepted).toHaveLength(1);
    });
  });

  // =========================================================================
  // Rule 7: per-file limit
  // =========================================================================
  describe('Rule 7 — per-file limit', () => {
    it('limits the number of accepted findings per file', () => {
      const lines = [10, 50, 100, 150, 200];
      const findings = lines.map((l, i) =>
        makeFinding({ line: l, title: `SQL injection vulnerability in query ${i}` }),
      );
      const result = service.validate(
        findings,
        makeChangedLines('src/app.ts', lines),
        { maxFindingsPerFile: 2 },
      );
      expect(result.accepted).toHaveLength(2);
      expect(result.rejected).toHaveLength(3);
      expect(result.rejected[0].reason).toContain('Per-file limit');
    });
  });

  // =========================================================================
  // Rule 8: per-PR limit
  // =========================================================================
  describe('Rule 8 — per-PR limit', () => {
    it('limits the total number of accepted findings', () => {
      const lines = Array.from({ length: 10 }, (_, i) => 10 + i * 50);
      const findings = lines.map((l, i) =>
        makeFinding({ line: l, title: `SQL injection vulnerability in query ${i}` }),
      );
      const result = service.validate(
        findings,
        makeChangedLines('src/app.ts', lines),
        { maxFindingsPerPR: 3 },
      );
      expect(result.accepted).toHaveLength(3);
      expect(result.rejected).toHaveLength(7);
      expect(result.rejected[0].reason).toContain('per-PR limit');
    });
  });

  // =========================================================================
  // Rule 9: sorting
  // =========================================================================
  describe('Rule 9 — sorting', () => {
    it('sorts accepted findings by severity (critical → low)', () => {
      const lines = [10, 60, 110, 160];
      const findings = [
        makeFinding({ line: 10, severity: 'low', title: 'Memory leak in stream handler' }),
        makeFinding({ line: 60, severity: 'critical', title: 'SQL injection vulnerability' }),
        makeFinding({ line: 110, severity: 'medium', title: 'Missing null check on input' }),
        makeFinding({ line: 160, severity: 'high', title: 'Hardcoded API key detected' }),
      ];
      const result = service.validate(
        findings,
        makeChangedLines('src/app.ts', lines),
      );
      const severities = result.accepted.map((f) => f.severity);
      expect(severities).toEqual(['critical', 'high', 'medium', 'low']);
    });

    it('breaks ties by file path then line number', () => {
      const changed = new Map<string, Set<number>>();
      changed.set('src/b.ts', new Set([5]));
      changed.set('src/a.ts', new Set([20, 10]));

      const findings = [
        makeFinding({ filePath: 'src/b.ts', line: 5, severity: 'high', title: 'B finding' }),
        makeFinding({ filePath: 'src/a.ts', line: 20, severity: 'high', title: 'A20 finding' }),
        makeFinding({ filePath: 'src/a.ts', line: 10, severity: 'high', title: 'A10 finding' }),
      ];
      const result = service.validate(findings, changed);
      expect(result.accepted.map((f) => `${f.filePath}:${f.line}`)).toEqual([
        'src/a.ts:10',
        'src/a.ts:20',
        'src/b.ts:5',
      ]);
    });
  });

  // =========================================================================
  // Rule 10: idempotency
  // =========================================================================
  describe('Rule 10 — idempotency', () => {
    it('rejects an identical finding that was already accepted', () => {
      const finding = makeFinding();
      const result = service.validate(
        [finding, finding],
        makeChangedLines(),
      );
      expect(result.accepted).toHaveLength(1);
      expect(result.rejected).toHaveLength(1);
      expect(result.rejected[0].reason).toContain('idempotency');
    });
  });

  // =========================================================================
  // Integration / edge cases
  // =========================================================================
  describe('Integration', () => {
    it('returns empty arrays for an empty input', () => {
      const result = service.validate([], makeChangedLines());
      expect(result.accepted).toEqual([]);
      expect(result.rejected).toEqual([]);
    });

    it('uses default config when no override is provided', () => {
      const result = service.validate(
        [makeFinding({ confidence: 0.81 })],
        makeChangedLines(),
      );
      expect(result.accepted).toHaveLength(1);
    });

    it('merges partial config overrides with defaults', () => {
      const result = service.validate(
        [makeFinding({ confidence: 0.5 })],
        makeChangedLines(),
        { confidenceThreshold: 0.4 },
      );
      expect(result.accepted).toHaveLength(1);
    });

    it('does not mutate the input findings array', () => {
      const findings = [makeFinding()];
      const snapshot = [...findings];
      service.validate(findings, makeChangedLines());
      expect(findings).toEqual(snapshot);
    });

    it('handles multiple files independently', () => {
      const changed = new Map<string, Set<number>>();
      changed.set('src/a.ts', new Set([1]));
      changed.set('src/b.ts', new Set([2]));

      const result = service.validate(
        [
          makeFinding({ filePath: 'src/a.ts', line: 1, title: 'A finding' }),
          makeFinding({ filePath: 'src/b.ts', line: 2, title: 'B finding' }),
        ],
        changed,
      );
      expect(result.accepted).toHaveLength(2);
    });
  });
});
