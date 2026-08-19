/**
 * Exception thrown when a review is cancelled cooperatively.
 *
 * The worker checks `ReviewCancellationService.throwIfCancellationRequested()`
 * at each pipeline checkpoint.  When the user has set `cancelRequested = true`
 * on the `Review` row, this exception is thrown.
 *
 * The processor catches it **separately** from other errors:
 *   - The review is marked `STOPPED` (not `FAILED`).
 *   - The exception is NOT re-thrown to BullMQ (no retry).
 *   - A final progress event with stage `STOPPED` is emitted.
 *
 * This is a *cooperative* cancellation — the worker is never killed
 * mid-operation.  It only stops at well-defined checkpoint boundaries
 * where it is safe to leave the review in a consistent state.
 */
export class ReviewCancelledException extends Error {
  constructor(
    public readonly reviewId: string,
    message = 'Review was cancelled by the user.',
  ) {
    super(message);
    this.name = 'ReviewCancelledException';
  }
}
