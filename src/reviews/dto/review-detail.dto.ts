import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ReviewStatus } from '../enums/review-status.enum.js';
import { RiskLevel } from '../../../generated/prisma/client.js';
import { ReviewPullRequestDto } from './review-pull-request.dto.js';
import { ReviewFindingDto } from './review-finding.dto.js';
import { ReviewUsageDto } from './review-usage.dto.js';

/**
 * Response DTO for `GET /reviews/:id`.
 *
 * Contains the full review detail including pull-request context,
 * findings (only when the review is COMPLETED), and usage metrics.
 *
 * For reviews that are still QUEUED or PROCESSING, `findings` and
 * `usage` are `null` and `summary` / `riskLevel` may also be `null`.
 */
export class ReviewDetailDto {
  @IsString()
  id!: string;

  @IsEnum(ReviewStatus)
  status!: ReviewStatus;

  @IsOptional()
  @IsEnum(RiskLevel)
  riskLevel?: RiskLevel | null;

  @IsOptional()
  @IsString()
  summary?: string | null;

  @IsDateString()
  createdAt!: string;

  @IsOptional()
  @IsDateString()
  startedAt?: string | null;

  @IsOptional()
  @IsDateString()
  completedAt?: string | null;

  @ValidateNested()
  @Type(() => ReviewPullRequestDto)
  pullRequest!: ReviewPullRequestDto;

  /** Findings — only populated when status is COMPLETED. */
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => ReviewFindingDto)
  findings?: ReviewFindingDto[] | null;

  /** Usage metrics — only populated when status is COMPLETED. */
  @IsOptional()
  @ValidateNested()
  @Type(() => ReviewUsageDto)
  usage?: ReviewUsageDto | null;
}
