import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { REVIEW_QUEUE_NAME } from './review-queue.constants.js';

/**
 * Registers the BullMQ queue used for pull-request review jobs.
 *
 * The Redis connection is configured from the `REDIS_HOST` and
 * `REDIS_PORT` environment variables (defaults: `localhost:6379`).
 *
 * Other modules inject the queue via `@InjectQueue(REVIEW_QUEUE_NAME)`.
 */
@Module({
  imports: [
    BullModule.forRootAsync({
      useFactory: () => ({
        connection: {
          host: process.env['REDIS_HOST'] ?? 'localhost',
          port: Number(process.env['REDIS_PORT'] ?? 6379),
        },
      }),
    }),
    BullModule.registerQueue({
      name: REVIEW_QUEUE_NAME,
    }),
  ],
  exports: [BullModule],
})
export class ReviewQueueModule {}
