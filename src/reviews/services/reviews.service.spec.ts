import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import { ReviewsService } from './reviews.service';
import { PullRequestUrlParserService } from './pull-request-url-parser.service';
import { GithubService } from '../../github/services/github.service';
import { PrismaService } from '../../prisma/prisma.service';
import { REVIEW_QUEUE_NAME } from '../../review-queue/review-queue.constants';
import { ReviewStatus } from '../enums/review-status.enum';
import type { PullRequestMetadata } from '../../github/interfaces/pull-request-metadata.interface';

describe('ReviewsService', () => {
  let service: ReviewsService;

  const mockPrMetadata: PullRequestMetadata = {
    githubId: 12345,
    number: 42,
    title: 'Add feature X',
    description: 'Implements feature X',
    state: 'open',
    baseBranch: 'main',
    headBranch: 'feature-x',
    baseSha: 'aaa111',
    headSha: 'bbb222',
    author: 'octocat',
    htmlUrl: 'https://github.com/owner/repo/pull/42',
  };

  const mockRepo = {
    id: 'repo-uuid',
    githubRepositoryId: 12345n,
    owner: 'owner',
    name: 'repo',
    fullName: 'owner/repo',
    htmlUrl: 'https://github.com/owner/repo',
  };

  const mockPullRequest = {
    id: 'pr-uuid',
    githubPullRequestId: 12345n,
    repositoryId: 'repo-uuid',
    number: 42,
    title: 'Add feature X',
    description: 'Implements feature X',
    htmlUrl: 'https://github.com/owner/repo/pull/42',
    baseBranch: 'main',
    headBranch: 'feature-x',
    baseSha: 'aaa111',
    headSha: 'bbb222',
    state: 'OPEN',
    author: 'octocat',
  };

  const mockReview = {
    id: 'review-uuid',
    status: ReviewStatus.QUEUED,
    trigger: 'MANUAL',
    reviewedHeadSha: 'bbb222',
    pullRequestId: 'pr-uuid',
    startedAt: new Date(),
  };

  const mockUrlParser = {
    parse: jest.fn(),
  };

  const mockGithubService = {
    getPullRequestMetadata: jest.fn(),
  };

  const mockPrismaService = {
    repository: { upsert: jest.fn() },
    pullRequest: { upsert: jest.fn() },
    review: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  const mockQueue = {
    add: jest.fn(),
  };

  beforeEach(async () => {
    mockUrlParser.parse.mockReturnValue({
      owner: 'owner',
      repository: 'repo',
      pullRequestNumber: 42,
    });
    mockGithubService.getPullRequestMetadata.mockResolvedValue(mockPrMetadata);
    mockPrismaService.repository.upsert.mockResolvedValue(mockRepo);
    mockPrismaService.pullRequest.upsert.mockResolvedValue(mockPullRequest);
    mockPrismaService.review.findFirst.mockResolvedValue(null);
    mockPrismaService.review.create.mockResolvedValue(mockReview);
    mockQueue.add.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReviewsService,
        { provide: PullRequestUrlParserService, useValue: mockUrlParser },
        { provide: GithubService, useValue: mockGithubService },
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: getQueueToken(REVIEW_QUEUE_NAME), useValue: mockQueue },
      ],
    }).compile();

    service = module.get<ReviewsService>(ReviewsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('createReview — happy path', () => {
    it('parses URL, fetches metadata, persists, enqueues, and returns result', async () => {
      const result = await service.createReview({
        pullRequestUrl: 'https://github.com/owner/repo/pull/42',
      });

      expect(mockUrlParser.parse).toHaveBeenCalledWith(
        'https://github.com/owner/repo/pull/42',
      );
      expect(mockGithubService.getPullRequestMetadata).toHaveBeenCalledWith(
        'owner',
        'repo',
        42,
      );

      // Repository upsert
      expect(mockPrismaService.repository.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { fullName: 'owner/repo' },
          create: expect.objectContaining({
            owner: 'owner',
            name: 'repo',
            fullName: 'owner/repo',
          }),
        }),
      );

      // PullRequest upsert
      expect(mockPrismaService.pullRequest.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            repositoryId_number: {
              repositoryId: 'repo-uuid',
              number: 42,
            },
          },
        }),
      );

      // Idempotency check
      expect(mockPrismaService.review.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            pullRequestId: 'pr-uuid',
            reviewedHeadSha: 'bbb222',
            status: { in: [ReviewStatus.QUEUED, ReviewStatus.PROCESSING] },
          }),
        }),
      );

      // Review created with QUEUED status
      expect(mockPrismaService.review.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: ReviewStatus.QUEUED,
            trigger: 'MANUAL',
            reviewedHeadSha: 'bbb222',
            pullRequestId: 'pr-uuid',
          }),
        }),
      );

      // Job enqueued with only reviewId
      expect(mockQueue.add).toHaveBeenCalledWith(
        'review',
        { reviewId: 'review-uuid' },
        expect.objectContaining({ attempts: 3 }),
      );

      // Result shape
      expect(result).toEqual({
        id: 'review-uuid',
        status: ReviewStatus.QUEUED,
        pullRequest: {
          title: 'Add feature X',
          number: 42,
          repository: 'owner/repo',
          url: 'https://github.com/owner/repo/pull/42',
        },
      });
    });
  });

  describe('createReview — idempotency', () => {
    it('returns existing review when an active review exists for same headSha', async () => {
      const existingReview = {
        id: 'existing-review',
        status: ReviewStatus.PROCESSING,
      };
      mockPrismaService.review.findFirst.mockResolvedValue(existingReview);

      const result = await service.createReview({
        pullRequestUrl: 'https://github.com/owner/repo/pull/42',
      });

      expect(result.id).toBe('existing-review');
      expect(result.status).toBe(ReviewStatus.PROCESSING);
      expect(mockPrismaService.review.create).not.toHaveBeenCalled();
      expect(mockQueue.add).not.toHaveBeenCalled();
    });
  });

  describe('createReview — queue failure compensation', () => {
    it('marks review as FAILED when queue.add throws', async () => {
      const queueError = new Error('Redis connection refused');
      mockQueue.add.mockRejectedValue(queueError);

      const result = await service.createReview({
        pullRequestUrl: 'https://github.com/owner/repo/pull/42',
      });

      // Review was created
      expect(mockPrismaService.review.create).toHaveBeenCalled();

      // Review was updated to FAILED
      expect(mockPrismaService.review.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'review-uuid' },
          data: expect.objectContaining({
            status: ReviewStatus.FAILED,
            failureReason: expect.stringContaining('Redis connection refused'),
          }),
        }),
      );

      // Result still returned (with QUEUED status from the created row)
      expect(result.id).toBe('review-uuid');
    });
  });

  describe('createReview — GitHub error propagation', () => {
    it('propagates errors from GithubService', async () => {
      mockGithubService.getPullRequestMetadata.mockRejectedValue(
        new Error('GitHub API error'),
      );

      await expect(
        service.createReview({
          pullRequestUrl: 'https://github.com/owner/repo/pull/42',
        }),
      ).rejects.toThrow('GitHub API error');

      expect(mockPrismaService.repository.upsert).not.toHaveBeenCalled();
      expect(mockPrismaService.review.create).not.toHaveBeenCalled();
    });
  });
});
