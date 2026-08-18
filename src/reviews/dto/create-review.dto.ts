import { IsNotEmpty, IsString, Matches } from 'class-validator';

/**
 * Regex that matches GitHub pull-request URLs.
 *
 *   https://github.com/<owner>/<repo>/pull/<number>
 *
 * - Only `github.com` host is supported (https).
 * - owner / repo segments are non-empty.
 * - PR number is a positive integer (no leading zeros beyond a single 0,
 *   which is rejected by the parser anyway).
 * - Trailing slash is optional.
 * - No query strings or fragments allowed.
 */
export const GITHUB_PR_URL_REGEX =
  /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/pull\/[1-9]\d*\/?$/;

export class CreateReviewDto {
  @IsString({ message: 'pullRequestUrl must be a string.' })
  @IsNotEmpty({ message: 'pullRequestUrl is required.' })
  @Matches(GITHUB_PR_URL_REGEX, {
    message:
      'pullRequestUrl must be a valid GitHub pull request URL, e.g. https://github.com/owner/repository/pull/42',
  })
  pullRequestUrl!: string;
}
