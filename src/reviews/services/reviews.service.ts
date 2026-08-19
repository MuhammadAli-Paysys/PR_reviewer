import { Injectable, Logger, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { CreateReviewDto } from '../dto/create-review.dto.js';
import { ReviewStatus } from '../enums/review-status.enum.js';
import { ReviewStage } from '../enums/review-stage.enum.js';
import type { ReviewResult } from '../interfaces/review-result.interface.js';
import { PullRequestUrlParserService } from './pull-request-url-parser.service.js';
import { GithubService } from '../../github/services/github.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  REVIEW_QUEUE_NAME,
  REVIEW_QUEUE_JOB_OPTIONS,
} from '../../review-queue/review-queue.constants.js';
import type { ReviewJobPayload } from '../../review-queue/interfaces/review-job-payload.interface.js';
import type { PullRequestMetadata } from '../../github/interfaces/pull-request-metadata.interface.js';

/**
 * Orchestrates the **manual review** creation flow.
 *
 * Steps:
 *   1. Parse the PR URL via `PullRequestUrlParserService`.
 *   2. Fetch PR metadata from GitHub via `GithubService`.
 *   3. Upsert the `Repository` row (de-duplicated by `githubRepositoryId`).
 *   4. Upsert the `PullRequest` row (de-duplicated by `repositoryId + number`).
 *   5. **Idempotency check** — if an active review (QUEUED or PROCESSING)
 *      already exists for this PR at the same `headSha`, return it
 *      instead of creating a duplicate.
 *   6. Create a `Review` row with status `QUEUED` and `reviewedHeadSha`.
 *   7. Enqueue a BullMQ job containing only `{ reviewId }`.
 *   8. Return immediately with the review result.
 *
 * If enqueuing fails, the review is marked `FAILED` with a reason so the
 * client can retry.
 */
@Injectable()
export class ReviewsService {
  private readonly logger = new Logger(ReviewsService.name);

  constructor(
    private readonly urlParser: PullRequestUrlParserService,
    private readonly githubService: GithubService,
    private readonly prisma: PrismaService,
    @InjectQueue(REVIEW_QUEUE_NAME) private readonly reviewQueue: Queue,
  ) {}

  /**
   * Accept a validated DTO, parse the URL, fetch PR metadata, persist
   * the review, and enqueue a BullMQ job.
   *
   * @returns a `ReviewResult` with status `QUEUED` (or the existing
   *          review if a duplicate is detected).
   */
  async createReview(dto: CreateReviewDto): Promise<ReviewResult> {
    // ── 1. Parse URL ───────────────────────────────────────────────────
    const { owner, repository, pullRequestNumber } =
      this.urlParser.parse(dto.pullRequestUrl);

    this.logger.log(
      `Creating review for ${owner}/${repository}#${pullRequestNumber}`,
    );

    // ── 2. Fetch PR metadata from GitHub ───────────────────────────────
    const prMetadata = await this.githubService.getPullRequestMetadata(
      owner,
      repository,
      pullRequestNumber,
    );

    // ── 3. Upsert Repository ───────────────────────────────────────────
    const repo = await this.upsertRepository(owner, repository, prMetadata);

    // ── 4. Upsert PullRequest ─────────────────────────────────────────
    const pullRequest = await this.upsertPullRequest(
      repo.id,
      prMetadata,
    );

    // ── 5. Idempotency check ──────────────────────────────────────────
    const existing = await this.findActiveReview(
      pullRequest.id,
      prMetadata.headSha,
    );
    if (existing) {
      this.logger.log(
        `Returning existing review ${existing.id} for ${owner}/${repository}#${pullRequestNumber} ` +
          `(duplicate: same headSha ${prMetadata.headSha.slice(0, 7)})`,
      );
      return this.toReviewResult(existing, pullRequest, repo);
    }

    // ── 6. Create Review row ──────────────────────────────────────────
    const review = await this.prisma.review.create({
      data: {
        status: ReviewStatus.QUEUED,
        trigger: 'MANUAL',
        reviewedHeadSha: prMetadata.headSha,
        pullRequestId: pullRequest.id,
        startedAt: new Date(),
      },
    });

    this.logger.log(
      `Created review ${review.id} for ${owner}/${repository}#${pullRequestNumber} ` +
        `(headSha ${prMetadata.headSha.slice(0, 7)})`,
    );

    // ── 7. Enqueue BullMQ job ─────────────────────────────────────────
    await this.enqueueReview(review.id, owner, repository, pullRequestNumber);

    // ── 8. Return immediately ────────────────────────────────────────
    return this.toReviewResult(review, pullRequest, repo);
  }

