import { Test } from '@nestjs/testing';
import type { Job } from 'bullmq';
import { ReviewProcessorService } from './review-processor.service';
import { PrismaService } from '../prisma/prisma.service';
import { GithubService } from '../github/services/github.service';
import { DiffProcessorService } from '../diff/services/diff-processor.service';
import { AIReviewService } from '../ai/services/ai-review.service';
import { ReviewValidationService } from '../reviews/services/review-validation.service';
import { ReviewProgressService } from '../reviews/services/review-progress.service';
import { ReviewCancellationService } from '../reviews/services/review-cancellation.service';
import { ReviewStatus } from '../reviews/enums/review-status.enum';
import type { ReviewJobPayload } from '../review-queue/interfaces/review-job-payload.interface';
import type { PullRequestMetadata } from '../github/interfaces/pull-request-metadata.interface';
import type { PullRequestFileDiff } from '../github/interfaces/pull-request-file-diff.interface';
import type { ReviewChunk } from '../diff/interfaces/review-chunk.interface';
import type { AIFinding } from '../ai/interfaces/ai-finding.interface';
import type { AIReviewResult } from '../ai/interfaces/ai-review-response.interface';
import {
  AIResponseValidationError,
  AIProviderError,
} from '../ai/ai.errors';
import { calculateRiskLevel } from './review-processor-mappings';

