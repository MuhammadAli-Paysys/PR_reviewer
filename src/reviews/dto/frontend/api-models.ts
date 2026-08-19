/**
 * Frontend API models for the AI Pull Request Reviewer.
 *
 * These TypeScript types mirror the backend response DTOs and are
 * intended for consumption by a React / Vue / Angular frontend or
 * any TypeScript client. They are framework-agnostic and contain
 * no runtime code — only types and enums.
 *
 * Backend source of truth:
 *   src/reviews/dto/review-detail.dto.ts
 *   src/reviews/dto/review-list.dto.ts
 *   src/reviews/dto/review-query.dto.ts
 *   src/reviews/enums/review-status.enum.ts
 *   prisma/schema.prisma  (RiskLevel, CommentSeverity, CommentCategory)
 */

// ── Enums ──────────────────────────────────────────────────────────────

/** Lifecycle state of a review. */
export enum ReviewStatus {
  QUEUED = 'QUEUED',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  STOPPING = 'STOPPING',
  STOPPED = 'STOPPED',
}

/** Granular pipeline stage for progress tracking. */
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

/** Overall risk assessment for a review. */
export enum RiskLevel {
  NONE = 'NONE',
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

/** Severity of an individual finding. */
export enum CommentSeverity {
  INFO = 'INFO',
  WARNING = 'WARNING',
  ERROR = 'ERROR',
  CRITICAL = 'CRITICAL',
}

/** Category of a finding — used for filtering and analytics. */
export enum CommentCategory {
  SECURITY = 'SECURITY',
  PERFORMANCE = 'PERFORMANCE',
  CORRECTNESS = 'CORRECTNESS',
  MAINTAINABILITY = 'MAINTAINABILITY',
  STYLE = 'STYLE',
  TEST_COVERAGE = 'TEST_COVERAGE',
  DOCUMENTATION = 'DOCUMENTATION',
  DEPENDENCY = 'DEPENDENCY',
  OTHER = 'OTHER',
}

// ── Shared sub-models ──────────────────────────────────────────────────

/** Pull-request context embedded in review responses. */
export interface ReviewPullRequest {
  number: number;
  title: string;
  /** Full repository name, e.g. `owner/repo`. */
  repository: string;
  /** GitHub HTML URL of the pull request. */
  url: string;
  baseBranch: string;
  headBranch: string;
}

/** A single review finding (comment). */
export interface ReviewFinding {
  filePath: string;
  line: number | null;
  severity: CommentSeverity;
  category: CommentCategory;
  title: string;
  description: string;
  suggestion: string | null;
  /** Confidence score in the range [0, 1]. */
  confidence: number;
}

/** Token-usage metrics for a completed review. */
export interface ReviewUsage {
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  /** Model identifier, e.g. `gpt-4o`, `claude-3-5-sonnet`. */
  model: string;
  /** Processing duration in milliseconds. */
  processingDurationMs: number;
  /** Estimated cost in USD, if available. */
  estimatedCost: number | null;
}

/** A single user-facing progress event in the review pipeline. */
export interface ReviewProgressEvent {
  id: string;
  stage: ReviewStage;
  message: string;
  progress: number;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

// ── Response models ────────────────────────────────────────────────────

/**
 * Full review detail returned by `GET /reviews/:id`.
 *
 * - `findings` and `usage` are `null` while the review is QUEUED or
 *   PROCESSING.
 * - `riskLevel` and `summary` are `null` until the review completes.
 * - When `status` is `FAILED`, `summary` contains the failure reason.
 * - `stage`, `progress`, and `progressEvents` provide real-time
 *   progress information for the frontend UI.
 * - `canStop` is `true` when the review can be cancelled.
 */
export interface ReviewDetail {
  id: string;
  status: ReviewStatus;
  riskLevel: RiskLevel | null;
  summary: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  pullRequest: ReviewPullRequest;
  findings: ReviewFinding[] | null;
  usage: ReviewUsage | null;
  stage: ReviewStage | null;
  progress: number;
  canStop: boolean;
  progressEvents: ReviewProgressEvent[] | null;
}

/** Summary item in the paginated list returned by `GET /reviews`. */
export interface ReviewSummary {
  id: string;
  status: ReviewStatus;
  riskLevel: RiskLevel | null;
  summary: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  pullRequest: ReviewPullRequest;
}

/** Paginated list response for `GET /reviews`. */
export interface ReviewList {
  items: ReviewSummary[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ── Request models ─────────────────────────────────────────────────────

/** Query parameters for `GET /reviews`. */
export interface ReviewQuery {
  page?: number;
  limit?: number;
  status?: ReviewStatus;
  /** Filter by repository full name, e.g. `owner/repo`. */
  repository?: string;
}

/** Request body for `POST /reviews`. */
export interface CreateReviewRequest {
  pullRequestUrl: string;
}
