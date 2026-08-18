/**
 * Application-level representation of a single changed file in a pull request.
 *
 * The `patch` field contains the unified diff text for the file. It may be
 * `null` when the diff is too large for GitHub to return in a single
 * response (the worker handles that case separately).
 */
export interface PullRequestFileDiff {
  /** Path to the file in the repository. */
  filename: string;

  /** Change status: 'added' | 'removed' | 'modified' | 'renamed' | 'changed'. */
  status: 'added' | 'removed' | 'modified' | 'renamed' | 'changed';

  /** Number of lines added. */
  additions: number;

  /** Number of lines deleted. */
  deletions: number;

  /** Total lines changed (additions + deletions). */
  changes: number;

  /** Unified diff patch text, or `null` when GitHub omits it. */
  patch: string | null;
}
