/**
 * Jest mock for the generated Prisma client.
 *
 * The real generated client uses `import.meta.url` (ESM syntax) which
 * ts-jest cannot compile. Since every test suite mocks `PrismaService`
 * anyway, this stub provides an empty `PrismaClient` class so that
 * `prisma.service.ts` compiles without loading the real generated code.
 *
 * It also re-exports the Prisma enum objects so that modules which
 * import enum values (e.g. `CommentSeverity`, `RiskLevel`) compile
 * under test.
 */

export const ReviewStatus = {
  QUEUED: 'QUEUED',
  PROCESSING: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  STOPPING: 'STOPPING',
  STOPPED: 'STOPPED',
} as const;

export const ReviewStage = {
  QUEUED: 'QUEUED',
  INITIALIZING: 'INITIALIZING',
  FETCHING_PULL_REQUEST: 'FETCHING_PULL_REQUEST',
  FETCHING_FILES: 'FETCHING_FILES',
  PROCESSING_DIFF: 'PROCESSING_DIFF',
  ANALYZING: 'ANALYZING',
  VALIDATING: 'VALIDATING',
  GENERATING_SUMMARY: 'GENERATING_SUMMARY',
  SAVING_RESULTS: 'SAVING_RESULTS',
  COMPLETED: 'COMPLETED',
  STOPPING: 'STOPPING',
  STOPPED: 'STOPPED',
  FAILED: 'FAILED',
} as const;

export const RiskLevel = {
  NONE: 'NONE',
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
} as const;

export const CommentSeverity = {
  INFO: 'INFO',
  WARNING: 'WARNING',
  ERROR: 'ERROR',
  CRITICAL: 'CRITICAL',
} as const;

export const CommentCategory = {
  SECURITY: 'SECURITY',
  PERFORMANCE: 'PERFORMANCE',
  CORRECTNESS: 'CORRECTNESS',
  MAINTAINABILITY: 'MAINTAINABILITY',
  STYLE: 'STYLE',
  TEST_COVERAGE: 'TEST_COVERAGE',
  DOCUMENTATION: 'DOCUMENTATION',
  DEPENDENCY: 'DEPENDENCY',
  OTHER: 'OTHER',
} as const;

export class PrismaClient {
  $connect = jest.fn().mockResolvedValue(undefined);
  $disconnect = jest.fn().mockResolvedValue(undefined);
}
