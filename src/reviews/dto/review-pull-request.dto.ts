import { IsInt, IsString } from 'class-validator';

/**
 * Pull-request context embedded in a review response.
 */
export class ReviewPullRequestDto {
  @IsInt()
  number!: number;

  @IsString()
  title!: string;

  @IsString()
  repository!: string;

  @IsString()
  url!: string;

  @IsString()
  baseBranch!: string;

  @IsString()
  headBranch!: string;
}
