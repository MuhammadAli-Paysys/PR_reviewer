import { Injectable, Logger } from '@nestjs/common';
import { GithubAuthStrategy, GithubConfig } from '../interfaces/github-config.interface';

/**
 * Resolves GitHub-related configuration from environment variables and
 * produces a ready-to-use {@link GithubConfig}.
 *
 * Authentication strategies:
 *
 *  1. **PAT (Personal Access Token)** — first development version.
 *     Set `GITHUB_TOKEN` to a classic or fine-grained PAT.
 *     The token is sent as `Authorization: Bearer <token>`.
 *
 *  2. **APP (GitHub App installation token)** — production / future.
 *     Set `GITHUB_AUTH_STRATEGY=APP` and provide `GITHUB_APP_TOKEN`.
 *     Later, this will be replaced by a token-exchange service that
 *     obtains short-lived installation tokens from a GitHub App's JWT.
 *
 * The high-level `GithubService` never reads env vars directly — it
 * receives a fully resolved `GithubConfig` from this service, which
 * makes it trivial to mock in tests and to swap strategies without
 * touching any calling code.
 *
 * 🔒 Credentials are never exposed to the frontend. They live only in
 *    server-side environment variables and are sent exclusively to the
 *    GitHub API over HTTPS.
 */
@Injectable()
export class GithubConfigService {
  private readonly logger = new Logger(GithubConfigService.name);
  private readonly cachedConfig: GithubConfig;

  constructor() {
    this.cachedConfig = this.resolveConfig();
  }

  /** Returns the resolved GitHub configuration. */
  getConfig(): GithubConfig {
    return this.cachedConfig;
  }

  private resolveConfig(): GithubConfig {
    const apiUrl = process.env.GITHUB_API_URL ?? 'https://api.github.com';
    const maxPages = parseInt(process.env.GITHUB_MAX_PAGES ?? '50', 10);
    const perPage = parseInt(process.env.GITHUB_PER_PAGE ?? '100', 10);

    const authStrategy: GithubAuthStrategy =
      (process.env.GITHUB_AUTH_STRATEGY as GithubAuthStrategy) ?? 'PAT';

    const authorizationHeader = this.resolveAuthorizationHeader(authStrategy);

    this.logger.log(`GitHub auth strategy: ${authStrategy}`);

    return {
      apiUrl,
      authorizationHeader,
      authStrategy,
      maxPages,
      perPage,
    };
  }

  /**
   * Resolve the `Authorization` header value based on the active strategy.
   *
   * @throws if the required token env var is missing.
   */
  private resolveAuthorizationHeader(strategy: GithubAuthStrategy): string {
    switch (strategy) {
      case 'PAT': {
        const token = process.env.GITHUB_TOKEN;
        if (!token) {
          throw new Error(
            'GITHUB_TOKEN environment variable is required when GITHUB_AUTH_STRATEGY=PAT.',
          );
        }
        return `Bearer ${token}`;
      }

      case 'APP': {
        // Future: exchange GitHub App JWT for an installation token.
        // For now we accept a pre-minted installation token via env var.
        const token = process.env.GITHUB_APP_TOKEN;
        if (!token) {
          throw new Error(
            'GITHUB_APP_TOKEN environment variable is required when GITHUB_AUTH_STRATEGY=APP.',
          );
        }
        return `token ${token}`;
      }

      default:
        throw new Error(`Unsupported GitHub auth strategy: '${strategy}'.`);
    }
  }
}
