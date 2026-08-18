import { Module } from '@nestjs/common';
import { LLMProvider } from './services/llm-provider.service.js';
import { ReviewPromptBuilder } from './services/review-prompt-builder.service.js';
import { AIResponseValidator } from './services/ai-response-validator.service.js';
import { AIReviewService } from './services/ai-review.service.js';
import { AI_PROVIDER } from './interfaces/ai-provider.interface.js';

/**
 * NestJS module for the AI review subsystem.
 *
 * The concrete {@link LLMProvider} is bound to the {@link AI_PROVIDER}
 * token so it can be swapped at the DI container level without changing
 * any consumer code.
 *
 * Exports:
 *  - {@link AIReviewService} — the main entry point for reviewing a chunk.
 *  - {@link ReviewPromptBuilder} — useful for callers that want to inspect
 *    the prompt without making an LLM call.
 *  - {@link AIResponseValidator} — useful for callers that want to
 *    validate a response independently.
 */
@Module({
  providers: [
    {
      provide: AI_PROVIDER,
      useClass: LLMProvider,
    },
    ReviewPromptBuilder,
    AIResponseValidator,
    AIReviewService,
  ],
  exports: [AIReviewService, ReviewPromptBuilder, AIResponseValidator],
})
export class AIModule {}
