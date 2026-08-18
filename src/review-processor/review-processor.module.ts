import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ReviewProcessorService } from './review-processor.service.js';
import { REVIEW_QUEUE_NAME } from '../review-queue/review-queue.constants.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { GithubModule } from '../github/github.module.js';
import { DiffModule } from '../diff/diff.module.js';
import { AIModule } from '../ai/ai.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';

/**
 * Module that registers the BullMQ worker (processor) for the
 * `pull-request-review` queue.
 *
 * The processor service orchestrates the full review pipeline by
 * delegating to existing services:
 *
 *   GithubService → DiffProcessorService → AIReviewService
 *       → ReviewValidationService → PrismaService
 *
 * Dependencies are imported explicitly so the module is self-contained.
 * `BullModule.registerQueue` is called again here (idempotent) so the
 * processor can subscribe to the queue even if `ReviewQueueModule` is
 * not imported by the root module.
 */
@Module({
  imports: [
    BullModule.registerQueue({ name: REVIEW_QUEUE_NAME }),
    PrismaModule,
    GithubModule,
    DiffModule,
    AIModule,
    ReviewsModule,
  ],
  providers: [ReviewProcessorService],
  exports: [ReviewProcessorService],
})
export class ReviewProcessorModule {}
