import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ReviewStatus } from '../enums/review-status.enum.js';
import { RiskLevel } from '../../../generated/prisma/client.js';
import { ReviewPullRequestDto } from './review-pull-request.dto.js';

/**
 * A single review item in the `GET /reviews` list response.
 *
 * This is a **summary** view — it omits findings and usage to keep the
 * payload small. Use `GET /reviews/:id` for the full detail.
 */
export class ReviewSummaryDto {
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
}
