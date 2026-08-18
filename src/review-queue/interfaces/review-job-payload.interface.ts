/**
 * Payload sent through the BullMQ queue when a review is created.
 *
 * **Intentionally minimal.** Only the review ID is sent — the worker
 * loads everything else (PR metadata, diff, configuration) from the
 * database. This keeps Redis payloads small and avoids sending full
 * PR diffs through the queue.
 */
export interface ReviewJobPayload {
  /** UUID of the `Review` row created in the database. */
  reviewId: string;
}
