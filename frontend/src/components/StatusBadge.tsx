import Chip from '@mui/material/Chip';
import { ReviewStatus } from '@/types/api';
import { statusLabel } from '@/utils/review-helpers';

const colorMap: Record<ReviewStatus, 'default' | 'info' | 'success' | 'error'> = {
  [ReviewStatus.QUEUED]: 'default',
  [ReviewStatus.PROCESSING]: 'info',
  [ReviewStatus.COMPLETED]: 'success',
  [ReviewStatus.FAILED]: 'error',
};

export function StatusBadge({ status }: { status: ReviewStatus }) {
  return (
    <Chip
      size="small"
      label={statusLabel(status)}
      color={colorMap[status]}
      variant="outlined"
    />
  );
}
