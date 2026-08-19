import { IsDateString, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { ReviewStage } from '../enums/review-stage.enum.js';

/**
 * A single user-facing progress event in the review pipeline.
 *
 * Events are emitted by the worker at each pipeline stage and are
 * safe to display in the frontend activity feed.
 */
export class ReviewProgressEventDto {
  @IsString()
  id!: string;

  @IsEnum(ReviewStage)
  stage!: ReviewStage;

  @IsString()
  message!: string;

  @IsInt()
  progress!: number;

  @IsOptional()
  metadata?: Record<string, unknown> | null;

  @IsDateString()
  createdAt!: string;
}
