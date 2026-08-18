import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { ReviewStatus } from '../enums/review-status.enum.js';

/**
 * Query parameters for `GET /reviews`.
 *
 * All fields are optional. When omitted, sensible defaults apply:
 *  - `page` defaults to 1
 *  - `limit` defaults to 20 (max 100)
 *  - `status` / `repository` are not filtered
 */
export class ReviewQueryDto {
  /** Page number (1-based). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page must be an integer.' })
  @Min(1, { message: 'page must be at least 1.' })
  page?: number = 1;

  /** Items per page (1–100). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be an integer.' })
  @Min(1, { message: 'limit must be at least 1.' })
  @Max(100, { message: 'limit must not exceed 100.' })
  limit?: number = 20;

  /** Filter by review status. */
  @IsOptional()
  @IsEnum(ReviewStatus, {
    message: `status must be one of: ${Object.values(ReviewStatus).join(', ')}`,
  })
  status?: ReviewStatus;

  /** Filter by repository full name (e.g. `owner/repo`). */
  @IsOptional()
  @IsString({ message: 'repository must be a string.' })
  repository?: string;
}
