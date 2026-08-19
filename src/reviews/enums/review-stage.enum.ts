/**
 * Granular pipeline stages for progress tracking.
 *
 * Each stage maps to a specific percentage range in the review pipeline:
 *
 *   QUEUED                →   0%
 *   INITIALIZING          →   5%
 *   FETCHING_PULL_REQUEST →  10%
 *   FETCHING_FILES        →  20%
 *   PROCESSING_DIFF       →  30%
 *   ANALYZING             →  35–75% (dynamic, based on chunk progress)
 *   VALIDATING            →  80%
 *   GENERATING_SUMMARY    →  88%
 *   SAVING_RESULTS        →  94%
 *   COMPLETED             → 100%
 *   STOPPING              →   — (transitional)
 *   STOPPED               →   — (terminal)
 *   FAILED                →   — (terminal)
 *
 * These values mirror the `ReviewStage` enum in the Prisma schema
 * so the database and application layer stay in sync.
 */
export enum ReviewStage {
  QUEUED = 'QUEUED',
  INITIALIZING = 'INITIALIZING',
  FETCHING_PULL_REQUEST = 'FETCHING_PULL_REQUEST',
  FETCHING_FILES = 'FETCHING_FILES',
  PROCESSING_DIFF = 'PROCESSING_DIFF',
  ANALYZING = 'ANALYZING',
  VALIDATING = 'VALIDATING',
  GENERATING_SUMMARY = 'GENERATING_SUMMARY',
  SAVING_RESULTS = 'SAVING_RESULTS',
  COMPLETED = 'COMPLETED',
  STOPPING = 'STOPPING',
  STOPPED = 'STOPPED',
  FAILED = 'FAILED',
}

/**
 * Default progress percentage for each stage.
 *
 * The `ANALYZING` stage is dynamic (35–75%) and is computed at runtime
 * based on how many chunks have been processed.  All other stages have
 * a fixed percentage.
 */
export const STAGE_PROGRESS: Record<ReviewStage, number> = {
  [ReviewStage.QUEUED]: 0,
  [ReviewStage.INITIALIZING]: 5,
  [ReviewStage.FETCHING_PULL_REQUEST]: 10,
  [ReviewStage.FETCHING_FILES]: 20,
  [ReviewStage.PROCESSING_DIFF]: 30,
  [ReviewStage.ANALYZING]: 35, // base — actual value is computed dynamically
  [ReviewStage.VALIDATING]: 80,
  [ReviewStage.GENERATING_SUMMARY]: 88,
  [ReviewStage.SAVING_RESULTS]: 94,
  [ReviewStage.COMPLETED]: 100,
  [ReviewStage.STOPPING]: 0,
  [ReviewStage.STOPPED]: 0,
  [ReviewStage.FAILED]: 0,
};

/**
 * Compute the progress percentage for the ANALYZING stage based on
 * how many chunks have been processed out of the total.
 *
 * Maps the 35–75% range linearly:
 *   0 chunks done → 35%
 *   all chunks done → 75%
 */
export function analyzingProgress(
  processedChunks: number,
  totalChunks: number,
): number {
  if (totalChunks <= 0) return 35;
  const ratio = Math.min(processedChunks / totalChunks, 1);
  return Math.round(35 + ratio * 40); // 35 + 0..40 → 35..75
}
