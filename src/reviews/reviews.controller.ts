import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { ReviewQueryDto } from './dto/review-query.dto.js';
import type { ReviewDetailDto } from './dto/review-detail.dto.js';
import type { ReviewListDto } from './dto/review-list.dto.js';
import type { ReviewResult } from './interfaces/review-result.interface.js';
import { ReviewsService } from './services/reviews.service.js';
import { ReviewQueryService } from './services/review-query.service.js';

/**
 * Thin HTTP controller for the review API.
 *
 * Responsibilities:
 *  - Accept and validate request input (via global ValidationPipe).
 *  - Delegate to the appropriate service.
 *  - Return the result.
 *
 * No business logic lives here.
 *
 * Endpoints:
 *   POST   /reviews         — create a new review (enqueue job)
 *   GET    /reviews         — list reviews (paginated, filterable)
 *   GET    /reviews/:id     — get a single review with full detail
 *   POST   /reviews/:id/stop — request cooperative cancellation
 */
@Controller('reviews')
export class ReviewsController {
  constructor(
    private readonly reviewsService: ReviewsService,
    private readonly reviewQueryService: ReviewQueryService,
  ) {}

  /**
   * POST /reviews
   *
   * Body: { pullRequestUrl: string }
   * 201:  ReviewResult (status QUEUED)
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createReview(@Body() dto: CreateReviewDto): Promise<ReviewResult> {
    return this.reviewsService.createReview(dto);
  }

  /**
   * GET /reviews
   *
   * Query: ?page=1&limit=20&status=COMPLETED&repository=owner/repo
   * 200:  ReviewListDto (paginated summaries)
   */
  @Get()
  async listReviews(
    @Query() query: ReviewQueryDto,
  ): Promise<ReviewListDto> {
    return this.reviewQueryService.findMany(query);
  }

  /**
   * GET /reviews/:id
   *
   * 200:  ReviewDetailDto (full detail with findings + usage)
   * 404:  Review not found
   */
  @Get(':id')
  async getReview(@Param('id') id: string): Promise<ReviewDetailDto> {
    return this.reviewQueryService.findById(id);
  }

  /**
   * POST /reviews/:id/stop
   *
   * Requests cooperative cancellation of an in-progress review.
   * The worker will stop at the next pipeline checkpoint.
   *
   * 200:  { id, status } — status will be STOPPING or STOPPED
   * 404:  Review not found
   * 409:  Review is already in a terminal state
   */
  @Post(':id/stop')
  @HttpCode(HttpStatus.OK)
  async stopReview(@Param('id') id: string): Promise<{ id: string; status: string }> {
    return this.reviewsService.stopReview(id);
  }
}
