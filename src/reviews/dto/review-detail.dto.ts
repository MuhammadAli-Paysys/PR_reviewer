import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ReviewStatus } from '../enums/review-status.enum.js';
import { ReviewStage } from '../enums/review-stage.enum.js';
import { RiskLevel } from '../../../generated/prisma/client.js';
import { ReviewPullRequestDto } from './review-pull-request.dto.js';
import { ReviewFindingDto } from './review-finding.dto.js';
import { ReviewUsageDto } from './review-usage.dto.js';
import { ReviewProgressEventDto } from './review-progress-event.dto.js';

/**
 * Response DTO for `GET /reviews/:id`.
 *
 * Contains the full review detail including pull-request context,
 * findings (only when the review is COMPLETED), usage metrics, and
 * progress information (stage, progress percentage, progress events).
 *
 * For reviews that are still QUEUED or PROCESSING, `findings` and
 * `usage` are `null` and `summary` / `riskLevel` may also be `null`.
 * The `stage`, `progress`, and `progressEvents` fields provide
 * real-time progress information for the frontend UI.
 *
 * `canStop` is `true` when the review is in a state that allows
 * cancellation (QUEUED or PROCESSING).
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

  /** Current pipeline stage (null for QUEUED reviews that haven't started). */
  @IsOptional()
  @IsEnum(ReviewStage)
  stage?: ReviewStage | null;

  /** Overall progress percentage 0–100. */
  @IsInt()
  progress!: number;

  /** Whether the review can be cancelled (QUEUED or PROCESSING). */
  @IsBoolean()
  canStop!: boolean;

  /** User-facing progress events for the activity feed (most recent first). */
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => ReviewProgressEventDto)
  progressEvents?: ReviewProgressEventDto[] | null;
}
