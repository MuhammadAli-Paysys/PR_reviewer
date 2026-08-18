import { IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

/**
 * Token-usage metrics for a completed review.
 *
 * Only present when the review has finished processing and usage was
 * recorded. For QUEUED / PROCESSING reviews this field is `null`.
 */
export class ReviewUsageDto {
  @IsInt()
  @Min(0)
  totalTokens!: number;

  @IsInt()
  @Min(0)
  promptTokens!: number;

  @IsInt()
  @Min(0)
  completionTokens!: number;

  @IsString()
  model!: string;

  @IsInt()
  @Min(0)
  processingDurationMs!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedCost?: number | null;
}
