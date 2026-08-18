import Chip from '@mui/material/Chip';
import type { RiskLevel } from '@/types/api';
import { riskColor, riskLabel } from '@/utils/review-helpers';

export function RiskBadge({ risk }: { risk: RiskLevel | null }) {
  return (
    <Chip
      size="small"
      label={riskLabel(risk)}
      color={riskColor(risk)}
      variant="filled"
    />
  );
}
