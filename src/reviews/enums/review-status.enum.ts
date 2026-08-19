/**
 * Lifecycle states for a pull request review.
 *
 *   QUEUED     → review enqueued in BullMQ, waiting for a worker
 *   PROCESSING → worker is fetching files and/or running AI analysis
 *   COMPLETED  → findings persisted, review finished successfully
 *   FAILED     → an error occurred, see Review.failureReason
 *   STOPPING   → user requested cancellation; worker will stop at next checkpoint
 *   STOPPED    → review was cancelled by the user
 *
 * These values mirror the `ReviewStatus` enum in the Prisma schema
 * so the database and application layer stay in sync.
 */
export enum ReviewStatus {
  QUEUED = 'QUEUED',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  STOPPING = 'STOPPING',
  STOPPED = 'STOPPED',
}
