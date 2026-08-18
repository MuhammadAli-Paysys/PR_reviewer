import {
  ReviewStatus,
  RiskLevel,
  CommentSeverity,
  CommentCategory,
} from '@/types/api';

/** GitHub PR URL validation regex — mirrors the backend. */
export const GITHUB_PR_URL_REGEX =
  /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/pull\/[1-9]\d*\/?$/;

export function isValidPrUrl(url: string): boolean {
  return GITHUB_PR_URL_REGEX.test(url.trim());
}

// ── Status helpers ─────────────────────────────────────────────────────

export function isReviewFinished(status: ReviewStatus): boolean {
  return status === ReviewStatus.COMPLETED || status === ReviewStatus.FAILED;
}

/**
 * Map backend status to a human-readable progress label.
 *
 * The backend exposes only QUEUED / PROCESSING / COMPLETED / FAILED.
 * We do NOT invent intermediate backend states — PROCESSING covers
 * "fetching", "analyzing", and "validating" on the backend side.
 */
export function statusLabel(status: ReviewStatus): string {
  switch (status) {
    case ReviewStatus.QUEUED:
      return 'Queued';
    case ReviewStatus.PROCESSING:
      return 'Processing';
    case ReviewStatus.COMPLETED:
      return 'Completed';
    case ReviewStatus.FAILED:
      return 'Failed';
  }
}

/**
 * Ordered progress steps for the review pipeline UI.
 *
 * Since the backend only exposes 4 states, we show:
 *   Queued → Processing → Completed
 * (or Failed at any point after Processing).
 */
export function progressSteps(status: ReviewStatus): {
  label: string;
  reached: boolean;
  failed: boolean;
}[] {
  const order = [
    ReviewStatus.QUEUED,
    ReviewStatus.PROCESSING,
    ReviewStatus.COMPLETED,
  ];
  const currentIdx = order.indexOf(status);

  return [
    { label: 'Queued', reached: true, failed: false },
    {
      label: 'Fetching pull request',
      reached: currentIdx >= 1,
      failed: status === ReviewStatus.FAILED && currentIdx >= 1,
    },
    {
      label: 'Analyzing changes',
      reached: currentIdx >= 1,
      failed: status === ReviewStatus.FAILED && currentIdx >= 1,
    },
    {
      label: 'Validating findings',
      reached: currentIdx >= 1,
      failed: status === ReviewStatus.FAILED && currentIdx >= 1,
    },
    {
      label: 'Completed',
      reached: currentIdx >= 2,
      failed: status === ReviewStatus.FAILED,
    },
  ];
}

// ── Risk level helpers ─────────────────────────────────────────────────

export function riskColor(
  risk: RiskLevel | null,
): 'success' | 'info' | 'warning' | 'error' | 'default' {
  switch (risk) {
    case RiskLevel.NONE:
      return 'success';
    case RiskLevel.LOW:
      return 'info';
    case RiskLevel.MEDIUM:
      return 'warning';
    case RiskLevel.HIGH:
    case RiskLevel.CRITICAL:
      return 'error';
    default:
      return 'default';
  }
}

export function riskLabel(risk: RiskLevel | null): string {
  if (!risk) return '—';
  return risk.charAt(0) + risk.slice(1).toLowerCase();
}

// ── Severity helpers ───────────────────────────────────────────────────

export function severityColor(
  sev: CommentSeverity,
): 'info' | 'warning' | 'error' | 'success' {
  switch (sev) {
    case CommentSeverity.INFO:
      return 'info';
    case CommentSeverity.WARNING:
      return 'warning';
    case CommentSeverity.ERROR:
    case CommentSeverity.CRITICAL:
      return 'error';
    default:
      return 'info';
  }
}

export function severityLabel(sev: CommentSeverity): string {
  return sev.charAt(0) + sev.slice(1).toLowerCase();
}

// ── Category helpers ───────────────────────────────────────────────────

export function categoryLabel(cat: CommentCategory): string {
  return cat
    .split('_')
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}

// ── Formatting helpers ─────────────────────────────────────────────────

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatCost(cost: number | null): string {
  if (cost === null) return '—';
  return `$${cost.toFixed(4)}`;
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  const now = Date.now();
  const diff = now - date.getTime();
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
