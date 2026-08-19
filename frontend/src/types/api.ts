/**
 * API models matching the backend response DTOs.
 *
 * Source of truth: backend `src/reviews/dto/frontend/api-models.ts`
 */

export enum ReviewStatus {
  QUEUED = 'QUEUED',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  STOPPING = 'STOPPING',
  STOPPED = 'STOPPED',
}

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

export enum RiskLevel {
  NONE = 'NONE',
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

export enum CommentSeverity {
  INFO = 'INFO',
  WARNING = 'WARNING',
  ERROR = 'ERROR',
  CRITICAL = 'CRITICAL',
}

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

export interface ReviewPullRequest {
  number: number;
  title: string;
  repository: string;
  url: string;
  baseBranch: string;
  headBranch: string;
}

export interface ReviewFinding {
  filePath: string;
  line: number | null;
  severity: CommentSeverity;
  category: CommentCategory;
  title: string;
  description: string;
  suggestion: string | null;
  confidence: number;
}

export interface ReviewUsage {
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  model: string;
  processingDurationMs: number;
  estimatedCost: number | null;
}

export interface ReviewProgressEvent {
  id: string;
  stage: ReviewStage;
  message: string;
  progress: number;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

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

export interface ReviewList {
  items: ReviewSummary[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ReviewQuery {
  page?: number;
  limit?: number;
  status?: ReviewStatus;
  repository?: string;
}

export interface CreateReviewRequest {
  pullRequestUrl: string;
}

export interface CreateReviewResponse {
  id: string;
  status: ReviewStatus;
  pullRequest: {
    title: string;
    number: number;
    repository: string;
    url: string;
  };
}
