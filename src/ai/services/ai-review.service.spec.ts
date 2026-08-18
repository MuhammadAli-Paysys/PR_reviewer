import { AIReviewService } from './ai-review.service';
import { ReviewPromptBuilder } from './review-prompt-builder.service';
import { AIResponseValidator } from './ai-response-validator.service';
import { AI_PROVIDER } from '../interfaces/ai-provider.interface';
import { AIResponseValidationError, AIReviewError } from '../ai.errors';
import type { AIProvider } from '../interfaces/ai-provider.interface';
import type { AIReviewInput } from '../interfaces/ai-review-input.interface';
import type { AIFinding } from '../interfaces/ai-finding.interface';
import type { AIReviewResponse, TokenUsage } from '../interfaces/ai-review-response.interface';

describe('AIReviewService', () => {
  let service: AIReviewService;
  let provider: jest.Mocked<AIProvider>;
  let promptBuilder: ReviewPromptBuilder;
  let validator: AIResponseValidator;

  const makeInput = (): AIReviewInput => ({
    repository: { owner: 'acme', name: 'repo' },
    pullRequest: {
      number: 1,
      title: 'Test PR',
      description: 'A test',
      baseBranch: 'main',
      headBranch: 'feature',
    },
    chunk: {
      filePath: 'src/app.ts',
      language: 'typescript',
      startLine: 1,
      endLine: 10,
      changedLines: [3, 7],
      diff: '@@ -1,3 +1,3 @@\n+changed',
    },
  });

  const validFinding = (overrides: Partial<AIFinding> = {}): AIFinding => ({
    filePath: 'src/app.ts',
    line: 3,
    severity: 'high',
    category: 'correctness',
    title: 'Bug',
    description: 'A bug',
    suggestion: 'Fix it',
    confidence: 0.9,
    ...overrides,
  });

  beforeEach(() => {
    promptBuilder = new ReviewPromptBuilder();
    validator = new AIResponseValidator();

    provider = {
      review: jest.fn(),
    } as unknown as jest.Mocked<AIProvider>;

    service = new AIReviewService(provider, promptBuilder, validator);
  });

  // -----------------------------------------------------------------------
  // Happy path
  // -----------------------------------------------------------------------

  describe('review — success', () => {
    it('returns validated findings and usage', async () => {
      const findings = [validFinding()];
      const usage: TokenUsage = { promptTokens: 100, completionTokens: 50, totalTokens: 150 };
      provider.review.mockResolvedValueOnce({
        response: { findings } as AIReviewResponse,
        usage,
        model: 'gpt-4o',
      });

      const result = await service.review(makeInput());

      expect(result.findings).toEqual(findings);
      expect(result.usage).toEqual(usage);
      expect(result.model).toBe('gpt-4o');
    });

    it('returns empty findings when LLM finds nothing', async () => {
      provider.review.mockResolvedValueOnce({
        response: { findings: [] },
        usage: { promptTokens: 50, completionTokens: 10, totalTokens: 60 },
        model: 'gpt-4o',
      });

      const result = await service.review(makeInput());

      expect(result.findings).toEqual([]);
    });

    it('passes system prompt and built user prompt to provider', async () => {
      provider.review.mockResolvedValueOnce({
        response: { findings: [] },
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        model: 'gpt-4o',
      });

      await service.review(makeInput());

      expect(provider.review).toHaveBeenCalledTimes(1);
      const [systemPrompt, userPrompt] = provider.review.mock.calls[0]!;
      expect(systemPrompt).toContain('expert code reviewer');
      expect(systemPrompt).toContain('False positives are more harmful');
      expect(userPrompt).toContain('src/app.ts');
      expect(userPrompt).toContain('typescript');
      expect(userPrompt).toContain('3, 7');
    });

    it('rejects findings with lines not in changedLines', async () => {
      provider.review.mockResolvedValueOnce({
        response: {
          findings: [validFinding({ line: 999 })],
        } as AIReviewResponse,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        model: 'gpt-4o',
      });

      await expect(service.review(makeInput())).rejects.toThrow(
        AIResponseValidationError,
      );
    });

    it('accepts findings on any changed line', async () => {
      provider.review.mockResolvedValueOnce({
        response: {
          findings: [
            validFinding({ line: 3, title: 'A' }),
            validFinding({ line: 7, title: 'B' }),
          ],
        } as AIReviewResponse,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        model: 'gpt-4o',
      });

      const result = await service.review(makeInput());
      expect(result.findings).toHaveLength(2);
    });
  });

  // -----------------------------------------------------------------------
  // Error propagation
  // -----------------------------------------------------------------------

  describe('review — error propagation', () => {
    it('wraps non-AIReviewError provider failures in AIReviewError', async () => {
      provider.review.mockRejectedValueOnce(new Error('network down'));

      await expect(service.review(makeInput())).rejects.toThrow(AIReviewError);
    });

    it('re-throws AIReviewError from provider as-is', async () => {
      const original = new AIReviewError('provider failed');
      provider.review.mockRejectedValueOnce(original);

      await expect(service.review(makeInput())).rejects.toBe(original);
    });

    it('re-throws AIResponseValidationError as-is', async () => {
      provider.review.mockResolvedValueOnce({
        response: { findings: [validFinding({ line: 999 })] } as AIReviewResponse,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        model: 'gpt-4o',
      });

      await expect(service.review(makeInput())).rejects.toThrow(
        AIResponseValidationError,
      );
    });

    it('rejects malformed JSON response from provider', async () => {
      provider.review.mockResolvedValueOnce({
        response: 'not json' as unknown as AIReviewResponse,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        model: 'gpt-4o',
      });

      await expect(service.review(makeInput())).rejects.toThrow(
        AIResponseValidationError,
      );
    });

    it('rejects response with missing findings array', async () => {
      provider.review.mockResolvedValueOnce({
        response: { foo: 'bar' } as unknown as AIReviewResponse,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        model: 'gpt-4o',
      });

      await expect(service.review(makeInput())).rejects.toThrow(
        AIResponseValidationError,
      );
    });
  });

  // -----------------------------------------------------------------------
  // Token usage tracking
  // -----------------------------------------------------------------------

  describe('token usage tracking', () => {
    it('passes through token usage from provider', async () => {
      const usage: TokenUsage = {
        promptTokens: 1234,
        completionTokens: 567,
        totalTokens: 1801,
      };
      provider.review.mockResolvedValueOnce({
        response: { findings: [] },
        usage,
        model: 'claude-3-5-sonnet',
      });

      const result = await service.review(makeInput());

      expect(result.usage).toEqual(usage);
      expect(result.model).toBe('claude-3-5-sonnet');
    });
  });
});