  /**
   * Request cooperative cancellation of an in-progress review.
   *
   * Sets `Review.cancelRequested = true` and `status = STOPPING`.
   * The worker checks `cancelRequested` at each pipeline checkpoint
   * and throws `ReviewCancelledException` when it is `true`.
   *
   * **Race condition handling:**
   *   - If the review is already in a terminal state (COMPLETED, FAILED,
   *     STOPPED), a `409 Conflict` is returned — there is nothing to stop.
   *   - If the review is QUEUED, the job may not have been picked up yet.
   *     We set `STOPPED` immediately since no worker is processing it.
   *   - If the review is PROCESSING, we set `STOPPING` and let the worker
   *     handle it at the next checkpoint.
   *
   * @throws {NotFoundException} if the review does not exist.
   * @throws {ConflictException} if the review is already in a terminal state.
   */
  async stopReview(reviewId: string): Promise<{ id: string; status: ReviewStatus }> {
    const review = await this.prisma.review.findUnique({
      where: { id: reviewId },
      select: { id: true, status: true },
    });

    if (!review) {
      throw new NotFoundException(`Review with id "${reviewId}" not found.`);
    }

    // Terminal states — nothing to stop.
    const terminalStates: ReviewStatus[] = [
      ReviewStatus.COMPLETED,
      ReviewStatus.FAILED,
      ReviewStatus.STOPPED,
    ];
    if (terminalStates.includes(review.status as ReviewStatus)) {
      throw new ConflictException(
        `Review "${reviewId}" is already in terminal state "${review.status}".`,
      );
    }

    // If QUEUED, no worker is processing it yet — mark STOPPED immediately
    // and remove the pending job from the BullMQ queue so it is never
    // picked up by a worker.
    if (review.status === ReviewStatus.QUEUED) {
      await this.prisma.review.update({
        where: { id: reviewId },
        data: {
          status: ReviewStatus.STOPPED,
          cancelRequested: true,
          currentStage: ReviewStage.STOPPED,
          completedAt: new Date(),
        },
      });

      // Remove the pending job from the queue.  The job was enqueued
      // with `jobId = reviewId`, so we can remove it by that ID.
      // If the job was already picked up or removed (e.g. by
      // removeOnComplete), this is a no-op — log and continue.
      try {
        await this.reviewQueue.remove(reviewId);
      } catch (error) {
        this.logger.warn(
          `Failed to remove review ${reviewId} from queue: ${this.formatError(error)}`,
        );
      }

      this.logger.log(`Review ${reviewId} was QUEUED — marked STOPPED immediately`);
      return { id: reviewId, status: ReviewStatus.STOPPED };
    }

    // PROCESSING — set STOPPING and let the worker handle it.
    // Use a conditional updateMany so the write only applies if the
    // status is still PROCESSING.  This closes the race window between
    // the initial read above and this write: if the worker has already
    // moved the review to a terminal state, the update is a no-op and
    // we report the conflict to the caller.
    const result = await this.prisma.review.updateMany({
      where: { id: reviewId, status: ReviewStatus.PROCESSING },
      data: {
        status: ReviewStatus.STOPPING,
        cancelRequested: true,
        currentStage: ReviewStage.STOPPING,
      },
    });

    if (result.count === 0) {
      throw new ConflictException(
        `Review "${reviewId}" status changed concurrently — could not transition to STOPPING.`,
      );
    }

    this.logger.log(`Review ${reviewId} cancellation requested — marked STOPPING`);
    return { id: reviewId, status: ReviewStatus.STOPPING };
  }

  // ── Private helpers ──────────────────────────────────────────────────

