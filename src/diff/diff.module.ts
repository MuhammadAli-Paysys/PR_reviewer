import { Module } from '@nestjs/common';
import { DiffFilterService } from './services/diff-filter.service.js';
import { DiffParserService } from './services/diff-parser.service.js';
import { DiffChunkerService } from './services/diff-chunker.service.js';
import { DiffProcessorService } from './services/diff-processor.service.js';

/**
 * Deterministic diff-processing module.
 *
 * Provides:
 *  - `DiffProcessorService` — public orchestrator API.
 *  - `DiffFilterService`    — ignored-file filtering.
 *  - `DiffParserService`    — unified-diff hunk parsing.
 *  - `DiffChunkerService`   — LLM-safe chunk splitting.
 *
 * No LLM calls, no GitHub API calls, no I/O. All services are pure and
 * deterministic.
 */
@Module({
  providers: [
    DiffFilterService,
    DiffParserService,
    DiffChunkerService,
    DiffProcessorService,
  ],
  exports: [
    DiffFilterService,
    DiffParserService,
    DiffChunkerService,
    DiffProcessorService,
  ],
})
export class DiffModule {}
