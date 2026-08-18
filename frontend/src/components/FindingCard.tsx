import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Chip from '@mui/material/Chip';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Link from '@mui/material/Link';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import type { ReviewFinding } from '@/types/api';
import {
  severityColor,
  severityLabel,
  categoryLabel,
} from '@/utils/review-helpers';

export function FindingCard({ finding }: { finding: ReviewFinding }) {
  const location =
    finding.line != null
      ? `${finding.filePath}:${finding.line}`
      : finding.filePath;

  const copySuggestion = () => {
    if (finding.suggestion) {
      navigator.clipboard.writeText(finding.suggestion);
    }
  };

  return (
    <Card variant="outlined" sx={{ mb: 2 }}>
      <CardHeader
        avatar={
          <Chip
            size="small"
            label={severityLabel(finding.severity)}
            color={severityColor(finding.severity)}
            variant="filled"
          />
        }
        title={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="subtitle1" component="span" fontWeight={600}>
              {finding.title}
            </Typography>
            <Chip
              size="small"
              label={categoryLabel(finding.category)}
              variant="outlined"
              sx={{ opacity: 0.8 }}
            />
          </Box>
        }
        subheader={
          <Link
            component="span"
            variant="body2"
            sx={{
              fontFamily: 'monospace',
              cursor: 'default',
              textDecoration: 'none',
            }}
          >
            {location}
          </Link>
        }
        sx={{ pb: 1 }}
      />
      <CardContent sx={{ pt: 0 }}>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {finding.description}
        </Typography>
        {finding.suggestion && (
          <Box
            sx={{
              mt: 1,
              p: 1.5,
              bgcolor: 'background.default',
              borderRadius: 1,
              border: '1px solid',
              borderColor: 'divider',
              position: 'relative',
            }}
          >
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                mb: 0.5,
              }}
            >
              <Typography variant="caption" color="text.secondary" fontWeight={600}>
                Suggested fix
              </Typography>
              <Tooltip title="Copy suggestion">
                <IconButton size="small" onClick={copySuggestion} sx={{ p: 0.5 }}>
                  <ContentCopyIcon fontSize="inherit" />
                </IconButton>
                </Tooltip>
              </Box>
            <Typography
              variant="body2"
              component="pre"
              sx={{
                fontFamily: 'monospace',
                fontSize: '0.8rem',
                whiteSpace: 'pre-wrap',
                m: 0,
                overflowX: 'auto',
              }}
            >
              {finding.suggestion}
            </Typography>
          </Box>
        )}
        <Box sx={{ mt: 1, display: 'flex', justifyContent: 'flex-end' }}>
          <Typography variant="caption" color="text.secondary">
            confidence: {(finding.confidence * 100).toFixed(0)}%
          </Typography>
        </Box>
      </CardContent>
    </Card>
  );
}
