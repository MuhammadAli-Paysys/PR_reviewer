import { Injectable } from '@nestjs/common';
import type { AIReviewInput } from '../interfaces/ai-review-input.interface.js';

/**
 * Builds the user-level prompt that is sent to the LLM alongside the
 * system prompt.
 *
 * The prompt is a plain-text representation of the review input — it does
 * not embed the system instructions (those live in
 * {@link AI_REVIEW_SYSTEM_PROMPT}) and it does not call any external APIs.
 */
@Injectable()
export class ReviewPromptBuilder {
  /**
   * Build the user message for a single review chunk.
   *
   * @param input  The structured review input for one chunk.
   * @returns A plain-text user prompt.
   */
  build(input: AIReviewInput): string {
    const lines: string[] = [];

    lines.push('## Repository');
    lines.push(`Owner: ${input.repository.owner}`);
    lines.push(`Name: ${input.repository.name}`);
    lines.push('');

    lines.push('## Pull Request');
    lines.push(`Number: #${input.pullRequest.number}`);
    lines.push(`Title: ${input.pullRequest.title}`);
    if (input.pullRequest.description) {
      lines.push(`Description: ${input.pullRequest.description}`);
    } else {
      lines.push('Description: (none provided)');
    }
    lines.push(`Base branch: ${input.pullRequest.baseBranch}`);
    lines.push(`Head branch: ${input.pullRequest.headBranch}`);
    lines.push('');

    lines.push('## File Under Review');
    lines.push(`Path: ${input.chunk.filePath}`);
    lines.push(`Language: ${input.chunk.language}`);
    lines.push(`Lines (new file): ${input.chunk.startLine}-${input.chunk.endLine}`);
    lines.push(
      `Changed lines (new file): ${input.chunk.changedLines.length > 0 ? input.chunk.changedLines.join(', ') : '(none)'}`,
    );
    lines.push('');

    if (input.additionalContext) {
      lines.push('## Additional Context');
      lines.push(input.additionalContext);
      lines.push('');
    }

    lines.push('## Diff');
    lines.push('```diff');
    lines.push(input.chunk.diff);
    lines.push('```');
    lines.push('');

    lines.push('## Instructions');
    lines.push(
      'Review the diff above and report only real defects on the changed lines listed.',
    );
    lines.push(
      'Each finding "line" MUST be one of the changed line numbers listed above.',
    );
    lines.push('Respond with ONLY a JSON object — no markdown, no prose.');

    return lines.join('\n');
  }
}
