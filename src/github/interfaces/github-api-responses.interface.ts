/**
 * Raw shape of a GitHub REST API pull-request response.
 *
 * Only the fields we actually consume are listed — everything else is
 * ignored. This interface lives **inside** the GitHub module and is never
 * imported by the rest of the application.
 */
export interface GithubApiPullRequestResponse {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  html_url: string;
  user: {
    login: string;
  } | null;
  base: {
    ref: string;
    sha: string;
  };
  head: {
    ref: string;
    sha: string;
  };
}

/**
 * Raw shape of a single item in the GitHub REST API
 * "list files for a pull request" response.
 */
export interface GithubApiFileDiffResponse {
  filename: string;
  status: 'added' | 'removed' | 'modified' | 'renamed' | 'changed';
  additions: number;
  deletions: number;
  changes: number;
  patch: string | null;
}

/**
 * Minimal representation of a GitHub API error response body.
 */
export interface GithubApiErrorResponse {
  message: string;
  documentation_url?: string;
  errors?: Array<{ resource: string; code: string; field: string }>;
}