  /**
   * Upsert a `Repository` row, de-duplicated by `githubRepositoryId`.
   *
   * The GitHub PR metadata does not include the repository's numeric ID,
   * so we look up by `fullName` first. If found, we update owner/name
   * (they may have changed via a rename). If not, we create with a
   * placeholder `githubRepositoryId` derived from the PR's `githubId`
   * namespace — a proper repo fetch can be added later.
   */
  private async upsertRepository(
    owner: string,
    repo: string,
    prMetadata: PullRequestMetadata,
  ) {
    const fullName = `${owner}/${repo}`;
    const htmlUrl = prMetadata.htmlUrl.replace(
      `/pull/${prMetadata.number}`,
      '',
    );

    // Use the PR's githubId as a fallback repository ID if we don't have
    // the real one yet. This is a placeholder — a dedicated repo fetch
    // can replace it later.
    const githubRepositoryId = BigInt(prMetadata.githubId);

    return this.prisma.repository.upsert({
      where: { fullName },
      update: { owner, name: repo },
      create: {
        githubRepositoryId,
        owner,
        name: repo,
        fullName,
        htmlUrl,
      },
    });
  }

  /**
   * Upsert a `PullRequest` row, de-duplicated by `repositoryId + number`.
   */
  private async upsertPullRequest(
    repositoryId: string,
    meta: PullRequestMetadata,
  ) {
    const githubPullRequestId = BigInt(meta.githubId);

    const state = meta.state === 'open' ? 'OPEN' : 'CLOSED';

    return this.prisma.pullRequest.upsert({
      where: {
        repositoryId_number: {
          repositoryId,
          number: meta.number,
        },
      },
      update: {
        title: meta.title,
        description: meta.description || null,
        htmlUrl: meta.htmlUrl,
        baseBranch: meta.baseBranch,
        headBranch: meta.headBranch,
        baseSha: meta.baseSha,
        headSha: meta.headSha,
        state,
        author: meta.author,
      },
      create: {
        githubPullRequestId,
        repositoryId,
        number: meta.number,
        title: meta.title,
        description: meta.description || null,
        htmlUrl: meta.htmlUrl,
        baseBranch: meta.baseBranch,
        headBranch: meta.headBranch,
        baseSha: meta.baseSha,
        headSha: meta.headSha,
        state,
        author: meta.author,
      },
    });
  }

  /**
   * Look for an existing review on the given pull request that is
   * QUEUED or PROCESSING for the same `headSha`.
   *
   * This prevents duplicate active reviews when a user submits the
   * same PR URL multiple times before the worker finishes.
   */
  private async findActiveReview(pullRequestId: string, headSha: string) {
    return this.prisma.review.findFirst({
      where: {
        pullRequestId,
        reviewedHeadSha: headSha,
        status: {
          in: [ReviewStatus.QUEUED, ReviewStatus.PROCESSING],
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Enqueue a `{ reviewId }` job in the BullMQ review queue.
   *
   * If the queue add fails, the review is marked `FAILED` so the client
   * can retry. The error is logged but not re-thrown — the review row
   * already exists in the database and its status reflects the failure.
   */
  private async enqueueReview(
    reviewId: string,
    owner: string,
    repo: string,
    pullNumber: number,
  ): Promise<void> {
    const payload: ReviewJobPayload = { reviewId };

    try {
      // Use the reviewId as the BullMQ jobId so the job can be
      // removed from the queue by ID when the review is cancelled
      // while still QUEUED.  This also deduplicates — BullMQ will
      // not add a second job with the same jobId.
      await this.reviewQueue.add('review', payload, {
        ...REVIEW_QUEUE_JOB_OPTIONS,
        jobId: reviewId,
      });
      this.logger.debug(
        `Enqueued review job ${reviewId} for ${owner}/${repo}#${pullNumber}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to enqueue review ${reviewId}: ${this.formatError(error)}`,
      );

      await this.prisma.review.update({
        where: { id: reviewId },
        data: {
          status: ReviewStatus.FAILED,
          failureReason: `Queue enqueue failed: ${this.formatError(error)}`,
        },
      });
    }
  }

  /**
   * Map a Prisma `Review` row + relations to the API `ReviewResult`.
   */
  private toReviewResult(
    review: { id: string; status: string },
    pullRequest: { title: string; number: number; htmlUrl: string },
    repo: { fullName: string },
  ): ReviewResult {
    return {
      id: review.id,
      status: review.status as ReviewStatus,
      pullRequest: {
        title: pullRequest.title,
        number: pullRequest.number,
        repository: repo.fullName,
        url: pullRequest.htmlUrl,
      },
    };
  }

  /**
   * Safely extract a message from an unknown error.
   */
  private formatError(error: unknown): string {
    if (error instanceof Error) return error.message;
    return String(error);
  }
}
