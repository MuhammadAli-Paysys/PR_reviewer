import { Injectable, Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { REVIEW_QUEUE_NAME } from '../review-queue/review-queue.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { GithubService } from '../github/services/github.service.js';
import { DiffProcessorService } from '../diff/services/diff-processor.service.js';
import { AIReviewService } from '../ai/services/ai-review.service.js';
import { ReviewValidationService } from '../reviews/services/review-validation.service.js';
import { ReviewProgressService } from '../reviews/services/review-progress.service.js';
import { ReviewCancellationService } from '../reviews/services/review-cancellation.service.js';
import { ReviewStatus } from '../reviews/enums/review-status.enum.js';
import {
  ReviewStage,
  STAGE_PROGRESS,
  analyzingProgress,
} from '../reviews/enums/review-stage.enum.js';
import { ReviewCancelledException } from './review-cancelled.exception.js';
import { CommentSeverity, CommentCategory } from '../../generated/prisma/client.js';
import type { ReviewJobPayload } from '../review-queue/interfaces/review-job-payload.interface.js';
import type { PullRequestMetadata } from '../github/interfaces/pull-request-metadata.interface.js';
import type { PullRequestFileDiff } from '../github/interfaces/pull-request-file-diff.interface.js';
import type { ReviewChunk } from '../diff/interfaces/review-chunk.interface.js';
import type { AIFinding } from '../ai/interfaces/ai-finding.interface.js';
import type { AIReviewInput } from '../ai/interfaces/ai-review-input.interface.js';
import type { AIReviewResult } from '../ai/interfaces/ai-review-response.interface.js';
import type { ReviewFinding } from '../reviews/interfaces/review-finding.interface.js';
import type { AggregatedUsage } from './interfaces/aggregated-usage.interface.js';
import {
  SEVERITY_TO_DB,
  CATEGORY_TO_DB,
  calculateRiskLevel,
} from './review-processor-mappings.js';
import {
  GithubResourceNotFoundException,
  GithubRateLimitExceededException,
  GithubApiException,
} from '../github/github.exceptions.js';
import {
  AIReviewError,
  AIProviderError,
} from '../ai/ai.errors.js';

/**
 * BullMQ processor that orchestrates the full AI pull-request review
 * pipeline.
 *
 * The processor is intentionally thin — it **orchestrates** existing
 * services rather than containing business logic:
 *
 *  1.  Load `Review` + `PullRequest` + `Repository` from PostgreSQL.
 *  2.  Verify the review is still eligible (status = QUEUED).
 *  3.  Set status → `PROCESSING`.
 *  4.  Fetch current PR metadata from GitHub.
 *  5.  Compare PR `headSha` with `Review.reviewedHeadSha` (stale check).
 *  6.  Fetch all changed files from GitHub.
 *  7.  Pass files through `DiffProcessorService` → `ReviewChunk[]`.
 *  8.  Send each chunk to `AIReviewService`.
 *  9.  Aggregate candidate findings + token usage.
 *  10. Pass findings through `ReviewValidationService`.
 *  11. Generate an overall review summary.
 *  12. Store accepted `ReviewComment` rows.
 *  13. Store `ReviewUsage` (tokens, model, duration).
 *  14. Calculate overall `RiskLevel`.
 *  15. Set status → `COMPLETED`.
 *
 * On failure the review is marked `FAILED` with a `failureReason` and
 * the error is re-thrown so BullMQ can apply its retry/backoff policy.
 *
 * The queue payload is intentionally minimal (`{ reviewId }`) — all
 * heavy data is loaded from the database at processing time.  This keeps
 * the Redis payload small and avoids serialising large PR diffs through
 * the queue.
 */
@Injectable()
@Processor(REVIEW_QUEUE_NAME, {
  concurrency: Number(process.env['REVIEW_WORKER_CONCURRENCY'] ?? 1),
})
export class ReviewProcessorService extends WorkerHost {
  private readonly logger = new Logger(ReviewProcessorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly githubService: GithubService,
    private readonly diffProcessor: DiffProcessorService,
    private readonly aiReviewService: AIReviewService,
    private readonly validationService: ReviewValidationService,
    private readonly progressService: ReviewProgressService,
    private readonly cancellationService: ReviewCancellationService,
  ) {
    super();
  }

  /**
   * BullMQ worker entry point — called automatically when a job is
   * picked up from the `pull-request-review` queue.
   *
   * Delegates to {@link process} for the actual pipeline.
   */
  async handle(job: Job<ReviewJobPayload>): Promise<void> {
    await this.process(job);
  }

  /**
   * Process a single review job.
   *
   * @param job  BullMQ job with payload `{ reviewId }`.
   */
  async process(job: Job<ReviewJobPayload>): Promise<void> {
    const { reviewId } = job.data;
    this.logger.log(`Processing review ${reviewId} (attempt ${job.attemptsMade + 1})`);

    // ── 1. Load Review + PullRequest + Repository ─────────────────────
    const review = await this.prisma.review.findUnique({
      where: { id: reviewId },
      include: {
        pullRequest: {
          include: {
            repository: true,
          },
        },
      },
    });

    if (!review) {
      this.logger.warn(`Review ${reviewId} not found — skipping`);
      return;
    }

    if (!review.pullRequest || !review.pullRequest.repository) {
      this.logger.error(`Review ${reviewId} is missing PR or repository data`);
      await this.markFailed(reviewId, 'Review is missing PullRequest or Repository data');
      return;
    }

    // ── 2. Verify eligibility ────────────────────────────────────────
    if (review.status !== ReviewStatus.QUEUED) {
      this.logger.log(
        `Review ${reviewId} has status "${review.status}" — skipping (idempotent)`,
      );
      return;
    }

    // ── Cancellation checkpoint: before starting ─────────────────────
    await this.cancellationService.throwIfCancellationRequested(reviewId);

    // ── 3. Set status → PROCESSING ───────────────────────────────────
    await this.prisma.review.update({
      where: { id: reviewId },
      data: {
        status: ReviewStatus.PROCESSING,
        startedAt: review.startedAt ?? new Date(),
      },
    });

    // ── Progress: INITIALIZING (5%) ──────────────────────────────────
    await this.progressService.report(
      reviewId,
      ReviewStage.INITIALIZING,
      'Starting review…',
      STAGE_PROGRESS[ReviewStage.INITIALIZING],
    );

    const startTime = Date.now();

    try {
      const { pullRequest } = review;
      const repository = pullRequest.repository;
      const owner = repository.owner;
      const repoName = repository.name;
      const prNumber = pullRequest.number;

      // ── Cancellation checkpoint: before GitHub calls ──────────────
      await this.cancellationService.throwIfCancellationRequested(reviewId);

      // ── 4. Fetch current PR metadata from GitHub ──────────────────
      // ── Progress: FETCHING_PULL_REQUEST (10%) ─────────────────────
      await this.progressService.report(
        reviewId,
        ReviewStage.FETCHING_PULL_REQUEST,
        'Fetching pull request metadata…',
        STAGE_PROGRESS[ReviewStage.FETCHING_PULL_REQUEST],
      );

      const prMetadata = await this.githubService.getPullRequestMetadata(
        owner,
        repoName,
        prNumber,
      );

      // ── 5. Stale-head-SHA check ───────────────────────────────────
      if (
        review.reviewedHeadSha &&
        prMetadata.headSha !== review.reviewedHeadSha
      ) {
        await this.handleStaleReview(reviewId, review.reviewedHeadSha, prMetadata.headSha);
        return;
      }

      // ── Cancellation checkpoint: before fetching files ────────────
      await this.cancellationService.throwIfCancellationRequested(reviewId);

      // ── 6. Fetch all changed files from GitHub ────────────────────
      // ── Progress: FETCHING_FILES (20%) ────────────────────────────
      await this.progressService.report(
        reviewId,
        ReviewStage.FETCHING_FILES,
        'Fetching changed files…',
        STAGE_PROGRESS[ReviewStage.FETCHING_FILES],
      );

      const files = await this.githubService.getPullRequestFiles(
        owner,
        repoName,
        prNumber,
      );

      // ── Cancellation checkpoint: before diff processing ───────────
      await this.cancellationService.throwIfCancellationRequested(reviewId);

      // ── 7. DiffProcessorService → ReviewChunk[] ───────────────────
      // ── Progress: PROCESSING_DIFF (30%) ───────────────────────────
      await this.progressService.report(
        reviewId,
        ReviewStage.PROCESSING_DIFF,
        `Processing diff (${files.length} files)…`,
        STAGE_PROGRESS[ReviewStage.PROCESSING_DIFF],
      );

      const chunks = this.diffProcessor.process(files);

      if (chunks.length === 0) {
        this.logger.log(`No reviewable chunks for review ${reviewId}`);
        await this.completeReview(reviewId, [], startTime, {
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          model: 'none',
          processingDurationMs: Date.now() - startTime,
        }, 'No reviewable changes found.');
        return;
      }

      // ── Cancellation checkpoint: before AI analysis ───────────────
      await this.cancellationService.throwIfCancellationRequested(reviewId);

      // ── 8 + 9. Send chunks to AI + aggregate findings ─────────────
      // ── Progress: ANALYZING (35–75%, dynamic) ─────────────────────
      await this.progressService.report(
        reviewId,
        ReviewStage.ANALYZING,
        `Analyzing ${chunks.length} chunk(s) with AI…`,
        STAGE_PROGRESS[ReviewStage.ANALYZING],
        { totalChunks: chunks.length },
      );

      const { findings, usage } = await this.reviewChunks(
        reviewId,
        chunks,
        owner,
        repoName,
        prMetadata,
      );

      // ── Cancellation checkpoint: before validation ────────────────
      await this.cancellationService.throwIfCancellationRequested(reviewId);

      // ── 10. Pass through ReviewValidationService ───────────────────
      // ── Progress: VALIDATING (80%) ────────────────────────────────
      await this.progressService.report(
        reviewId,
        ReviewStage.VALIDATING,
        'Validating findings…',
        STAGE_PROGRESS[ReviewStage.VALIDATING],
      );

      const changedLinesMap = this.buildChangedLinesMap(chunks);
      const { accepted } = this.validationService.validate(
        findings,
        changedLinesMap,
      );

      // ── Cancellation checkpoint: before summary ───────────────────
      await this.cancellationService.throwIfCancellationRequested(reviewId);

      // ── 11. Generate summary ──────────────────────────────────────
      // ── Progress: GENERATING_SUMMARY (88%) ────────────────────────
      await this.progressService.report(
        reviewId,
        ReviewStage.GENERATING_SUMMARY,
        'Generating review summary…',
        STAGE_PROGRESS[ReviewStage.GENERATING_SUMMARY],
      );

      const summary = this.generateSummary(accepted);

      // ── Cancellation checkpoint: before saving ────────────────────
      await this.cancellationService.throwIfCancellationRequested(reviewId);

      // ── 12. Store ReviewComments ──────────────────────────────────
      // ── Progress: SAVING_RESULTS (94%) ────────────────────────────
      await this.progressService.report(
        reviewId,
        ReviewStage.SAVING_RESULTS,
        'Saving review results…',
        STAGE_PROGRESS[ReviewStage.SAVING_RESULTS],
      );

      await this.storeComments(reviewId, accepted);

      // ── 13 + 14 + 15. Store usage, risk level, complete ───────────
      await this.completeReview(reviewId, accepted, startTime, usage, summary);

      // ── Progress: COMPLETED (100%) ────────────────────────────────
      await this.progressService.report(
        reviewId,
        ReviewStage.COMPLETED,
        `Review completed: ${accepted.length} finding(s).`,
        STAGE_PROGRESS[ReviewStage.COMPLETED],
      );

      this.logger.log(
        `Review ${reviewId} completed: ${accepted.length} findings, risk=${calculateRiskLevel(accepted.map((f) => f.severity))}`,
      );
    } catch (error) {
      // ── Cooperative cancellation: mark STOPPED, do NOT re-throw ──
      if (error instanceof ReviewCancelledException) {
        this.logger.log(`Review ${reviewId} was cancelled by the user`);

        await this.prisma.review.update({
          where: { id: reviewId },
          data: {
            status: ReviewStatus.STOPPED,
            completedAt: new Date(),
          },
        });

        try {
          await this.progressService.report(
            reviewId,
            ReviewStage.STOPPED,
            'Review was cancelled.',
            STAGE_PROGRESS[ReviewStage.STOPPED],
          );
        } catch (reportError) {
          this.logger.warn(
            `Failed to report STOPPED progress for review ${reviewId}: ${reportError}`,
          );
        }

        // Do NOT re-throw — BullMQ should not retry a cancelled review.
        return;
      }

      const reason = this.formatError(error);
      this.logger.error(`Review ${reviewId} failed: ${reason}`);

      await this.markFailed(reviewId, reason);

      // Re-throw so BullMQ can retry with exponential backoff.
      throw error;
    }
  }

  // ── Private helpers ──────────────────────────────────────────────────

  /**
   * Send each chunk to the AI reviewer and aggregate results.
   *
   * If a single chunk fails with a *partial* AI error (malformed
   * response), the error is logged and that chunk is skipped — the
   * remaining chunks are still reviewed.  If the provider itself is
   * unreachable (AIProviderError), the error propagates immediately
   * because there is no point retrying individual chunks when the
   * upstream is down.
   *
   * A cancellation checkpoint is checked before each chunk, and an
   * `AbortController` is set up so that if cancellation is requested
   * mid-chunk, the in-flight LLM fetch is aborted.
   *
   * Progress is reported dynamically: 35% + (processed/total × 40%).
   */
  private async reviewChunks(
    reviewId: string,
    chunks: ReviewChunk[],
    owner: string,
    repoName: string,
    prMetadata: PullRequestMetadata,
  ): Promise<{ findings: AIFinding[]; usage: AggregatedUsage }> {
    const allFindings: AIFinding[] = [];
    let promptTokens = 0;
    let completionTokens = 0;
    let totalTokens = 0;
    let model = 'unknown';

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];

      // ── Cancellation checkpoint: before each chunk ────────────────
      await this.cancellationService.throwIfCancellationRequested(reviewId);

      // ── Set up AbortController for this chunk ─────────────────────
      // If cancellation is requested during the LLM call, the abort
      // signal fires and the fetch() is terminated.
      const abortController = new AbortController();
      const cancelCheck = this.cancellationService
        .isCancellationRequested(reviewId)
        .then((requested) => {
          if (requested) abortController.abort();
        });
      // Catch the promise to avoid unhandled rejection if the DB
      // query fails — the checkpoint at the next iteration will
      // handle it properly.
      cancelCheck.catch(() => {});

      const input: AIReviewInput = {
        repository: { owner, name: repoName },
        pullRequest: {
          number: prMetadata.number,
          title: prMetadata.title,
          description: prMetadata.description || undefined,
          baseBranch: prMetadata.baseBranch,
          headBranch: prMetadata.headBranch,
        },
        chunk: {
          filePath: chunk.filePath,
          language: chunk.language,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          changedLines: chunk.changedLines,
          diff: chunk.diff,
        },
      };

      let result: AIReviewResult;
      try {
        result = await this.aiReviewService.review(input, {
          signal: abortController.signal,
        });
      } catch (err) {
        // If the abort was triggered, propagate as cancellation.
        if (abortController.signal.aborted) {
          throw new ReviewCancelledException(reviewId);
        }

        // Partial failure: malformed response for this chunk.
        // Log and skip — other chunks may still succeed.  A single
        // malformed chunk should not fail the entire review.
        //
        // AIProviderError (timeout, API failure, rate limit) is NOT
        // skipped — it propagates immediately so BullMQ can retry the
        // whole job.  There is no point skipping individual chunks when
        // the upstream provider is down.
        if (err instanceof AIReviewError && !(err instanceof AIProviderError)) {
          this.logger.warn(
            `Skipping chunk ${chunk.filePath}:${chunk.startLine}-${chunk.endLine} (malformed response): ${err.message}`,
          );
          continue;
        }
        // AIProviderError or unexpected non-AI error — propagate for retry.
        throw err;
      }

      allFindings.push(...result.findings);
      promptTokens += result.usage.promptTokens;
      completionTokens += result.usage.completionTokens;
      totalTokens += result.usage.totalTokens;
      model = result.model;

      // ── Progress: dynamic ANALYZING (35–75%) ─────────────────────
      const chunkProgress = analyzingProgress(i + 1, chunks.length);
      await this.progressService.report(
        reviewId,
        ReviewStage.ANALYZING,
        `Analyzed chunk ${i + 1}/${chunks.length}: ${chunk.filePath}`,
        chunkProgress,
        { chunkIndex: i + 1, totalChunks: chunks.length },
      );
    }

    return {
      findings: allFindings,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
        model,
        processingDurationMs: 0, // set by caller
      },
    };
  }

  /**
   * Build a `Map<filePath, Set<line>>` from review chunks for the
   * validation service.
   */
  private buildChangedLinesMap(
    chunks: ReviewChunk[],
  ): Map<string, Set<number>> {
    const map = new Map<string, Set<number>>();
    for (const chunk of chunks) {
      let set = map.get(chunk.filePath);
      if (!set) {
        set = new Set<number>();
        map.set(chunk.filePath, set);
      }
      for (const line of chunk.changedLines) {
        set.add(line);
      }
    }
    return map;
  }

  /**
   * Generate a human-readable summary of the review.
   */
  private generateSummary(findings: ReviewFinding[]): string {
    if (findings.length === 0) {
      return 'No issues found. The pull request looks good.';
    }

    const bySeverity = new Map<string, number>();
    for (const f of findings) {
      bySeverity.set(f.severity, (bySeverity.get(f.severity) ?? 0) + 1);
    }

    const parts: string[] = [];
    for (const sev of ['critical', 'high', 'medium', 'low']) {
      const count = bySeverity.get(sev);
      if (count) {
        parts.push(`${count} ${sev}`);
      }
    }

    return `Found ${findings.length} issue(s): ${parts.join(', ')}.`;
  }

  /**
   * Store accepted findings as `ReviewComment` rows.
   */
  private async storeComments(
    reviewId: string,
    findings: ReviewFinding[],
  ): Promise<void> {
    if (findings.length === 0) return;

    await this.prisma.reviewComment.createMany({
      data: findings.map((f) => ({
        reviewId,
        filePath: f.filePath,
        line: f.line,
        severity: SEVERITY_TO_DB[f.severity] ?? CommentSeverity.INFO,
        category: CATEGORY_TO_DB[f.category] ?? CommentCategory.OTHER,
        title: f.title,
        description: f.description,
        suggestion: f.suggestion,
        confidence: f.confidence,
      })),
    });
  }

  /**
   * Mark the review as COMPLETED with summary, risk level, and usage.
   */
  private async completeReview(
    reviewId: string,
    findings: ReviewFinding[],
    startTime: number,
    usage: AggregatedUsage,
    summary: string,
  ): Promise<void> {
    const riskLevel = calculateRiskLevel(findings.map((f) => f.severity));
    const durationMs = Date.now() - startTime;

    await this.prisma.$transaction([
      this.prisma.review.update({
        where: { id: reviewId },
        data: {
          status: ReviewStatus.COMPLETED,
          riskLevel,
          summary,
          completedAt: new Date(),
        },
      }),
      this.prisma.reviewUsage.upsert({
        where: { reviewId },
        update: {
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          totalTokens: usage.totalTokens,
          model: usage.model,
          processingDuration: durationMs,
          estimatedCost: this.estimateCost(usage),
        },
        create: {
          reviewId,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          totalTokens: usage.totalTokens,
          model: usage.model,
          processingDuration: durationMs,
          estimatedCost: this.estimateCost(usage),
        },
      }),
    ]);
  }

  /**
   * Handle a stale review where the PR head SHA has changed since the
   * review was queued.
   *
   * The review is marked `COMPLETED` with a summary explaining that the
   * PR was updated and a new review should be triggered.  This is a
   * *safe* outcome — we do not review stale code.
   */
  private async handleStaleReview(
    reviewId: string,
    originalSha: string,
    currentSha: string,
  ): Promise<void> {
    this.logger.warn(
      `Review ${reviewId} is stale: headSha changed from ${originalSha.slice(0, 7)} to ${currentSha.slice(0, 7)}`,
    );

    await this.prisma.review.update({
      where: { id: reviewId },
      data: {
        status: ReviewStatus.COMPLETED,
        summary:
          `Pull request was updated while this review was queued ` +
          `(headSha ${originalSha.slice(0, 7)} → ${currentSha.slice(0, 7)}). ` +
          `Please trigger a new review.`,
        completedAt: new Date(),
      },
    });
  }

  /**
   * Mark a review as FAILED with a failure reason.
   */
  private async markFailed(reviewId: string, reason: string): Promise<void> {
    await this.prisma.review.update({
      where: { id: reviewId },
      data: {
        status: ReviewStatus.FAILED,
        failureReason: reason,
        completedAt: new Date(),
      },
    });
  }

  /**
   * Rough cost estimate based on token counts.
   *
   * Uses a simple $0.01 per 1K tokens heuristic.  Override or replace
   * with provider-specific pricing when available.
   */
  private estimateCost(usage: AggregatedUsage): number {
    return (usage.totalTokens / 1000) * 0.01;
  }

  /**
   * Safely extract a message from an unknown error.
   */
  private formatError(error: unknown): string {
    if (error instanceof Error) return error.message;
    return String(error);
  }
}
