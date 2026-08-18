import { IsInt, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ReviewSummaryDto } from './review-summary.dto.js';

/**
 * Paginated response wrapper for `GET /reviews`.
 */
export class ReviewListDto {
  @ValidateNested({ each: true })
  @Type(() => ReviewSummaryDto)
  items!: ReviewSummaryDto[];

  @IsInt()
  @Min(0)
  total!: number;

  @IsInt()
  @Min(1)
  page!: number;

  @IsInt()
  @Min(1)
  limit!: number;

  @IsInt()
  @Min(0)
  totalPages!: number;
}
