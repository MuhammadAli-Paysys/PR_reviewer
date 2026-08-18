import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ReviewQueryService } from './review-query.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ReviewStatus } from '../enums/review-status.enum';

describe('ReviewQueryService', () => {
  let service: ReviewQueryService;

  const mockReviewRow = {
    id: 'review-uuid-1',
    status: ReviewStatus.COMPLETED,
    riskLevel: 'MEDIUM',
    summary: '2 findings detected',
    failureReason: null,
    reviewedHeadSha: 'abc123',
    trigger: 'MANUAL',
    pullRequestId: 'pr-uuid-1',
    userId: null,
    startedAt: new Date('2025-01-01T00:00:01Z'),
    completedAt: new Date('2025-01-01T00:00:10Z'),
    createdAt: new Date('2025-01-01T00:00:00Z'),
    updatedAt: new Date('2025-01-01T00:00:10Z'),
    pullRequest: {
      id: 'pr-uuid-1',
      number: 42,
      title: 'Test PR',
      htmlUrl: 'https://github.com/owner/repo/pull/42',
      baseBranch: 'main',
      headBranch: 'feature',
      repository: {
        id: 'repo-uuid-1',
        fullName: 'owner/repo',
      },
    },
    comments: [
      {
        id: 'comment-uuid-1',
        filePath: 'src/app.ts',
        line: 10,
        severity: 'WARNING',
        category: 'CORRECTNESS',
        title: 'Possible null reference',
        description: 'Variable may be null',
        suggestion: 'Add null check',
        confidence: 0.9,
      },
    ],
    usage: {
      id: 'usage-uuid-1',
      reviewId: 'review-uuid-1',
      promptTokens: 1000,
      completionTokens: 500,
      totalTokens: 1500,
      estimatedCost: 0.01,
      model: 'gpt-4o',
      processingDuration: 9000,
      createdAt: new Date('2025-01-01T00:00:10Z'),
    },
  };

  const mockPrismaService = {
    review: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReviewQueryService,
        { provide: PrismaService, useValue: mockPrismaService },
      ],
    }).compile();

    service = module.get<ReviewQueryService>(ReviewQueryService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ── findById ──────────────────────────────────────────────────────

  describe('findById', () => {
    it('returns full detail for a completed review', async () => {
      mockPrismaService.review.findUnique.mockResolvedValue(mockReviewRow);

      const result = await service.findById('review-uuid-1');

      expect(result.id).toBe('review-uuid-1');
      expect(result.status).toBe(ReviewStatus.COMPLETED);
      expect(result.riskLevel).toBe('MEDIUM');
      expect(result.summary).toBe('2 findings detected');
      expect(result.createdAt).toBe('2025-01-01T00:00:00.000Z');
      expect(result.startedAt).toBe('2025-01-01T00:00:01.000Z');
      expect(result.completedAt).toBe('2025-01-01T00:00:10.000Z');
      expect(result.pullRequest).toEqual({
        number: 42,
        title: 'Test PR',
        repository: 'owner/repo',
        url: 'https://github.com/owner/repo/pull/42',
        baseBranch: 'main',
        headBranch: 'feature',
      });
      expect(result.findings).toHaveLength(1);
      expect(result.findings![0]).toEqual({
        filePath: 'src/app.ts',
        line: 10,
        severity: 'WARNING',
        category: 'CORRECTNESS',
        title: 'Possible null reference',
        description: 'Variable may be null',
        suggestion: 'Add null check',
        confidence: 0.9,
      });
      expect(result.usage).toEqual({
        totalTokens: 1500,
        promptTokens: 1000,
        completionTokens: 500,
        model: 'gpt-4o',
        processingDurationMs: 9000,
        estimatedCost: 0.01,
      });
    });

    it('returns findings as null for a QUEUED review', async () => {
      mockPrismaService.review.findUnique.mockResolvedValue({
        ...mockReviewRow,
        status: ReviewStatus.QUEUED,
        riskLevel: null,
        summary: null,
        startedAt: null,
        completedAt: null,
      });

      const result = await service.findById('review-uuid-1');

      expect(result.status).toBe(ReviewStatus.QUEUED);
      expect(result.findings).toBeNull();
      expect(result.usage).toBeNull();
      expect(result.riskLevel).toBeNull();
      expect(result.startedAt).toBeNull();
      expect(result.completedAt).toBeNull();
    });

    it('returns findings as null for a PROCESSING review', async () => {
      mockPrismaService.review.findUnique.mockResolvedValue({
        ...mockReviewRow,
        status: ReviewStatus.PROCESSING,
        riskLevel: null,
        summary: null,
        completedAt: null,
      });

      const result = await service.findById('review-uuid-1');

      expect(result.status).toBe(ReviewStatus.PROCESSING);
      expect(result.findings).toBeNull();
      expect(result.usage).toBeNull();
    });

    it('returns findings as null for a FAILED review', async () => {
      mockPrismaService.review.findUnique.mockResolvedValue({
        ...mockReviewRow,
        status: ReviewStatus.FAILED,
        riskLevel: null,
        summary: 'LLM provider timed out',
        comments: [],
        usage: null,
      });

      const result = await service.findById('review-uuid-1');

      expect(result.status).toBe(ReviewStatus.FAILED);
      expect(result.summary).toBe('LLM provider timed out');
      expect(result.findings).toBeNull();
      expect(result.usage).toBeNull();
    });

    it('returns usage as null when review completed but usage missing', async () => {
      mockPrismaService.review.findUnique.mockResolvedValue({
        ...mockReviewRow,
        usage: null,
      });

      const result = await service.findById('review-uuid-1');

      expect(result.status).toBe(ReviewStatus.COMPLETED);
      expect(result.findings).toHaveLength(1);
      expect(result.usage).toBeNull();
    });

    it('throws NotFoundException when review does not exist', async () => {
      mockPrismaService.review.findUnique.mockResolvedValue(null);

      await expect(service.findById('missing-id')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.findById('missing-id')).rejects.toThrow(
        'Review with id "missing-id" not found.',
      );
    });

    it('does not expose internal fields (pullRequestId, userId, failureReason)', async () => {
      mockPrismaService.review.findUnique.mockResolvedValue(mockReviewRow);

      const result = await service.findById('review-uuid-1');

      expect(result).not.toHaveProperty('pullRequestId');
      expect(result).not.toHaveProperty('userId');
      expect(result).not.toHaveProperty('failureReason');
      expect(result).not.toHaveProperty('reviewedHeadSha');
      expect(result).not.toHaveProperty('trigger');
    });
  });

  // ── findMany ──────────────────────────────────────────────────────

  describe('findMany', () => {
    const mockListRows = [
      {
        ...mockReviewRow,
        comments: undefined,
        usage: undefined,
      },
    ];

    it('returns paginated list with defaults', async () => {
      mockPrismaService.review.findMany.mockResolvedValue(mockListRows);
      mockPrismaService.review.count.mockResolvedValue(1);

      const result = await service.findMany({});

      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.limit).toBe(20);
      expect(result.totalPages).toBe(1);
      expect(mockPrismaService.review.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 0,
          take: 20,
          orderBy: { createdAt: 'desc' },
        }),
      );
    });

    it('respects page and limit', async () => {
      mockPrismaService.review.findMany.mockResolvedValue([]);
      mockPrismaService.review.count.mockResolvedValue(50);

      const result = await service.findMany({ page: 3, limit: 10 });

      expect(result.page).toBe(3);
      expect(result.limit).toBe(10);
      expect(result.total).toBe(50);
      expect(result.totalPages).toBe(5);
      expect(mockPrismaService.review.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 20,
          take: 10,
        }),
      );
    });

    it('filters by status', async () => {
      mockPrismaService.review.findMany.mockResolvedValue([]);
      mockPrismaService.review.count.mockResolvedValue(0);

      await service.findMany({ status: ReviewStatus.COMPLETED });

      expect(mockPrismaService.review.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: ReviewStatus.COMPLETED,
          }),
        }),
      );
    });

    it('filters by repository', async () => {
      mockPrismaService.review.findMany.mockResolvedValue([]);
      mockPrismaService.review.count.mockResolvedValue(0);

      await service.findMany({ repository: 'owner/repo' });

      expect(mockPrismaService.review.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            pullRequest: {
              repository: { fullName: 'owner/repo' },
            },
          }),
        }),
      );
    });

    it('combines status and repository filters', async () => {
      mockPrismaService.review.findMany.mockResolvedValue([]);
      mockPrismaService.review.count.mockResolvedValue(0);

      await service.findMany({
        status: ReviewStatus.PROCESSING,
        repository: 'owner/repo',
      });

      expect(mockPrismaService.review.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: ReviewStatus.PROCESSING,
            pullRequest: {
              repository: { fullName: 'owner/repo' },
            },
          }),
        }),
      );
    });

    it('returns totalPages=1 when total is 0', async () => {
      mockPrismaService.review.findMany.mockResolvedValue([]);
      mockPrismaService.review.count.mockResolvedValue(0);

      const result = await service.findMany({});

      expect(result.totalPages).toBe(1);
    });

    it('calculates totalPages correctly', async () => {
      mockPrismaService.review.findMany.mockResolvedValue([]);
      mockPrismaService.review.count.mockResolvedValue(25);

      const result = await service.findMany({ limit: 10 });

      expect(result.totalPages).toBe(3);
    });

    it('does not expose internal fields in list items', async () => {
      mockPrismaService.review.findMany.mockResolvedValue(mockListRows);
      mockPrismaService.review.count.mockResolvedValue(1);

      const result = await service.findMany({});

      const item = result.items[0];
      expect(item).not.toHaveProperty('pullRequestId');
      expect(item).not.toHaveProperty('userId');
      expect(item).not.toHaveProperty('failureReason');
      expect(item).not.toHaveProperty('comments');
      expect(item).not.toHaveProperty('usage');
    });
  });
});
