import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Chip from '@mui/material/Chip';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import PendingIcon from '@mui/icons-material/Pending';
import StopCircleIcon from '@mui/icons-material/StopCircle';
import type { ReviewProgressEvent } from '@/types/api';
import { ReviewStage } from '@/types/api';
import { formatRelativeTime } from '@/utils/review-helpers';

interface ProgressFeedProps {
  events: ReviewProgressEvent[];
}

/**
 * Map a `ReviewStage` to a human-readable label for the activity feed.
 */
function stageLabel(stage: ReviewStage): string {
  switch (stage) {
    case ReviewStage.QUEUED:
      return 'Queued';
    case ReviewStage.INITIALIZING:
      return 'Initializing';
    case ReviewStage.FETCHING_PULL_REQUEST:
      return 'Fetching PR';
    case ReviewStage.FETCHING_FILES:
      return 'Fetching Files';
    case ReviewStage.PROCESSING_DIFF:
      return 'Processing Diff';
    case ReviewStage.ANALYZING:
      return 'Analyzing';
    case ReviewStage.VALIDATING:
      return 'Validating';
    case ReviewStage.GENERATING_SUMMARY:
      return 'Summarizing';
    case ReviewStage.SAVING_RESULTS:
      return 'Saving';
    case ReviewStage.COMPLETED:
      return 'Completed';
    case ReviewStage.STOPPING:
      return 'Stopping';
    case ReviewStage.STOPPED:
      return 'Stopped';
    case ReviewStage.FAILED:
      return 'Failed';
    default:
      return stage;
  }
}

/**
 * Choose an icon for a progress event based on its stage.
 */
function stageIcon(stage: ReviewStage) {
  switch (stage) {
    case ReviewStage.COMPLETED:
      return <CheckCircleIcon color="success" fontSize="small" />;
    case ReviewStage.FAILED:
      return <ErrorIcon color="error" fontSize="small" />;
    case ReviewStage.STOPPED:
    case ReviewStage.STOPPING:
      return <StopCircleIcon color="warning" fontSize="small" />;
    default:
      return <PendingIcon color="action" fontSize="small" />;
  }
}

/**
 * Activity feed showing user-facing progress events for a review.
 *
 * Events are displayed most-recent-first (as returned by the API).
 * Each entry shows the stage label, message, and relative timestamp.
 */
export function ProgressFeed({ events }: ProgressFeedProps) {
  if (events.length === 0) {
    return (
      <Box sx={{ py: 2, textAlign: 'center' }}>
        <Typography variant="body2" color="text.secondary">
          No activity yet.
        </Typography>
      </Box>
    );
  }

  return (
    <List dense sx={{ maxHeight: 300, overflowY: 'auto' }}>
      {events.map((event) => (
        <ListItem key={event.id} alignItems="flex-start">
          <ListItemIcon sx={{ minWidth: 32, mt: 0.5 }}>
            {stageIcon(event.stage)}
          </ListItemIcon>
          <ListItemText
            primary={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Chip
                  size="small"
                  label={stageLabel(event.stage)}
                  variant="outlined"
                  sx={{ height: 20, fontSize: '0.7rem' }}
                />
                <Typography variant="body2" component="span">
                  {event.message}
                </Typography>
              </Box>
            }
            secondary={
              <Typography variant="caption" color="text.secondary">
                {formatRelativeTime(event.createdAt)} · {event.progress}%
              </Typography>
            }
          />
        </ListItem>
      ))}
    </List>
  );
}
