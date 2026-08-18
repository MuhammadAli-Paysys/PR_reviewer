import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { GithubModule } from './github/github.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ReviewQueueModule } from './review-queue/review-queue.module.js';
import { ReviewProcessorModule } from './review-processor/review-processor.module.js';

/**
 * Determines which NestJS modules to load based on the runtime role.
 *
 *  - `api`    → HTTP server + queue producer (no BullMQ worker)
 *  - `worker` → BullMQ worker processor (no HTTP server)
 *
 * Both roles share the same codebase and Docker image; the role is
 * selected at container start via the `APP_ROLE` environment variable.
 * This avoids duplicating the codebase while keeping the API and worker
 * as independently scalable processes.
 */
const APP_ROLE = process.env['APP_ROLE'] ?? 'api';

const imports = [
  PrismaModule,
  ReviewQueueModule,
  ReviewsModule,
  GithubModule,
];

// Only the worker container loads the BullMQ processor.
// Loading it in the API container would cause the API to also consume
// jobs from the queue, defeating the purpose of separating the roles.
if (APP_ROLE === 'worker') {
  imports.push(ReviewProcessorModule);
}

@Module({
  imports,
  controllers: APP_ROLE === 'api' ? [AppController] : [],
  providers: [AppService],
})
export class AppModule {}
