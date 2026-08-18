import { AIResponseValidator } from './ai-response-validator.service';
import { AIResponseValidationError } from '../ai.errors';
import type { AIFinding } from '../interfaces/ai-finding.interface';

describe('AIResponseValidator', () => {
  let validator: AIResponseValidator;

  beforeEach(() => {
    validator = new AIResponseValidator();
  });

  const changedLines = [10, 12, 15, 20];
  const filePath = 'src/app.ts';

  const validFinding = (overrides: Partial<AIFinding> = {}): AIFinding => ({
    filePath,
    line: 12,
    severity: 'high',
    category: 'correctness',
    title: 'Null pointer dereference',
    description: 'The variable may be null when accessed.',
    suggestion: 'Add a null check before accessing the property.',
    confidence: 0.9,
    ...overrides,
  });

  const validResponse = (findings: AIFinding[]) => ({ findings });

  // -----------------------------------------------------------------------
  // Happy path
  // -----------------------------------------------------------------------

  describe('valid responses', () => {
    it('accepts a response with no findings', () => {
      const result = validator.validate(validResponse([]), changedLines, filePath);
      expect(result).toEqual([]);
    });

    it('accepts a single valid finding', () => {
      const result = validator.validate(
        validResponse([validFinding()]),
        changedLines,
        filePath,
      );
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(validFinding());
    });

    it('accepts multiple valid findings', () => {
      const findings = [
        validFinding({ line: 10, title: 'Issue A' }),
        validFinding({ line: 15, severity: 'critical', category: 'security' }),
        validFinding({ line: 20, severity: 'low', category: 'maintainability', confidence: 0.7 }),
      ];
      const result = validator.validate(validResponse(findings), changedLines, filePath);
      expect(result).toHaveLength(3);
    });

    it('accepts all valid severities', () => {
      for (const severity of ['critical', 'high', 'medium', 'low'] as const) {
        const result = validator.validate(
          validResponse([validFinding({ severity })]),
          changedLines,
          filePath,
        );
        expect(result).toHaveLength(1);
      }
    });

    it('accepts all valid categories', () => {
      for (const category of [
        'correctness',
        'security',
        'performance',
        'reliability',
        'maintainability',
      ] as const) {
        const result = validator.validate(
          validResponse([validFinding({ category })]),
          changedLines,
          filePath,
        );
        expect(result).toHaveLength(1);
      }
    });

    it('accepts confidence at boundaries 0 and 1', () => {
      const r1 = validator.validate(
        validResponse([validFinding({ confidence: 0 })]),
        changedLines,
        filePath,
      );
      expect(r1).toHaveLength(1);

      const r2 = validator.validate(
        validResponse([validFinding({ confidence: 1 })]),
        changedLines,
        filePath,
      );
      expect(r2).toHaveLength(1);
    });

    it('accepts a JSON string instead of an object', () => {
      const json = JSON.stringify(validResponse([validFinding()]));
      const result = validator.validate(json, changedLines, filePath);
      expect(result).toHaveLength(1);
    });

    it('strips markdown code fences from JSON string', () => {
      const json = '```json\n' + JSON.stringify(validResponse([validFinding()])) + '\n```';
      const result = validator.validate(json, changedLines, filePath);
      expect(result).toHaveLength(1);
    });

    it('strips plain code fences from JSON string', () => {
      const json = '```\n' + JSON.stringify(validResponse([validFinding()])) + '\n```';
      const result = validator.validate(json, changedLines, filePath);
      expect(result).toHaveLength(1);
    });

    it('trims whitespace from title, description, and suggestion', () => {
      const result = validator.validate(
        validResponse([
          validFinding({
            title: '  Spaced title  ',
            description: '  Spaced desc  ',
            suggestion: '  Spaced suggestion  ',
          }),
        ]),
        changedLines,
        filePath,
      );
      expect(result[0]!.title).toBe('Spaced title');
      expect(result[0]!.description).toBe('Spaced desc');
      expect(result[0]!.suggestion).toBe('Spaced suggestion');
    });
  });

  // -----------------------------------------------------------------------
  // Rejection: structural issues
  // -----------------------------------------------------------------------

  describe('structural rejections', () => {
    it('rejects null', () => {
      expect(() => validator.validate(null, changedLines, filePath)).toThrow(
        AIResponseValidationError,
      );
    });

    it('rejects undefined', () => {
      expect(() => validator.validate(undefined, changedLines, filePath)).toThrow(
        AIResponseValidationError,
      );
    });

    it('rejects an empty string', () => {
      expect(() => validator.validate('', changedLines, filePath)).toThrow(
        AIResponseValidationError,
      );
    });

    it('rejects a non-JSON string', () => {
      expect(() => validator.validate('not json at all', changedLines, filePath)).toThrow(
        AIResponseValidationError,
      );
    });

    it('rejects a number', () => {
      expect(() => validator.validate(42, changedLines, filePath)).toThrow(
        AIResponseValidationError,
      );
    });

    it('rejects an array as root', () => {
      expect(() => validator.validate([], changedLines, filePath)).toThrow(
        AIResponseValidationError,
      );
    });

    it('rejects an object without findings', () => {
      expect(() => validator.validate({ foo: 'bar' }, changedLines, filePath)).toThrow(
        AIResponseValidationError,
      );
    });

    it('rejects findings that is not an array', () => {
      expect(() =>
        validator.validate({ findings: 'not array' }, changedLines, filePath),
      ).toThrow(AIResponseValidationError);
    });
  });

  // -----------------------------------------------------------------------
  // Rejection: field-level issues
  // -----------------------------------------------------------------------

  describe('field-level rejections', () => {
    it('rejects finding that is not an object', () => {
      expect(() =>
        validator.validate({ findings: ['not object'] }, changedLines, filePath),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects empty filePath', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ filePath: '' })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects filePath mismatch', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ filePath: 'other.ts' })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects line not in changed lines', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ line: 999 })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects line that is a context line (not changed)', () => {
      expect(() =>
        validator.validate(validResponse([validFinding({ line: 11 })]), changedLines, filePath),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects non-integer line', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ line: 12.5 as unknown as number })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects line < 1', () => {
      expect(() =>
        validator.validate(validResponse([validFinding({ line: 0 })]), changedLines, filePath),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects invalid severity', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ severity: 'blocker' as unknown as AIFinding['severity'] })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects invalid category', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ category: 'style' as unknown as AIFinding['category'] })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects empty title', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ title: '' })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects whitespace-only title', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ title: '   ' })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects empty description', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ description: '' })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects empty suggestion', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ suggestion: '' })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects confidence < 0', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ confidence: -0.1 })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects confidence > 1', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ confidence: 1.5 })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects NaN confidence', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ confidence: NaN })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });

    it('rejects non-number confidence', () => {
      expect(() =>
        validator.validate(
          validResponse([validFinding({ confidence: 'high' as unknown as number })]),
          changedLines,
          filePath,
        ),
      ).toThrow(AIResponseValidationError);
    });
  });

  // -----------------------------------------------------------------------
  // Error details
  // -----------------------------------------------------------------------

  describe('error details', () => {
    it('includes violations array in error', () => {
      try {
        validator.validate(
          validResponse([
            validFinding({ line: 999, title: '' }),
          ]),
          changedLines,
          filePath,
        );
        fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(AIResponseValidationError);
        const e = err as AIResponseValidationError;
        expect(e.violations.length).toBeGreaterThanOrEqual(1);
      }
    });

    it('preserves raw response in error', () => {
      const raw = validResponse([validFinding({ line: 999 })]);
      try {
        validator.validate(raw, changedLines, filePath);
        fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(AIResponseValidationError);
        const e = err as AIResponseValidationError;
        expect(e.rawResponse).toBe(raw);
      }
    });

    it('collects multiple violations across findings', () => {
      try {
        validator.validate(
          validResponse([
            validFinding({ line: 999 }),
            validFinding({ severity: 'bad' as unknown as AIFinding['severity'] }),
          ]),
          changedLines,
          filePath,
        );
        fail('Should have thrown');
      } catch (err) {
        const e = err as AIResponseValidationError;
        // line violation from finding[0] + severity violation from finding[1]
        expect(e.violations.length).toBeGreaterThanOrEqual(2);
      }
    });
  });
});
