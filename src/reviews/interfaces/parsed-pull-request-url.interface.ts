/**
 * Result of parsing a valid GitHub pull request URL.
 *
 * Example:
 *   URL:  https://github.com/facebook/react/pull/123
 *   Result: { owner: 'facebook', repository: 'react', pullRequestNumber: 123 }
 */
export interface ParsedPullRequestUrl {
  /** GitHub account or organization that owns the repository. */
  owner: string;

  /** Repository name (without owner prefix). */
  repository: string;

  /** Positive integer PR number. */
  pullRequestNumber: number;
}