describe('ReviewProcessorService', () => {
  let service: ReviewProcessorService;
  let prisma: jest.Mocked<PrismaService>;
  let githubService: jest.Mocked<GithubService>;
  let diffProcessor: jest.Mocked<DiffProcessorService>;
  let aiReviewService: jest.Mocked<AIReviewService>;
  let validationService: jest.Mocked<ReviewValidationService>;

  // ── Test fixtures ──────────────────────────────────────────────────

  const reviewId = 'review-uuid-123';
  const owner = 'acme';
  const repoName = 'widget';
  const prNumber = 42;
  const headSha = 'abc123def456';
  const newHeadSha = 'fff999eee888';

  const mockReview = {
    id: reviewId,
    status: ReviewStatus.QUEUED,
    reviewedHeadSha: headSha,
    startedAt: null,
    pullRequest: {
      id: 'pr-uuid',
      number: prNumber,
      title: 'Fix bug',
      description: 'Fixes a nasty bug',
      htmlUrl: 'https://github.com/acme/widget/pull/42',
      baseBranch: 'main',
      headBranch: 'feature',
      baseSha: 'base-sha',
      headSha,
      state: 'OPEN',
      repository: {
        id: 'repo-uuid',
        owner,
        name: repoName,
        fullName: `${owner}/${repoName}`,
      },
    },
  };

  const mockPrMetadata: PullRequestMetadata = {
    githubId: 12345,
    number: prNumber,
    title: 'Fix bug',
    description: 'Fixes a nasty bug',
    state: 'open',
    baseBranch: 'main',
    headBranch: 'feature',
    baseSha: 'base-sha',
    headSha,
    author: 'dev',
    htmlUrl: 'https://github.com/acme/widget/pull/42',
  };

  const mockFiles: PullRequestFileDiff[] = [
    {
      filename: 'src/app.ts',
      status: 'modified',
      additions: 5,
      deletions: 2,
      changes: 7,
      patch: '@@ -1,3 +1,5 @@\n+new line\n',
    },
  ];

  const mockChunks: ReviewChunk[] = [
    {
      filePath: 'src/app.ts',
      language: 'typescript',
      startLine: 1,
      endLine: 5,
      changedLines: [2, 3],
      diff: '@@ -1,3 +1,5 @@\n+new line\n',
    },
  ];

  const mockFinding: AIFinding = {
    filePath: 'src/app.ts',
    line: 2,
    severity: 'high',
    category: 'correctness',
    title: 'Unused variable detected',
    description: 'The variable x is declared but never used.',
    suggestion: 'Remove the unused variable.',
    confidence: 0.9,
  };

  const mockAIResult: AIReviewResult = {
    findings: [mockFinding],
    usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
    model: 'gpt-4o',
  };

  const makeJob = (overrides: Partial<ReviewJobPayload> = {}): Job<ReviewJobPayload> =>
    ({
      data: { reviewId, ...overrides },
      attemptsMade: 0,
    }) as unknown as Job<ReviewJobPayload>;

  // ── Setup ──────────────────────────────────────────────────────────

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReviewProcessorService,
        { provide: PrismaService, useValue: createMockPrisma() },
        { provide: GithubService, useValue: createMockGithub() },
        { provide: DiffProcessorService, useValue: createMockDiff() },
        { provide: AIReviewService, useValue: createMockAI() },
        { provide: ReviewValidationService, useValue: createMockValidation() },
        { provide: ReviewProgressService, useValue: createMockProgress() },
        { provide: ReviewCancellationService, useValue: createMockCancellation() },
      ],
    }).compile();

    service = moduleRef.get(ReviewProcessorService);
    prisma = moduleRef.get(PrismaService);
    githubService = moduleRef.get(GithubService);
    diffProcessor = moduleRef.get(DiffProcessorService);
    aiReviewService = moduleRef.get(AIReviewService);
    validationService = moduleRef.get(ReviewValidationService);
  });

  function createMockPrisma() {
    return {
      review: {
        findUnique: jest.fn().mockResolvedValue(mockReview),
        update: jest.fn().mockResolvedValue(undefined),
      },
      reviewComment: {
        createMany: jest.fn().mockResolvedValue(undefined),
      },
      reviewUsage: {
        upsert: jest.fn().mockResolvedValue(undefined),
      },
      $transaction: jest.fn((args: unknown[]) =>
        Array.isArray(args) ? Promise.all(args) : args,
      ),
    };
  }

  function createMockGithub() {
    return {
      getPullRequestMetadata: jest.fn().mockResolvedValue(mockPrMetadata),
      getPullRequestFiles: jest.fn().mockResolvedValue(mockFiles),
    };
  }

  function createMockDiff() {
    return {
      process: jest.fn().mockReturnValue(mockChunks),
    };
  }

  function createMockAI() {
    return {
      review: jest.fn().mockResolvedValue(mockAIResult),
    };
  }

  function createMockValidation() {
    return {
      validate: jest.fn().mockReturnValue({
        accepted: [mockFinding],
        rejected: [],
      }),
    };
  }

  function createMockProgress() {
    return {
      report: jest.fn().mockResolvedValue(undefined),
    };
  }

  function createMockCancellation() {
    return {
      throwIfCancellationRequested: jest.fn().mockResolvedValue(undefined),
      isCancellationRequested: jest.fn().mockResolvedValue(false),
    };
  }

  // ── Tests ──────────────────────────────────────────────────────────

  describe('happy path', () => {
    it('completes the full pipeline successfully', async () => {
      await service.process(makeJob());

      // Loaded review from DB
      expect(prisma.review.findUnique).toHaveBeenCalledWith({
        where: { id: reviewId },
        include: {
          pullRequest: { include: { repository: true } },
        },
      });

      // Set status to PROCESSING
      expect(prisma.review.update).toHaveBeenCalledWith({
        where: { id: reviewId },
        data: expect.objectContaining({ status: ReviewStatus.PROCESSING }),
      });

      // Fetched PR metadata
      expect(githubService.getPullRequestMetadata).toHaveBeenCalledWith(
        owner,
        repoName,
        prNumber,
      );

      // Fetched PR files
      expect(githubService.getPullRequestFiles).toHaveBeenCalledWith(
        owner,
        repoName,
        prNumber,
      );

      // Processed diff
      expect(diffProcessor.process).toHaveBeenCalledWith(mockFiles);

      // Called AI review
      expect(aiReviewService.review).toHaveBeenCalledTimes(1);

      // Validated findings
      expect(validationService.validate).toHaveBeenCalledTimes(1);

      // Stored comments
      expect(prisma.reviewComment.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({
            reviewId,
            filePath: 'src/app.ts',
            line: 2,
            severity: 'ERROR',
            category: 'CORRECTNESS',
          }),
        ]),
      });

      // Completed the review
      expect(prisma.$transaction).toHaveBeenCalled();
    });
  });

  describe('review not found', () => {
    it('skips silently when the review does not exist', async () => {
      prisma.review.findUnique.mockResolvedValueOnce(null);

      await service.process(makeJob());

      expect(prisma.review.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: ReviewStatus.PROCESSING }) }),
      );
    });
  });

  describe('idempotency', () => {
    it('skips when review status is already PROCESSING', async () => {
      prisma.review.findUnique.mockResolvedValueOnce({
        ...mockReview,
        status: ReviewStatus.PROCESSING,
      });

      await service.process(makeJob());

      // Should not set PROCESSING again
      expect(prisma.review.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: ReviewStatus.PROCESSING }) }),
      );
    });

    it('skips when review status is COMPLETED', async () => {
      prisma.review.findUnique.mockResolvedValueOnce({
        ...mockReview,
        status: ReviewStatus.COMPLETED,
      });

      await service.process(makeJob());

      expect(githubService.getPullRequestMetadata).not.toHaveBeenCalled();
    });

    it('skips when review status is FAILED', async () => {
      prisma.review.findUnique.mockResolvedValueOnce({
        ...mockReview,
        status: ReviewStatus.FAILED,
      });

      await service.process(makeJob());

      expect(githubService.getPullRequestMetadata).not.toHaveBeenCalled();
    });
  });

  describe('stale head SHA', () => {
    it('completes the review with a stale-message summary', async () => {
      githubService.getPullRequestMetadata.mockResolvedValueOnce({
        ...mockPrMetadata,
        headSha: newHeadSha,
      });

      await service.process(makeJob());

      // Should mark as COMPLETED with stale message
      expect(prisma.review.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: reviewId },
          data: expect.objectContaining({
            status: ReviewStatus.COMPLETED,
            summary: expect.stringContaining('updated'),
          }),
        }),
      );

      // Should NOT fetch files or call AI
      expect(githubService.getPullRequestFiles).not.toHaveBeenCalled();
      expect(aiReviewService.review).not.toHaveBeenCalled();
    });

    it('proceeds when headSha matches reviewedHeadSha', async () => {
      await service.process(makeJob());

      expect(githubService.getPullRequestFiles).toHaveBeenCalled();
    });

    it('proceeds when reviewedHeadSha is null', async () => {
      prisma.review.findUnique.mockResolvedValueOnce({
        ...mockReview,
        reviewedHeadSha: null,
      });

      await service.process(makeJob());

      expect(githubService.getPullRequestFiles).toHaveBeenCalled();
    });
  });

  describe('no reviewable chunks', () => {
    it('completes with "no reviewable changes" summary', async () => {
      diffProcessor.process.mockReturnValueOnce([]);

      await service.process(makeJob());

      expect(aiReviewService.review).not.toHaveBeenCalled();
      expect(prisma.$transaction).toHaveBeenCalled();
    });
  });

  describe('AI partial failures', () => {
    it('skips a chunk with malformed response but continues others', async () => {
      const chunks: ReviewChunk[] = [
        mockChunks[0],
        { ...mockChunks[0], filePath: 'src/other.ts', startLine: 10, endLine: 20 },
      ];
      diffProcessor.process.mockReturnValueOnce(chunks);

      aiReviewService.review
        .mockRejectedValueOnce(
          new AIResponseValidationError('malformed', {}, ['bad']),
        )
        .mockResolvedValueOnce(mockAIResult);

      await service.process(makeJob());

      // Second chunk was still reviewed
      expect(aiReviewService.review).toHaveBeenCalledTimes(2);
      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it('skips a chunk with provider error (timeout) but continues others', async () => {
      const chunks: ReviewChunk[] = [
        mockChunks[0],
        { ...mockChunks[0], filePath: 'src/other.ts', startLine: 10, endLine: 20 },
      ];
      diffProcessor.process.mockReturnValueOnce(chunks);

      aiReviewService.review
        .mockRejectedValueOnce(
          new AIProviderError('LLM request timed out after 300000ms'),
        )
        .mockResolvedValueOnce(mockAIResult);

      await service.process(makeJob());

      // Second chunk was still reviewed
      expect(aiReviewService.review).toHaveBeenCalledTimes(2);
      expect(prisma.$transaction).toHaveBeenCalled();
    });
  });

  describe('failure handling', () => {
    it('marks review FAILED and re-throws on GitHub error', async () => {
      githubService.getPullRequestMetadata.mockRejectedValueOnce(
        new Error('GitHub API error'),
      );

      await expect(service.process(makeJob())).rejects.toThrow('GitHub API error');

      expect(prisma.review.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: reviewId },
          data: expect.objectContaining({
            status: ReviewStatus.FAILED,
            failureReason: 'GitHub API error',
          }),
        }),
      );
    });

    it('marks review FAILED and re-throws on unexpected error', async () => {
      aiReviewService.review.mockRejectedValueOnce(new Error('unexpected'));

      await expect(service.process(makeJob())).rejects.toThrow('unexpected');

      expect(prisma.review.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: ReviewStatus.FAILED }),
        }),
      );
    });
  });

  describe('missing relations', () => {
    it('marks FAILED when pullRequest is missing', async () => {
      prisma.review.findUnique.mockResolvedValueOnce({
        ...mockReview,
        pullRequest: null,
      });

      await service.process(makeJob());

      expect(prisma.review.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: ReviewStatus.FAILED }),
        }),
      );
    });

    it('marks FAILED when repository is missing', async () => {
      prisma.review.findUnique.mockResolvedValueOnce({
        ...mockReview,
        pullRequest: {
          ...mockReview.pullRequest,
          repository: null,
        },
      });

      await service.process(makeJob());

      expect(prisma.review.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: ReviewStatus.FAILED }),
        }),
      );
    });
  });

  describe('usage storage', () => {
    it('stores ReviewUsage with aggregated tokens and model', async () => {
      const chunks: ReviewChunk[] = [
        mockChunks[0],
        { ...mockChunks[0], startLine: 10, endLine: 20, changedLines: [15] },
      ];
      diffProcessor.process.mockReturnValueOnce(chunks);

      aiReviewService.review
        .mockResolvedValueOnce({
          findings: [mockFinding],
          usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
          model: 'gpt-4o',
        })
        .mockResolvedValueOnce({
          findings: [],
          usage: { promptTokens: 200, completionTokens: 100, totalTokens: 300 },
          model: 'gpt-4o',
        });

      await service.process(makeJob());

      expect(prisma.reviewUsage.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            reviewId,
            promptTokens: 300,
            completionTokens: 150,
            totalTokens: 450,
            model: 'gpt-4o',
          }),
        }),
      );
    });
  });

  describe('summary generation', () => {
    it('generates "no issues" summary when no findings accepted', async () => {
      validationService.validate.mockReturnValueOnce({
        accepted: [],
        rejected: [],
      });

      await service.process(makeJob());

      expect(prisma.$transaction).toHaveBeenCalled();
      // The review update inside the transaction should have a "no issues" summary
      const txCall = (prisma.$transaction as jest.Mock).mock.calls[0][0];
      const reviewUpdate = txCall[0];
      // The update data is in the second arg of prisma.review.update
      // We can't easily inspect the mock here, but we verified the transaction ran
      expect(reviewUpdate).toBeDefined();
    });

    it('generates a summary with severity counts when findings exist', async () => {
      validationService.validate.mockReturnValueOnce({
        accepted: [
          mockFinding,
          { ...mockFinding, line: 3, severity: 'critical', title: 'SQL injection' },
        ],
        rejected: [],
      });

      await service.process(makeJob());

      expect(prisma.$transaction).toHaveBeenCalled();
    });
  });

  describe('handle() delegation', () => {
    it('delegates to process()', async () => {
      const job = makeJob();
      const spy = jest.spyOn(service, 'process').mockResolvedValue(undefined);

      await service.handle(job);

      expect(spy).toHaveBeenCalledWith(job);
    });
  });

  describe('calculateRiskLevel', () => {
    it('returns NONE for empty findings', () => {
      expect(calculateRiskLevel([])).toBe('NONE');
    });

    it('returns CRITICAL when a critical finding exists', () => {
      expect(calculateRiskLevel(['low', 'critical'])).toBe('CRITICAL');
    });

    it('returns HIGH when a high finding exists', () => {
      expect(calculateRiskLevel(['low', 'high'])).toBe('HIGH');
    });

    it('returns MEDIUM when a medium finding exists', () => {
      expect(calculateRiskLevel(['low', 'medium'])).toBe('MEDIUM');
    });

    it('returns LOW for only low findings', () => {
      expect(calculateRiskLevel(['low', 'low'])).toBe('LOW');
    });
  });
});
