import { Injectable, Logger } from '@nestjs/common';
import { GithubApiService } from './github-api.service';
import { PullRequestMetadata } from '../interfaces/pull-request-metadata.interface';
import { PullRequestFileDiff } from '../interfaces/pull-request-file-diff.interface';
import { GithubApiPullRequestResponse, GithubApiFileDiffResponse } from '../interfaces/github-api-responses.interface';

/**
 * High-level GitHub service — the **only** GitHub-facing service the rest
 * of the application depends on.
 *
 * Responsibilities:
 *  - Accept domain-level inputs (owner, repo, pullNumber).
 *  - Delegate raw API calls to {@link GithubApiService}.
 *  - Map raw GitHub API responses to clean domain interfaces.
 *  - Provide a single, mockable surface for `ReviewsService` and the
 *    worker.
 *
 * What it does NOT do:
 *  - No AI logic.
 *  - No diff processing / chunking.
 *  - No URL parsing (that lives in `PullRequestUrlParserService`).
 *  - No direct `fetch` calls (delegated to `GithubApiService`).
 */
@Injectable()
export class GithubService {
  private readonly logger = new Logger(GithubService.name);

  constructor(private readonly apiService: GithubApiService) {}

  /**
   * Fetch pull request metadata and map it to the domain interface.
   *
   * @throws {GithubResourceNotFoundException} if the repo or PR is
   *         inaccessible or does not exist.
   * @throws {GithubRateLimitExceededException} if rate-limited.
   * @throws {GithubApiException} for other GitHub errors.
   */
  async getPullRequestMetadata(
    owner: string,
    repository: string,
    pullRequestNumber: number,
  ): Promise<PullRequestMetadata> {
    this.logger.debug(
      `Fetching PR metadata: ${owner}/${repository}#${pullRequestNumber}`,
    );

    const raw = await this.apiService.getPullRequest(
      owner,
      repository,
      pullRequestNumber,
    );

    return this.mapPullRequest(raw);
  }

  /**
   * Fetch all changed files for a pull request (handles pagination
   * internally via `GithubApiService`).
   *
   * @returns an array of domain-level file diffs.
   */
  async getPullRequestFiles(
    owner: string,
    repository: string,
    pullRequestNumber: number,
  ): Promise<PullRequestFileDiff[]> {
    this.logger.debug(
      `Fetching PR files: ${owner}/${repository}#${pullRequestNumber}`,
    );

    const rawFiles = await this.apiService.getPullRequestFiles(
      owner,
      repository,
      pullRequestNumber,
    );

    return rawFiles.map((f) => this.mapFileDiff(f));
  }

  // ─── Mappers ──────────────────────────────────────────────────────────

  /** Map a raw GitHub PR response to the domain `PullRequestMetadata`. */
  private mapPullRequest(
    raw: GithubApiPullRequestResponse,
  ): PullRequestMetadata {
    return {
      githubId: raw.id,
      number: raw.number,
      title: raw.title,
      description: raw.body ?? '',
      state: raw.state,
      baseBranch: raw.base.ref,
      headBranch: raw.head.ref,
      baseSha: raw.base.sha,
      headSha: raw.head.sha,
      author: raw.user?.login ?? 'unknown',
      htmlUrl: raw.html_url,
    };
  }

  /** Map a raw GitHub file-diff response to the domain `PullRequestFileDiff`. */
  private mapFileDiff(raw: GithubApiFileDiffResponse): PullRequestFileDiff {
    return {
      filename: raw.filename,
      status: raw.status,
      additions: raw.additions,
      deletions: raw.deletions,
      changes: raw.changes,
      patch: raw.patch,
    };
  }
}
