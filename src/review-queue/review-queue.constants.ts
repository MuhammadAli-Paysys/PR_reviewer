/**
 * Name of the BullMQ queue that carries pull-request review jobs.
 *
 * Workers subscribe to this queue name to pick up pending reviews.
 */
export const REVIEW_QUEUE_NAME = 'pull-request-review';

/**
 * Default job options for review jobs.
 *
 *   attempts  — retry up to 3 times on failure
 *   backoff   — exponential delay between retries (10 s base)
 *   removeOnComplete — keep only the last 100 completed jobs in Redis
 *   removeOnFail     — keep only the last 500 failed jobs in Redis
 */
export const REVIEW_QUEUE_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 10_000,
  },
  removeOnComplete: 100,
  removeOnFail: 500,
} as const;
