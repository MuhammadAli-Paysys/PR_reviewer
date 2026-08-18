/**
 * Application-level representation of a GitHub pull request.
 *
 * This is the **only** shape the rest of the application (ReviewsService,
 * worker, AI reviewer) ever sees. Raw GitHub API responses are mapped to
 * this interface inside the GitHub module so that API changes never leak
 * beyond the module boundary.
 */
export interface PullRequestMetadata {
  /** GitHub's internal node/global id for the pull request. */
  githubId: string | number;

  /** Human-readable PR number (e.g. 42). */
  number: number;

  /** PR title. */
  title: string;

  /** PR body / description (may be empty string). */
  description: string;

  /** PR state: 'open' | 'closed'. */
  state: 'open' | 'closed';

  /** Target branch the PR merges into. */
  baseBranch: string;

  /** Source branch the PR comes from. */
  headBranch: string;

  /** SHA of the base branch commit. */
  baseSha: string;

  /** SHA of the head branch commit. */
  headSha: string;

  /** GitHub login of the PR author. */
  author: string;

  /** Browser-friendly URL to the PR page. */
  htmlUrl: string;
}
