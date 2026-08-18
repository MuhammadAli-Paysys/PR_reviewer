/**
 * Authentication strategy used by the GitHub API client.
 *
 * - `PAT`  — Personal Access Token (development / first version).
 * - `APP`  — GitHub App installation token (production / future).
 *
 * The strategy is resolved from configuration. The high-level
 * `GithubService` is agnostic to which strategy is active — it only
 * receives a ready-to-use `Authorization` header value from the config
 * service.
 */
export type GithubAuthStrategy = 'PAT' | 'APP';

/**
 * Resolved GitHub configuration consumed by the API client.
 */
export interface GithubConfig {
  /** Base URL for the REST API (default: https://api.github.com). */
  apiUrl: string;

  /** Value for the `Authorization` header (e.g. `Bearer <token>`). */
  authorizationHeader: string;

  /** Strategy that produced the token, for logging/diagnostics. */
  authStrategy: GithubAuthStrategy;

  /** Number of pages to fetch at most when paginating (safety cap). */
  maxPages: number;

  /** Items per page when listing resources. */
  perPage: number;
}
