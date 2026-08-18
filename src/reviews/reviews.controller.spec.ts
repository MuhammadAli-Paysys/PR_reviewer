import { INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import request from 'supertest';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './services/reviews.service';
import { ReviewQueryService } from './services/review-query.service';
import { PullRequestUrlParserService } from './services/pull-request-url-parser.service';
import { GithubService } from '../github/services/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { REVIEW_QUEUE_NAME } from '../review-queue/review-queue.constants';
import { PullRequestMetadata } from '../github/interfaces/pull-request-metadata.interface';
import { ReviewStatus } from './enums/review-status.enum';

describe('ReviewsController (e2e via supertest)', () => {
  let app: INestApplication;

  const mockPrMetadata: PullRequestMetadata = {
    githubId: 12345,
    number: 42,
    title: 'Test PR',
    description: 'A test pull request',
    state: 'open',
    baseBranch: 'main',
    headBranch: 'feature',
    baseSha: 'abc123',
    headSha: 'def456',
    author: 'octocat',
    htmlUrl: 'https://github.com/owner/repo/pull/42',
  };

  const mockRepo = {
    id: 'repo-uuid-1',
    githubRepositoryId: 12345n,
    owner: 'owner',
    name: 'repo',
    fullName: 'owner/repo',
    htmlUrl: 'https://github.com/owner/repo',
  };

  const mockPullRequest = {
    id: 'pr-uuid-1',
    githubPullRequestId: 12345n,
    repositoryId: 'repo-uuid-1',
    number: 42,
    title: 'Test PR',
    description: 'A test pull request',
    htmlUrl: 'https://github.com/owner/repo/pull/42',
    baseBranch: 'main',
    headBranch: 'feature',
    baseSha: 'abc123',
    headSha: 'def456',
    state: 'OPEN',
    author: 'octocat',
  };

  const mockReview = {
    id: 'review-uuid-1',
    status: ReviewStatus.QUEUED,
    trigger: 'MANUAL',
    reviewedHeadSha: 'def456',
    pullRequestId: 'pr-uuid-1',
  };

  const mockGithubService = {
    getPullRequestMetadata: jest.fn(),
    getPullRequestFiles: jest.fn().mockResolvedValue([]),
  };

  const mockPrismaService = {
    repository: {
      upsert: jest.fn(),
    },
    pullRequest: {
      upsert: jest.fn(),
    },
    review: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  const mockQueue = {
    add: jest.fn().mockResolvedValue(undefined),
  };

  const mockReviewQueryService = {
    findById: jest.fn(),
    findMany: jest.fn(),
  };

  beforeEach(async () => {
    mockGithubService.getPullRequestMetadata.mockResolvedValue(mockPrMetadata);
    mockPrismaService.repository.upsert.mockResolvedValue(mockRepo);
    mockPrismaService.pullRequest.upsert.mockResolvedValue(mockPullRequest);
    mockPrismaService.review.findFirst.mockResolvedValue(null);
    mockPrismaService.review.create.mockResolvedValue(mockReview);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [ReviewsController],
      providers: [
        ReviewsService,
        PullRequestUrlParserService,
        { provide: ReviewQueryService, useValue: mockReviewQueryService },
        { provide: GithubService, useValue: mockGithubService },
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: getQueueToken(REVIEW_QUEUE_NAME), useValue: mockQueue },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    jest.clearAllMocks();
    mockGithubService.getPullRequestMetadata.mockResolvedValue(mockPrMetadata);
    mockPrismaService.repository.upsert.mockResolvedValue(mockRepo);
    mockPrismaService.pullRequest.upsert.mockResolvedValue(mockPullRequest);
    mockPrismaService.review.findFirst.mockResolvedValue(null);
    mockPrismaService.review.create.mockResolvedValue(mockReview);
    mockQueue.add.mockResolvedValue(undefined);
  });

  describe('POST /reviews — valid input', () => {
    const validCases: Array<{ label: string; url: string }> = [
      { label: 'facebook/react #123', url: 'https://github.com/facebook/react/pull/123' },
      { label: 'nestjs/nest #4567', url: 'https://github.com/nestjs/nest/pull/4567' },
      { label: 'trailing slash', url: 'https://github.com/owner/repo/pull/42/' },
    ];

    it.each(validCases)(
      'returns 201 with review fields for $label',
      async ({ url }) => {
        const res = await request(app.getHttpServer())
          .post('/reviews')
          .send({ pullRequestUrl: url })
          .expect(201);

        expect(res.body).toMatchObject({
          id: expect.any(String),
          status: 'QUEUED',
          pullRequest: {
            title: expect.any(String),
            number: expect.any(Number),
            repository: expect.any(String),
            url: expect.any(String),
          },
        });
        expect(mockGithubService.getPullRequestMetadata).toHaveBeenCalled();
        expect(mockPrismaService.review.create).toHaveBeenCalled();
        expect(mockQueue.add).toHaveBeenCalled();
      },
    );

    it('returns existing review when duplicate is detected (idempotency)', async () => {
      const existingReview = {
        id: 'existing-review-uuid',
        status: ReviewStatus.QUEUED,
      };
      mockPrismaService.review.findFirst.mockResolvedValue(existingReview);

      const res = await request(app.getHttpServer())
        .post('/reviews')
        .send({ pullRequestUrl: 'https://github.com/owner/repo/pull/42' })
        .expect(201);

      expect(res.body.id).toBe('existing-review-uuid');
      expect(res.body.status).toBe('QUEUED');
      // Should NOT create a new review or enqueue a new job
      expect(mockPrismaService.review.create).not.toHaveBeenCalled();
      expect(mockQueue.add).not.toHaveBeenCalled();
    });
  });

  describe('POST /reviews — invalid input', () => {
    const invalidCases: Array<{ label: string; body: unknown }> = [
      { label: 'missing body', body: {} },
      { label: 'empty url', body: { pullRequestUrl: '' } },
      { label: 'not a string', body: { pullRequestUrl: 123 } },
      { label: 'repo without pull', body: { pullRequestUrl: 'https://github.com/facebook/react' } },
      { label: 'issues URL', body: { pullRequestUrl: 'https://github.com/facebook/react/issues/123' } },
      { label: 'gitlab URL', body: { pullRequestUrl: 'https://gitlab.com/user/repo/merge_requests/12' } },
      { label: 'PR number zero', body: { pullRequestUrl: 'https://github.com/facebook/react/pull/0' } },
      { label: 'random string', body: { pullRequestUrl: 'not-a-url' } },
    ];

    it.each(invalidCases)(
      'returns 400 for $label',
      async ({ body }) => {
        await request(app.getHttpServer())
          .post('/reviews')
          .send(body)
          .expect(400);
      },
    );

    it('rejects unknown properties in body', async () => {
      await request(app.getHttpServer())
        .post('/reviews')
        .send({
          pullRequestUrl: 'https://github.com/facebook/react/pull/123',
          extraField: 'should be rejected',
        })
        .expect(400);
    });
  });

  // ── GET /reviews/:id ──────────────────────────────────────────────

  describe('GET /reviews/:id', () => {
    const mockDetail = {
      id: 'review-uuid-1',
      status: ReviewStatus.COMPLETED,
      riskLevel: 'MEDIUM',
      summary: '2 findings detected',
      createdAt: '2025-01-01T00:00:00.000Z',
      startedAt: '2025-01-01T00:00:01.000Z',
      completedAt: '2025-01-01T00:00:10.000Z',
      pullRequest: {
        number: 42,
        title: 'Test PR',
        repository: 'owner/repo',
        url: 'https://github.com/owner/repo/pull/42',
        baseBranch: 'main',
        headBranch: 'feature',
      },
      findings: [
        {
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
        totalTokens: 1500,
        promptTokens: 1000,
        completionTokens: 500,
        model: 'gpt-4o',
        processingDurationMs: 9000,
        estimatedCost: 0.01,
      },
    };

    it('returns 200 with full review detail', async () => {
      mockReviewQueryService.findById.mockResolvedValue(mockDetail);

      const res = await request(app.getHttpServer())
        .get('/reviews/review-uuid-1')
        .expect(200);

      expect(res.body).toEqual(mockDetail);
      expect(mockReviewQueryService.findById).toHaveBeenCalledWith(
        'review-uuid-1',
      );
    });

    it('returns 404 when review is not found', async () => {
      mockReviewQueryService.findById.mockRejectedValue(
        new NotFoundException('Review with id "missing" not found.'),
      );

      const res = await request(app.getHttpServer())
        .get('/reviews/missing')
        .expect(404);

      expect(res.body.message).toContain('not found');
    });

    it('returns 500 on unexpected service error', async () => {
      mockReviewQueryService.findById.mockRejectedValue(
        new Error('Database connection lost'),
      );

      await request(app.getHttpServer())
        .get('/reviews/review-uuid-1')
        .expect(500);
    });

    it('returns findings as null when review is still processing', async () => {
      mockReviewQueryService.findById.mockResolvedValue({
        ...mockDetail,
        status: ReviewStatus.PROCESSING,
        riskLevel: null,
        summary: null,
        completedAt: null,
        findings: null,
        usage: null,
      });

      const res = await request(app.getHttpServer())
        .get('/reviews/review-uuid-1')
        .expect(200);

      expect(res.body.status).toBe('PROCESSING');
      expect(res.body.findings).toBeNull();
      expect(res.body.usage).toBeNull();
      expect(res.body.riskLevel).toBeNull();
    });

    it('returns findings as null when review is queued', async () => {
      mockReviewQueryService.findById.mockResolvedValue({
        ...mockDetail,
        status: ReviewStatus.QUEUED,
        riskLevel: null,
        summary: null,
        startedAt: null,
        completedAt: null,
        findings: null,
        usage: null,
      });

      const res = await request(app.getHttpServer())
        .get('/reviews/review-uuid-1')
        .expect(200);

      expect(res.body.status).toBe('QUEUED');
      expect(res.body.findings).toBeNull();
      expect(res.body.usage).toBeNull();
    });

    it('includes failure info in summary when review failed', async () => {
      mockReviewQueryService.findById.mockResolvedValue({
        ...mockDetail,
        status: ReviewStatus.FAILED,
        riskLevel: null,
        summary: 'LLM provider timed out',
        completedAt: '2025-01-01T00:00:05.000Z',
        findings: null,
        usage: null,
      });

      const res = await request(app.getHttpServer())
        .get('/reviews/review-uuid-1')
        .expect(200);

      expect(res.body.status).toBe('FAILED');
      expect(res.body.summary).toBe('LLM provider timed out');
      expect(res.body.findings).toBeNull();
    });
  });

  // ── GET /reviews ──────────────────────────────────────────────────

  describe('GET /reviews', () => {
    const mockList = {
      items: [
        {
          id: 'review-uuid-1',
          status: ReviewStatus.COMPLETED,
          riskLevel: 'LOW',
          summary: 'No major issues',
          createdAt: '2025-01-01T00:00:00.000Z',
          startedAt: '2025-01-01T00:00:01.000Z',
          completedAt: '2025-01-01T00:00:10.000Z',
          pullRequest: {
            number: 42,
            title: 'Test PR',
            repository: 'owner/repo',
            url: 'https://github.com/owner/repo/pull/42',
            baseBranch: 'main',
            headBranch: 'feature',
          },
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
    };

    it('returns 200 with paginated list (defaults)', async () => {
      mockReviewQueryService.findMany.mockResolvedValue(mockList);

      const res = await request(app.getHttpServer())
        .get('/reviews')
        .expect(200);

      expect(res.body).toEqual(mockList);
      expect(mockReviewQueryService.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          page: 1,
          limit: 20,
        }),
      );
    });

    it('accepts page and limit query params', async () => {
      mockReviewQueryService.findMany.mockResolvedValue({
        ...mockList,
        page: 2,
        limit: 10,
        totalPages: 1,
      });

      await request(app.getHttpServer())
        .get('/reviews?page=2&limit=10')
        .expect(200);

      expect(mockReviewQueryService.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          page: 2,
          limit: 10,
        }),
      );
    });

    it('accepts status filter', async () => {
      mockReviewQueryService.findMany.mockResolvedValue(mockList);

      await request(app.getHttpServer())
        .get('/reviews?status=COMPLETED')
        .expect(200);

      expect(mockReviewQueryService.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'COMPLETED',
        }),
      );
    });

    it('accepts repository filter', async () => {
      mockReviewQueryService.findMany.mockResolvedValue(mockList);

      await request(app.getHttpServer())
        .get('/reviews?repository=owner/repo')
        .expect(200);

      expect(mockReviewQueryService.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          repository: 'owner/repo',
        }),
      );
    });

    it('returns 400 for invalid status value', async () => {
      await request(app.getHttpServer())
        .get('/reviews?status=INVALID')
        .expect(400);
    });

    it('returns 400 for page < 1', async () => {
      await request(app.getHttpServer())
        .get('/reviews?page=0')
        .expect(400);
    });

    it('returns 400 for limit > 100', async () => {
      await request(app.getHttpServer())
        .get('/reviews?limit=101')
        .expect(400);
    });

    it('returns 400 for non-integer page', async () => {
      await request(app.getHttpServer())
        .get('/reviews?page=1.5')
        .expect(400);
    });

    it('returns empty list when no reviews exist', async () => {
      mockReviewQueryService.findMany.mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 1,
      });

      const res = await request(app.getHttpServer())
        .get('/reviews')
        .expect(200);

      expect(res.body.items).toEqual([]);
      expect(res.body.total).toBe(0);
    });

    it('returns 500 on unexpected service error', async () => {
      mockReviewQueryService.findMany.mockRejectedValue(
        new Error('Database connection lost'),
      );

      await request(app.getHttpServer())
        .get('/reviews')
        .expect(500);
    });
  });
});
