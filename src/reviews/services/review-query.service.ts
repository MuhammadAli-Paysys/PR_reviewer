import {
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ReviewStatus } from '../enums/review-status.enum.js';
import {
  RiskLevel,
  CommentSeverity,
  CommentCategory,
} from '../../../generated/prisma/client.js';
import { ReviewStage } from '../enums/review-stage.enum.js';
import type { ReviewDetailDto } from '../dto/review-detail.dto.js';
import type { ReviewListDto } from '../dto/review-list.dto.js';
import type { ReviewQueryDto } from '../dto/review-query.dto.js';

/**
 * Read-side service for retrieving review results.
 *
 * This service is intentionally separate from `ReviewsService` (which
 * handles the write-side / creation flow) to keep the query logic
 * isolated and testable.
 *
 * All methods return plain DTO-shaped objects — never raw Prisma
 * entities — so internal fields (e.g. `pullRequestId`, `userId`,
 * `githubCommentId`) are never leaked to the API surface.
 */
@Injectable()
export class ReviewQueryService {
  private readonly logger = new Logger(ReviewQueryService.name);

  constructor(private readonly prisma: PrismaService) {}

  // ── GET /reviews/:id ───────────────────────────────────────────────

  /**
   * Fetch a single review by ID with all relations needed for the
   * detail response.
   *
   * @throws `NotFoundException` if the review does not exist.
   */
  async findById(id: string): Promise<ReviewDetailDto> {
    const review = await this.prisma.review.findUnique({
      where: { id },
      include: {
        pullRequest: {
          include: {
            repository: true,
          },
        },
        comments: true,
        usage: true,
        progressEvents: {
          orderBy: { createdAt: 'desc' },
          take: 50, // most recent 50 events for the activity feed
        },
      },
    });

    if (!review) {
      throw new NotFoundException(`Review with id "${id}" not found.`);
    }

    return this.toDetailDto(review);
  }

  // ── GET /reviews ───────────────────────────────────────────────────

  /**
   * Fetch a paginated, optionally filtered list of reviews.
   */
  async findMany(query: ReviewQueryDto): Promise<ReviewListDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (query.status) {
      where.status = query.status;
    }
    if (query.repository) {
      where.pullRequest = {
        repository: { fullName: query.repository },
      };
    }

    const [reviews, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          pullRequest: {
            include: {
              repository: true,
            },
          },
        },
      }),
      this.prisma.review.count({ where }),
    ]);

    return {
      items: reviews.map((r) => this.toSummaryDto(r)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  // ── Private mappers ────────────────────────────────────────────────

  /**
   * Map a Prisma review row (with pullRequest + repository + comments
   * + usage + progressEvents) to the `ReviewDetailDto` shape.
   *
   * Findings and usage are only included when the review is COMPLETED.
   * For FAILED reviews, the `summary` field carries the failure reason.
   * Progress events are included for all non-terminal states (and for
   * recently completed/stopped reviews so the feed can show the history).
   */
  private toDetailDto(
    review: ReviewWithRelations,
  ): ReviewDetailDto {
    const { pullRequest } = review;
    const repository = pullRequest.repository;

    const isCompleted = review.status === ReviewStatus.COMPLETED;

    // canStop is true for QUEUED and PROCESSING (and STOPPING is transitional).
    const canStop =
      review.status === ReviewStatus.QUEUED ||
      review.status === ReviewStatus.PROCESSING;

    return {
      id: review.id,
      status: review.status as ReviewStatus,
      riskLevel: review.riskLevel ?? null,
      summary: review.summary ?? null,
      createdAt: review.createdAt.toISOString(),
      startedAt: review.startedAt ? review.startedAt.toISOString() : null,
      completedAt: review.completedAt
        ? review.completedAt.toISOString()
        : null,
      pullRequest: {
        number: pullRequest.number,
        title: pullRequest.title,
        repository: repository.fullName,
        url: pullRequest.htmlUrl,
        baseBranch: pullRequest.baseBranch,
        headBranch: pullRequest.headBranch,
      },
      findings: isCompleted
        ? review.comments.map((c) => ({
            filePath: c.filePath,
            line: c.line,
            severity: c.severity,
            category: c.category,
            title: c.title,
            description: c.description,
            suggestion: c.suggestion,
            confidence: c.confidence,
          }))
        : null,
      usage: isCompleted && review.usage
        ? {
            totalTokens: review.usage.totalTokens,
            promptTokens: review.usage.promptTokens,
            completionTokens: review.usage.completionTokens,
            model: review.usage.model,
            processingDurationMs: review.usage.processingDuration,
            estimatedCost: review.usage.estimatedCost,
          }
        : null,
      stage: review.currentStage ? (review.currentStage as ReviewStage) : null,
      progress: review.progress ?? 0,
      canStop,
      progressEvents: review.progressEvents
        ? review.progressEvents.map((e) => ({
            id: e.id,
            stage: e.stage as ReviewStage,
            message: e.message,
            progress: e.progress,
            metadata: e.metadata as Record<string, unknown> | null,
            createdAt: e.createdAt.toISOString(),
          }))
        : null,
    };
  }

  /**
   * Map a Prisma review row (with pullRequest + repository) to the
   * `ReviewSummaryDto` shape for list responses.
   */
  private toSummaryDto(
    review: ReviewWithPullRequest,
  ): ReviewListDto['items'][number] {
    const { pullRequest } = review;
    const repository = pullRequest.repository;

    return {
      id: review.id,
      status: review.status as ReviewStatus,
      riskLevel: review.riskLevel ?? null,
      summary: review.summary ?? null,
      createdAt: review.createdAt.toISOString(),
      startedAt: review.startedAt ? review.startedAt.toISOString() : null,
      completedAt: review.completedAt
        ? review.completedAt.toISOString()
        : null,
      pullRequest: {
        number: pullRequest.number,
        title: pullRequest.title,
        repository: repository.fullName,
        url: pullRequest.htmlUrl,
        baseBranch: pullRequest.baseBranch,
        headBranch: pullRequest.headBranch,
      },
    };
  }
}

// ── Type helpers for Prisma include shapes ────────────────────────────

type ReviewWithPullRequest = {
  id: string;
  status: string;
  riskLevel: RiskLevel | null;
  summary: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  pullRequest: {
    number: number;
    title: string;
    htmlUrl: string;
    baseBranch: string;
    headBranch: string;
    repository: {
      fullName: string;
    };
  };
};

type ReviewWithRelations = ReviewWithPullRequest & {
  currentStage: string | null;
  progress: number;
  comments: Array<{
    filePath: string;
    line: number | null;
    severity: CommentSeverity;
    category: CommentCategory;
    title: string;
    description: string;
    suggestion: string | null;
    confidence: number;
  }>;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCost: number;
    model: string;
    processingDuration: number;
  } | null;
  progressEvents: Array<{
    id: string;
    stage: string;
    message: string;
    progress: number;
    metadata: unknown;
    createdAt: Date;
  }> | null;
};
