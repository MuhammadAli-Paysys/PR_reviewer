import { Injectable, Logger } from '@nestjs/common';
import type { PullRequestFileDiff } from '../../github/interfaces/pull-request-file-diff.interface.js';
import type { ReviewChunk } from '../interfaces/review-chunk.interface.js';
import {
  DEFAULT_DIFF_CONFIG,
  type DiffConfig,
} from '../config/diff-config.interface.js';
import { DiffFilterService } from './diff-filter.service.js';
import { DiffParserService } from './diff-parser.service.js';
import { DiffChunkerService } from './diff-chunker.service.js';

/**
 * Orchestrates the deterministic diff-processing pipeline.
 *
 * Pipeline:
 *
 * ```
 * PullRequestFileDiff[]
 *        │
 *        ▼
 *  DiffFilterService     → drop ignored / non-reviewable files
 *        │
 *        ▼
 *  DiffParserService     → parse unified-diff hunks + line numbers
 *        │
 *        ▼
 *  DiffChunkerService    → split into LLM-safe ReviewChunk[]
 *        │
 *        ▼
 *  ReviewChunk[]
 * ```
 *
 * The service accepts an optional `DiffConfig` override so callers
 * (e.g. tests or the worker) can adjust chunk size and ignore patterns
 * without modifying global state.
 */
@Injectable()
export class DiffProcessorService {
  private readonly logger = new Logger(DiffProcessorService.name);

  constructor(
    private readonly filterService: DiffFilterService,
    private readonly parserService: DiffParserService,
    private readonly chunkerService: DiffChunkerService,
  ) {}

  /**
   * Process a set of file diffs into review chunks.
   *
   * @param files    Raw file diffs from `GithubService.getPullRequestFiles`.
   * @param config   Optional configuration override. Defaults to
   *                 `DEFAULT_DIFF_CONFIG`.
   * @returns        Array of `ReviewChunk` objects ready for AI review.
   */
  process(
    files: PullRequestFileDiff[],
    config: DiffConfig = DEFAULT_DIFF_CONFIG,
  ): ReviewChunk[] {
    this.logger.log(`Processing ${files.length} file diffs`);

    // ── 1. Filter ────────────────────────────────────────────────────
    const reviewableFiles = this.filterService.filter(files, config);

    if (reviewableFiles.length === 0) {
      this.logger.log('No reviewable files after filtering');
      return [];
    }

    // ── 2. Parse + Chunk each file ───────────────────────────────────
    const allChunks: ReviewChunk[] = [];

    for (const file of reviewableFiles) {
      const language = this.detectLanguage(file.filename);

      const parsed = this.parserService.parse(file.patch!);

      if (parsed.hunks.length === 0) {
        this.logger.debug(`No hunks found in patch for ${file.filename}`);
        continue;
      }

      const chunks = this.chunkerService.chunk(
        file.filename,
        language,
        parsed.hunks,
        config,
      );

      allChunks.push(...chunks);
    }

    this.logger.log(
      `Produced ${allChunks.length} review chunks from ${reviewableFiles.length} files`,
    );

    return allChunks;
  }

  /**
   * Detect the programming language from a file path.
   *
   * Uses the file extension. Returns `'unknown'` for unrecognized
   * extensions. This is a deterministic mapping — no heuristic or
   * content sniffing.
   */
  detectLanguage(filePath: string): string {
    const ext = this.getExtension(filePath);
    return LANGUAGE_MAP[ext] ?? 'unknown';
  }

  // ── Private helpers ──────────────────────────────────────────────────

  private getExtension(filePath: string): string {
    const lastDot = filePath.lastIndexOf('.');
    if (lastDot === -1) return '';
    return filePath.slice(lastDot + 1).toLowerCase();
  }
}

/**
 * File-extension → language mapping.
 *
 * Covers the most common languages. Extend as needed.
 */
const LANGUAGE_MAP: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  rb: 'ruby',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  swift: 'swift',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  cs: 'csharp',
  php: 'php',
  scala: 'scala',
  clj: 'clojure',
  ex: 'elixir',
  exs: 'elixir',
  erl: 'erlang',
  lua: 'lua',
  r: 'r',
  dart: 'dart',
  vue: 'vue',
  svelte: 'svelte',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'sass',
  less: 'less',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  sql: 'sql',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  dockerfile: 'dockerfile',
  graphql: 'graphql',
  gql: 'graphql',
  proto: 'protobuf',
  md: 'markdown',
  markdown: 'markdown',
};
