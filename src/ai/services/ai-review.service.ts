import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AIReviewInput } from '../interfaces/ai-review-input.interface.js';
import type { AIFinding } from '../interfaces/ai-finding.interface.js';
import type { AIReviewResult, TokenUsage } from '../interfaces/ai-review-response.interface.js';
import type { AIProvider } from '../interfaces/ai-provider.interface.js';
import { AI_PROVIDER } from '../interfaces/ai-provider.interface.js';
import { AI_REVIEW_SYSTEM_PROMPT } from '../prompts/ai-review-system.prompt.js';
import { ReviewPromptBuilder } from './review-prompt-builder.service.js';
import { AIResponseValidator } from './ai-response-validator.service.js';
import {
  AIReviewError,
  AIResponseValidationError,
} from '../ai.errors.js';

/**
 * Orchestrates the AI review pipeline for a single diff chunk:
 *
 *  1. Build the user prompt from the structured input.
 *  2. Send the system + user prompts to the LLM via the injected
 *     {@link AIProvider}.
 *  3. Validate the raw response with {@link AIResponseValidator}.
 *  4. Return the validated findings and token-usage statistics.
 *
 * The service never calls GitHub APIs directly — it only produces
 * structured findings that the caller can use to post review comments.
 */
@Injectable()
export class AIReviewService {
  private readonly logger = new Logger(AIReviewService.name);

  constructor(
    @Inject(AI_PROVIDER) private readonly provider: AIProvider,
    private readonly promptBuilder: ReviewPromptBuilder,
    private readonly validator: AIResponseValidator,
  ) {}

  /**
   * Review a single chunk and return validated findings.
   *
   * @param input    The structured review input for one chunk.
   * @param options  Optional request options (e.g. AbortSignal for cancellation).
   * @returns Validated findings, token usage, and model identifier.
   * @throws {AIResponseValidationError} if the LLM response is malformed.
   * @throws {AIReviewError} for provider or other AI-module failures.
   */
  async review(
    input: AIReviewInput,
    options?: { signal?: AbortSignal },
  ): Promise<AIReviewResult> {
    this.logger.log(
      `Reviewing ${input.chunk.filePath} (lines ${input.chunk.startLine}-${input.chunk.endLine}, ${input.chunk.changedLines.length} changed)`,
    );

    const userPrompt = this.promptBuilder.build(input);

    let rawResponse: { response: unknown; usage: TokenUsage; model: string };
    try {
      rawResponse = await this.provider.review(
        AI_REVIEW_SYSTEM_PROMPT,
        userPrompt,
        options,
      );
    } catch (err) {
      this.logger.error(
        `LLM provider call failed for ${input.chunk.filePath}: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw err instanceof AIReviewError
        ? err
        : new AIReviewError(
            `LLM provider call failed: ${err instanceof Error ? err.message : String(err)}`,
            err,
          );
    }

    let findings: AIFinding[];
    try {
      findings = this.validator.validate(
        rawResponse.response,
        input.chunk.changedLines,
        input.chunk.filePath,
      );
    } catch (err) {
      if (err instanceof AIResponseValidationError) {
        this.logger.warn(
          `Rejecting malformed LLM response for ${input.chunk.filePath}: ${err.violations.length} violation(s)`,
        );
      }
      throw err;
    }

    this.logger.log(
      `Review complete for ${input.chunk.filePath}: ${findings.length} valid finding(s)`,
    );

    return {
      findings,
      usage: rawResponse.usage,
      model: rawResponse.model,
    };
  }
}
