import { useEffect, useState } from 'react';
import { useParams, Link as RouterLink } from 'react-router-dom';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Divider from '@mui/material/Divider';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Grid from '@mui/material/Grid2';
import Link from '@mui/material/Link';
import LinearProgress from '@mui/material/LinearProgress';
import StopIcon from '@mui/icons-material/Stop';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useGetReviewQuery, useStopReviewMutation } from '@/store/api/reviewsApi';
import { ReviewStatus } from '@/types/api';
import { ProgressStepper } from '@/components/ProgressStepper';
import { FindingCard } from '@/components/FindingCard';
import { RiskBadge } from '@/components/RiskBadge';
import { ProgressFeed } from '@/components/ProgressFeed';
import { StopReviewDialog } from '@/components/StopReviewDialog';
import {
  isReviewFinished,
  statusLabel,
  formatDuration,
  formatTokens,
  formatCost,
  formatDateTime,
} from '@/utils/review-helpers';

const POLL_INTERVAL = 3000;

export function ReviewDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [shouldPoll, setShouldPoll] = useState(true);
  const [stopDialogOpen, setStopDialogOpen] = useState(false);
  const [stopReview] = useStopReviewMutation();

  const { data: review, isLoading, isError } = useGetReviewQuery(id!, {
    pollingInterval: shouldPoll ? POLL_INTERVAL : 0,
  });

  // Stop polling once the review reaches a terminal state.
  useEffect(() => {
    if (review && isReviewFinished(review.status)) {
      setShouldPoll(false);
    }
  }, [review]);

  const handleStopConfirm = async () => {
    if (!id) return;
    try {
      await stopReview(id).unwrap();
    } catch (error) {
      // The mutation may reject with a 409 Conflict if the review
      // reached a terminal state concurrently, or a 404 if it was
      // deleted.  Log it so the developer can diagnose; the dialog is
      // still closed so the user can see the updated review status.
      console.error('Failed to stop review:', error);
    } finally {
      setStopDialogOpen(false);
    }
  };

  // ── Loading ──────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  // ── Error / not found ────────────────────────────────────────────────
  if (isError || !review) {
    return (
      <Box>
        <Alert severity="error">
          <AlertTitle>Review not found</AlertTitle>
          The review you are looking for could not be found. It may have been
          deleted or the ID is invalid.
        </Alert>
        <Button
          component={RouterLink}
          to="/reviews"
          startIcon={<ArrowBackIcon />}
          sx={{ mt: 2 }}
        >
          Back to History
        </Button>
      </Box>
    );
  }

  const isFailed = review.status === ReviewStatus.FAILED;
  const isCompleted = review.status === ReviewStatus.COMPLETED;
  const isStopped = review.status === ReviewStatus.STOPPED;
  const isStopping = review.status === ReviewStatus.STOPPING;
  const isProcessing = review.status === ReviewStatus.PROCESSING;
  const isQueued = review.status === ReviewStatus.QUEUED;
  const findings = review.findings ?? [];
  const usage = review.usage;
  const progressEvents = review.progressEvents ?? [];

  const copyPrUrl = () => {
    navigator.clipboard.writeText(review.pullRequest.url);
  };

  return (
    <Box>
      {/* Header */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <Button
          component={RouterLink}
          to="/reviews"
          startIcon={<ArrowBackIcon />}
          size="small"
        >
          History
        </Button>
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 2, mb: 3 }}>
        <Box>
          <Typography variant="h4" gutterBottom>
            {review.pullRequest.title}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Chip
              size="small"
              label={`#${review.pullRequest.number}`}
              variant="outlined"
            />
            <Chip
              size="small"
              label={review.pullRequest.repository}
              variant="outlined"
            />
            <Link
              href={review.pullRequest.url}
              target="_blank"
              rel="noopener noreferrer"
              sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
            >
              <Typography variant="body2">View on GitHub</Typography>
              <OpenInNewIcon fontSize="small" />
            </Link>
            <Tooltip title="Copy PR URL">
              <IconButton size="small" onClick={copyPrUrl}>
                <ContentCopyIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
        {isCompleted && <RiskBadge risk={review.riskLevel} />}
        {review.canStop && (
          <Button
            variant="outlined"
            color="error"
            startIcon={<StopIcon />}
            onClick={() => setStopDialogOpen(true)}
            disabled={isStopping}
          >
            {isStopping ? 'Stopping…' : 'Stop Review'}
          </Button>
        )}
      </Box>

      {/* In-progress / Stopping state */}
      {!isCompleted && !isFailed && !isStopped && (
        <Paper sx={{ p: 3, mb: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
            <Typography variant="subtitle1">
              {statusLabel(review.status)}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {review.progress}%
            </Typography>
          </Box>
          <LinearProgress
            variant="determinate"
            value={review.progress}
            sx={{ mb: 2, height: 8, borderRadius: 4 }}
          />
          <ProgressStepper status={review.status} />
          {isProcessing && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, justifyContent: 'center', mt: 2 }}>
              <CircularProgress size={20} />
              <Typography color="text.secondary">
                AI is analyzing the pull request…
              </Typography>
            </Box>
          )}
          {isQueued && (
            <Typography color="text.secondary" align="center" sx={{ mt: 2 }}>
              Review is queued and will start processing shortly.
            </Typography>
          )}
          {isStopping && (
            <Alert severity="warning" sx={{ mt: 2 }}>
              Stop requested. The review will be cancelled at the next checkpoint.
            </Alert>
          )}
          {progressEvents.length > 0 && (
            <Box sx={{ mt: 3 }}>
              <Typography variant="subtitle2" gutterBottom>
                Activity
              </Typography>
              <ProgressFeed events={progressEvents} />
            </Box>
          )}
        </Paper>
      )}

      {/* Stopped state */}
      {isStopped && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          <AlertTitle>Review Stopped</AlertTitle>
          This review was stopped before completion. Partial findings were not saved.
        </Alert>
      )}

      {isFailed && (
        <Alert severity="error" sx={{ mb: 3 }}>
          <AlertTitle>Review Failed</AlertTitle>
          The review could not be completed. This may be due to an inaccessible
          repository, a rate limit, or an internal error. Please try again.
        </Alert>
      )}

      {/* Completed review results */}
      {isCompleted && (
        <>
          {/* Summary */}
          <Paper sx={{ p: 3, mb: 3 }}>
            <Typography variant="h6" gutterBottom>
              Summary
            </Typography>
            <Typography variant="body1" sx={{ whiteSpace: 'pre-wrap' }}>
              {review.summary ?? 'No summary available.'}
            </Typography>
          </Paper>

          {/* Metadata grid */}
          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <Paper sx={{ p: 2 }}>
                <Typography variant="caption" color="text.secondary">
                  Findings
                </Typography>
                <Typography variant="h5">{findings.length}</Typography>
              </Paper>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <Paper sx={{ p: 2 }}>
                <Typography variant="caption" color="text.secondary">
                  Overall Risk
                </Typography>
                <Box sx={{ mt: 0.5 }}>
                  <RiskBadge risk={review.riskLevel} />
                </Box>
              </Paper>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <Paper sx={{ p: 2 }}>
                <Typography variant="caption" color="text.secondary">
                  Completed
                </Typography>
                <Typography variant="body2">
                  {formatDateTime(review.completedAt)}
                </Typography>
              </Paper>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <Paper sx={{ p: 2 }}>
                <Typography variant="caption" color="text.secondary">
                  Duration
                </Typography>
                <Typography variant="body2">
                  {usage ? formatDuration(usage.processingDurationMs) : '—'}
                </Typography>
              </Paper>
            </Grid>
          </Grid>

          {/* Findings */}
          <Typography variant="h6" gutterBottom>
            Findings
          </Typography>
          <Divider sx={{ mb: 2 }} />

          {findings.length === 0 ? (
            <Paper sx={{ p: 4, textAlign: 'center' }}>
              <Typography variant="body1" color="text.secondary">
                No issues found. The pull request looks good! 🎉
              </Typography>
            </Paper>
          ) : (
            <Box>
              {findings.map((finding, idx) => (
                <FindingCard key={idx} finding={finding} />
              ))}
            </Box>
          )}

          {/* Usage stats */}
          {usage && (
            <Paper sx={{ p: 3, mt: 3 }}>
              <Typography variant="subtitle2" gutterBottom>
                Usage
              </Typography>
              <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                <Typography variant="body2" color="text.secondary">
                  Model: <strong>{usage.model}</strong>
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Tokens: {formatTokens(usage.totalTokens)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Prompt: {formatTokens(usage.promptTokens)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Completion: {formatTokens(usage.completionTokens)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Cost: {formatCost(usage.estimatedCost)}
                </Typography>
              </Box>
            </Paper>
          )}
        </>
      )}

      {/* Stop confirmation dialog */}
      <StopReviewDialog
        open={stopDialogOpen}
        onClose={() => setStopDialogOpen(false)}
        onConfirm={handleStopConfirm}
      />
    </Box>
  );
}
