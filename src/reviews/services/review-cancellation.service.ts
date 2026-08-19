import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ReviewCancelledException } from '../../review-processor/review-cancelled.exception.js';

/**
 * Service for cooperative review cancellation.
 *
 * The cancellation flow is **cooperative** (not forceful):
 *
 *   1. The API sets `Review.cancelRequested = true` via {@link requestCancellation}.
 *   2. The worker calls {@link throwIfCancellationRequested} at each
 *      pipeline checkpoint.
 *   3. If `cancelRequested` is `true`, a {@link ReviewCancelledException}
 *      is thrown.  The processor catches it and marks the review `STOPPED`.
 *
 * **Why the database flag (not Redis)?**
 *   - The worker already has Prisma access.
 *   - It is transactionally safe — the flag survives worker restarts.
 *   - It is visible in the admin UI / database for debugging.
 *   - No additional Redis coupling is needed.
 *
 * **Race condition handling:**
 *   - If the user requests cancellation *after* the review has already
 *     completed, the flag is set but the worker has already exited —
 *     no harm done.  The API endpoint checks the current status and
 *     returns 409 if the review is already in a terminal state.
 *   - If the user requests cancellation *between* two checkpoints,
 *     the worker will pick it up at the next checkpoint.
 *   - If the worker is in the middle of an LLM call when cancellation
 *     is requested, the `AbortController` signal is checked by the
 *     fetch() call and the request is aborted.
 */
@Injectable()
export class ReviewCancellationService {
  private readonly logger = new Logger(ReviewCancellationService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Check if cancellation has been requested for a review and throw
   * if so.  Called by the worker at each pipeline checkpoint.
   *
   * @param reviewId  The review being processed.
   * @throws {ReviewCancelledException} if `cancelRequested` is `true`.
   */
  async throwIfCancellationRequested(reviewId: string): Promise<void> {
    const review = await this.prisma.review.findUnique({
      where: { id: reviewId },
      select: { cancelRequested: true },
    });

    if (review?.cancelRequested) {
      this.logger.log(`Cancellation requested for review ${reviewId}`);
      throw new ReviewCancelledException(reviewId);
    }
  }

  /**
   * Check if cancellation has been requested without throwing.
   *
   * Useful for the AbortController setup where we want to check
   * before starting an LLM call.
   *
   * @param reviewId  The review being processed.
   * @returns `true` if cancellation has been requested.
   */
  async isCancellationRequested(reviewId: string): Promise<boolean> {
    const review = await this.prisma.review.findUnique({
      where: { id: reviewId },
      select: { cancelRequested: true },
    });

    return review?.cancelRequested ?? false;
  }
}
