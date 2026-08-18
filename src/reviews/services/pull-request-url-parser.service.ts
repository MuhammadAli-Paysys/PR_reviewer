import { Injectable, Logger } from '@nestjs/common';
import { ParsedPullRequestUrl } from '../interfaces/parsed-pull-request-url.interface';

/**
 * Pure, dependency-free service that parses a GitHub pull-request URL into
 * its constituent parts: `{ owner, repository, pullRequestNumber }`.
 *
 * Design rules:
 *  - Performs **no network I/O** — it only inspects the string.
 *  - Fully unit-testable without mocking any external service.
 *  - Reusable by both the manual review flow and the future GitHub App
 *    webhook flow.
 *
 * Supported format (initial scope):
 *   https://github.com/<owner>/<repo>/pull/<number>
 *
 * Rejected:
 *  - non-github hosts (gitlab, bitbucket, …)
 *  - missing /pull/<number> segment
 *  - issues URLs
 *  - non-positive or non-integer PR numbers
 *  - query strings / fragments
 *  - anything that is not a string
 */
@Injectable()
export class PullRequestUrlParserService {
  private readonly logger = new Logger(PullRequestUrlParserService.name);

  /** Only github.com is supported in the initial scope. */
  private static readonly SUPPORTED_HOST = 'github.com';

  /**
   * Parse a GitHub PR URL.
   *
   * @throws {Error} when the URL is malformed, uses an unsupported host,
   *                  or the PR number is not a positive integer.
   */
  parse(url: string): ParsedPullRequestUrl {
    if (typeof url !== 'string' || url.trim().length === 0) {
      throw new Error('pullRequestUrl must be a non-empty string.');
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url.trim());
    } catch {
      throw new Error(`'${url}' is not a valid URL.`);
    }

    // --- Protocol check ---------------------------------------------------
    if (parsedUrl.protocol !== 'https:') {
      throw new Error(
        `Unsupported protocol '${parsedUrl.protocol}'. Only 'https' is supported.`,
      );
    }

    // --- Host check -------------------------------------------------------
    if (parsedUrl.host !== PullRequestUrlParserService.SUPPORTED_HOST) {
      throw new Error(
        `Unsupported host '${parsedUrl.host}'. Only '${PullRequestUrlParserService.SUPPORTED_HOST}' is supported.`,
      );
    }

    // --- Reject query strings and fragments -------------------------------
    if (parsedUrl.search) {
      throw new Error(
        `Query parameters are not allowed in the pull request URL.`,
      );
    }
    if (parsedUrl.hash) {
      throw new Error(`Fragments are not allowed in the pull request URL.`);
    }

    // --- Path segments ----------------------------------------------------
    // Expected: /<owner>/<repo>/pull/<number>
    const segments = parsedUrl.pathname.split('/').filter((s) => s.length > 0);

    if (segments.length !== 4) {
      throw new Error(
        `URL path must be '/owner/repository/pull/{number}', got '/${segments.join('/')}'.`,
      );
    }

    const [owner, repository, pullSegment, numberSegment] = segments;

    if (pullSegment !== 'pull') {
      throw new Error(
        `URL must reference a pull request ('pull'), got '${pullSegment}'.`,
      );
    }

    // --- PR number --------------------------------------------------------
    const pullRequestNumber = this.parsePullRequestNumber(numberSegment);

    const result: ParsedPullRequestUrl = {
      owner,
      repository,
      pullRequestNumber,
    };

    this.logger.debug(
      `Parsed PR URL → owner=${owner}, repository=${repository}, pullRequestNumber=${pullRequestNumber}`,
    );

    return result;
  }

  /**
   * Convert the path segment into a positive integer.
   *
   * @throws {Error} if the value is not a valid positive integer.
   */
  private parsePullRequestNumber(value: string): number {
    // Reject anything that isn't pure digits (no decimals, no signs, no exponents).
    if (!/^\d+$/.test(value)) {
      throw new Error(
        `Pull request number must be a positive integer, got '${value}'.`,
      );
    }

    // Reject leading zeros (e.g. "007") — they are not canonical PR numbers.
    if (value.length > 1 && value.startsWith('0')) {
      throw new Error(
        `Pull request number must not have leading zeros, got '${value}'.`,
      );
    }

    const number = parseInt(value, 10);

    if (!Number.isSafeInteger(number) || number <= 0) {
      throw new Error(
        `Pull request number must be a positive integer, got '${value}'.`,
      );
    }

    return number;
  }
}
