import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * The repository or pull request does not exist or the token lacks access.
 */
export class GithubResourceNotFoundException extends HttpException {
  constructor(resource: string, identifier: string) {
    super(
      {
        statusCode: HttpStatus.NOT_FOUND,
        message: `GitHub ${resource} '${identifier}' was not found or is inaccessible.`,
        error: 'GithubResourceNotFound',
      },
      HttpStatus.NOT_FOUND,
    );
  }
}

/**
 * GitHub API rate limit exceeded (primary or secondary).
 */
export class GithubRateLimitExceededException extends HttpException {
  /** Epoch seconds when the rate limit resets, if known. */
  readonly resetAt?: number;

  constructor(message: string, resetAt?: number) {
    super(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        message,
        error: 'GithubRateLimitExceeded',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
    this.resetAt = resetAt;
  }
}

/**
 * The GitHub API returned an unexpected error (5xx or unhandled 4xx).
 */
export class GithubApiException extends HttpException {
  /** Original GitHub status code. */
  readonly githubStatus: number;

  constructor(message: string, githubStatus: number) {
    super(
      {
        statusCode: HttpStatus.BAD_GATEWAY,
        message: `GitHub API error (${githubStatus}): ${message}`,
        error: 'GithubApiError',
      },
      HttpStatus.BAD_GATEWAY,
    );
    this.githubStatus = githubStatus;
  }
}
