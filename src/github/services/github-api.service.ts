import { Injectable, Logger } from '@nestjs/common';
import { GithubConfigService } from './github-config.service';
import {
  GithubApiErrorResponse,
  GithubApiFileDiffResponse,
  GithubApiPullRequestResponse,
} from '../interfaces/github-api-responses.interface';
import {
  GithubApiException,
  GithubRateLimitExceededException,
  GithubResourceNotFoundException,
} from '../github.exceptions';

/**
 * Low-level GitHub REST API client.
 *
 * Responsibilities:
 *  - Build authenticated requests to `https://api.github.com`.
 *  - Execute HTTP calls via `fetch`.
 *  - Map HTTP status codes to application-level exceptions.
 *  - Handle pagination via the `Link` header.
 *
 * This service returns **raw** GitHub API response shapes. The high-level
 * `GithubService` is responsible for mapping them to domain interfaces.
 *
 * It is the only class in the entire application that talks to GitHub's
 * network endpoint, making it the single mock point for unit tests.
 */
@Injectable()
export class GithubApiService {
  private readonly logger = new Logger(GithubApiService.name);

  constructor(private readonly configService: GithubConfigService) {}

  // ─── Pull Request ─────────────────────────────────────────────────────

  /**
   * GET /repos/{owner}/{repo}/pulls/{pullNumber}
   *
   * @throws {GithubResourceNotFoundException} repo or PR does not exist.
   * @throws {GithubRateLimitExceededException} rate limit exceeded.
   * @throws {GithubApiException} unexpected GitHub error.
   */
  async getPullRequest(
    owner: string,
    repo: string,
    pullNumber: number,
  ): Promise<GithubApiPullRequestResponse> {
    const path = `/repos/${owner}/${repo}/pulls/${pullNumber}`;
    return this.request<GithubApiPullRequestResponse>(path);
  }

  // ─── Pull Request Files ───────────────────────────────────────────────

  /**
   * GET /repos/{owner}/{repo}/pulls/{pullNumber}/files
   *
   * Automatically follows pagination via the `Link` header until all
   * changed files are collected or the configured page cap is reached.
   *
   * @returns an array of raw file-diff objects.
   */
  async getPullRequestFiles(
    owner: string,
    repo: string,
    pullNumber: number,
  ): Promise<GithubApiFileDiffResponse[]> {
    const config = this.configService.getConfig();
    const allFiles: GithubApiFileDiffResponse[] = [];

    let url: string | null = `/repos/${owner}/${repo}/pulls/${pullNumber}/files?per_page=${config.perPage}`;
    let pageCount = 0;

    while (url && pageCount < config.maxPages) {
      const { data, nextUrl } = await this.requestWithPagination<
        GithubApiFileDiffResponse[]
      >(url);
      allFiles.push(...data);
      url = nextUrl;
      pageCount++;
    }

    if (url) {
      this.logger.warn(
        `Reached max page cap (${config.maxPages}) while fetching files for ${owner}/${repo}#${pullNumber}. ` +
          `Some files may not have been retrieved.`,
      );
    }

    return allFiles;
  }

  // ─── Core HTTP helpers ────────────────────────────────────────────────

  /**
   * Execute a GET request and return the parsed JSON body.
   */
  private async request<T>(path: string): Promise<T> {
    const config = this.configService.getConfig();
    const url = `${config.apiUrl}${path}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: this.buildHeaders(),
    });

    await this.handleError(response, path);

    return (await response.json()) as T;
  }

  /**
   * Execute a GET request and return both the parsed body and the next
   * page URL extracted from the `Link` header.
   */
  private async requestWithPagination<T>(
    path: string,
  ): Promise<{ data: T; nextUrl: string | null }> {
    const config = this.configService.getConfig();
    const url = path.startsWith('http') ? path : `${config.apiUrl}${path}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: this.buildHeaders(),
    });

    await this.handleError(response, path);

    const data = (await response.json()) as T;
    const nextUrl = this.parseNextLinkHeader(
      response.headers.get('link') ?? '',
    );

    return { data, nextUrl };
  }

  private buildHeaders(): Record<string, string> {
    const config = this.configService.getConfig();
    return {
      Authorization: config.authorizationHeader,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'pr-reviewer',
    };
  }

  // ─── Error mapping ────────────────────────────────────────────────────

  /**
   * Map a GitHub HTTP response to an application-level exception.
   *
   *  404 → ResourceNotFound (repo or PR missing / inaccessible)
   *  403 → RateLimitExceeded if rate-limited, otherwise generic API error
   *  429 → RateLimitExceeded
   *  5xx → Generic API error (transient GitHub outage)
   *  other 4xx → Generic API error
   */
  private async handleError(response: Response, path: string): Promise<void> {
    if (response.ok) return;

    let errorBody: GithubApiErrorResponse | null = null;
    try {
      errorBody = (await response.json()) as GithubApiErrorResponse;
    } catch {
      // Response body is not JSON — fall through with null.
    }

    const message = errorBody?.message ?? `Request to ${path} failed.`;

    switch (response.status) {
      case 404:
        throw new GithubResourceNotFoundException('resource', path);

      case 403:
      case 429: {
        // GitHub signals rate limits via 403/429 + the
        // `x-ratelimit-remaining: 0` header.
        const remaining = response.headers.get('x-ratelimit-remaining');
        const resetHeader = response.headers.get('x-ratelimit-reset');

        if (remaining === '0' || response.status === 429) {
          const resetAt = resetHeader
            ? parseInt(resetHeader, 10)
            : undefined;
          throw new GithubRateLimitExceededException(
            `GitHub API rate limit exceeded. Resets at ${
              resetAt ? new Date(resetAt * 1000).toISOString() : 'unknown'
            }.`,
            resetAt,
          );
        }
        throw new GithubApiException(message, response.status);
      }

      default:
        if (response.status >= 500) {
          throw new GithubApiException(
            `GitHub server error: ${message}`,
            response.status,
          );
        }
        throw new GithubApiException(message, response.status);
    }
  }

  // ─── Pagination ───────────────────────────────────────────────────────

  /**
   * Parse the GitHub `Link` header and extract the `rel="next"` URL.
   *
   * Example header:
   *   <https://api.github.com/...?page=2>; rel="next",
   *   <https://api.github.com/...?page=5>; rel="last"
   *
   * @returns the next-page URL or `null` if there is no next page.
   */
  private parseNextLinkHeader(linkHeader: string): string | null {
    if (!linkHeader) return null;

    const links = linkHeader.split(',');
    for (const link of links) {
      const match = link.match(/<([^>]+)>;\s*rel="next"/);
      if (match) return match[1];
    }
    return null;
  }
}
