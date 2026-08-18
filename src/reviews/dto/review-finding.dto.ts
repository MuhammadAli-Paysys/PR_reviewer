import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { CommentSeverity } from '../../../generated/prisma/client.js';
import { CommentCategory } from '../../../generated/prisma/client.js';

/**
 * A single review finding (comment) returned in the review detail response.
 *
 * This is a **response DTO** — it is never parsed from user input. The
 * class-validator decorators exist so that `ValidationPipe` can
 * `whitelist` and `transform` the output if needed, and to document
 * the shape for the frontend.
 */
export class ReviewFindingDto {
  @IsString()
  filePath!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  line?: number | null;

  @IsEnum(CommentSeverity)
  severity!: CommentSeverity;

  @IsEnum(CommentCategory)
  category!: CommentCategory;

  @IsString()
  title!: string;

  @IsString()
  description!: string;

  @IsOptional()
  @IsString()
  suggestion?: string | null;

  @IsNumber()
  @Min(0)
  confidence!: number;
}
