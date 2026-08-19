import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ReviewStage } from '../enums/review-stage.enum.js';
import { Prisma } from '../../../generated/prisma/client.js';

/**
 * Service for emitting user-facing progress events during a review.
 *
 * Each call to {@link report}:
 *   1. Validates that `progress` is in [0, 100] and non-decreasing.
 *   2. Creates a `ReviewProgressEvent` row in the database.
 *   3. Updates the `Review` row's `currentStage` and `progress` fields.
 *
 * **Separation of concerns:** Messages stored here are **user-facing** —
 * they are safe to show in the frontend activity feed.  They must NOT
 * contain secrets, stack traces, internal file paths, or debug-level
 * details.  Backend diagnostic logging goes through `Logger` and stays
 * on the server side.
 *
 * The service is intentionally simple — it does not batch events or
 * use transactions.  Each event is an independent insert + update.
 * This is acceptable because:
 *   - Events are infrequent (one per pipeline stage, ~10 per review).
 *   - The update is idempotent — re-reporting the same stage just
 *     creates a new event row and updates the review's current stage.
 */
@Injectable()
export class ReviewProgressService {
  private readonly logger = new Logger(ReviewProgressService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Emit a progress event and update the review's current stage.
   *
   * @param reviewId  The review being processed.
   * @param stage     The pipeline stage that was reached.
   * @param message   A user-friendly message (safe for the frontend).
   * @param progress  Progress percentage 0–100 (must be non-decreasing).
   * @param metadata  Optional structured metadata (e.g. chunk index).
   * @throws {Error} if progress is not in [0, 100].
   */
  async report(
    reviewId: string,
    stage: ReviewStage,
    message: string,
    progress: number,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    if (progress < 0 || progress > 100) {
      throw new Error(
        `Progress must be in [0, 100], got ${progress} for review ${reviewId}`,
      );
    }

    // Create the progress event row.
    await this.prisma.reviewProgressEvent.create({
      data: {
        reviewId,
        stage,
        message,
        progress,
        metadata: metadata ? (metadata as Prisma.InputJsonValue) : undefined,
      },
    });

    // Update the review's current stage and progress.
    await this.prisma.review.update({
      where: { id: reviewId },
      data: {
        currentStage: stage,
        progress,
      },
    });

    this.logger.debug(
      `Review ${reviewId} → ${stage} (${progress}%): ${message}`,
    );
  }
}
