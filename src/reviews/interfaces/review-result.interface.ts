import { ReviewStatus } from '../enums/review-status.enum.js';

/**
 * Response returned by POST /reviews after a review is accepted.
 *
 * At this stage the review is only queued — AI analysis happens
 * asynchronously, so `status` will be `QUEUED`.
 */
export interface ReviewResult {
  /** Internal review identifier (UUID). */
  id: string;

  /** Current lifecycle status of the review. */
  status: ReviewStatus;

  /** Minimal pull-request context for the client. */
  pullRequest: {
    /** PR title at the time the review was created. */
    title: string;

    /** PR number within the repository. */
    number: number;

    /** "owner/repository" slug. */
    repository: string;

    /** HTML URL of the pull request on GitHub. */
    url: string;
  };
}
