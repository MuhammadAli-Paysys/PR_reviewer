import { Module } from '@nestjs/common';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './services/reviews.service.js';
import { ReviewQueryService } from './services/review-query.service.js';
import { PullRequestUrlParserService } from './services/pull-request-url-parser.service.js';
import { ReviewValidationService } from './services/review-validation.service.js';
import { GithubModule } from '../github/github.module.js';
import { ReviewQueueModule } from '../review-queue/review-queue.module.js';

@Module({
  imports: [GithubModule, ReviewQueueModule],
  controllers: [ReviewsController],
  providers: [
    ReviewsService,
    ReviewQueryService,
    PullRequestUrlParserService,
    ReviewValidationService,
  ],
  exports: [ReviewValidationService],
})
export class ReviewsModule {}
