/**
 * Configuration for the diff-processing engine.
 *
 * All values are deterministic — no LLM or network calls are involved.
 */
export interface DiffConfig {
  /**
   * Glob-style patterns for files that should be ignored entirely.
   *
   * Supports `*` (single segment) and `**` (multi-segment) wildcards.
   * Patterns are matched against the full file path.
   *
   * @default DEFAULT_IGNORED_PATTERNS
   */
  ignoredPatterns: string[];

  /**
   * Maximum number of diff lines (including context) per review chunk.
   *
   * If a single hunk exceeds this limit it is split at line boundaries.
   * If multiple hunks fit within the limit they are merged into one
   * chunk to preserve logical context.
   *
   * @default 200
   */
  maxChunkSize: number;

  /**
   * Number of context lines to keep around each change when splitting
   * hunks. This mirrors the `-U<n>` flag of `git diff`.
   *
   * @default 3
   */
  contextLines: number;
}

/**
 * Default ignored-file patterns — lock files, build artifacts, minified
 * bundles, and generated directories.
 */
export const DEFAULT_IGNORED_PATTERNS = [
  // Lock files
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'composer.lock',
  'Gemfile.lock',
  'Cargo.lock',
  'go.sum',
  // Build / output directories
  'dist/**',
  'build/**',
  'out/**',
  'coverage/**',
  '.next/**',
  '.nuxt/**',
  '.turbo/**',
  '.cache/**',
  // Generated code
  'generated/**',
  '**/*.generated.ts',
  '**/*.generated.js',
  '**/__generated__/**',
  // Minified files
  '**/*.min.js',
  '**/*.min.css',
  '**/*.bundle.js',
  // Binary / non-reviewable extensions
  '**/*.png',
  '**/*.jpg',
  '**/*.jpeg',
  '**/*.gif',
  '**/*.webp',
  '**/*.ico',
  '**/*.svg',
  '**/*.pdf',
  '**/*.zip',
  '**/*.tar',
  '**/*.gz',
  '**/*.woff',
  '**/*.woff2',
  '**/*.ttf',
  '**/*.eot',
  '**/*.mp4',
  '**/*.mp3',
  '**/*.wav',
  '**/*.exe',
  '**/*.dll',
  '**/*.so',
  '**/*.dylib',
  '**/*.class',
  '**/*.jar',
  '**/*.wasm',
] as const;

/**
 * Default configuration values.
 *
 * `maxChunkSize` is kept at 150 (down from 200) to keep LLM prompts
 * smaller.  Smaller prompts lead to faster responses and more reliable
 * JSON output, reducing both timeouts and malformed-response errors.
 */
export const DEFAULT_DIFF_CONFIG: DiffConfig = {
  ignoredPatterns: [...DEFAULT_IGNORED_PATTERNS],
  maxChunkSize: 150,
  contextLines: 3,
};
