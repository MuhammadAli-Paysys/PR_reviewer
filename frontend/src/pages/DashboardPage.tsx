import { useNavigate } from 'react-router-dom';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import Grid from '@mui/material/Grid2';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Divider from '@mui/material/Divider';
import AddCircleIcon from '@mui/icons-material/AddCircle';
import { useListReviewsQuery } from '@/store/api/reviewsApi';
import { StatusBadge } from '@/components/StatusBadge';
import { RiskBadge } from '@/components/RiskBadge';
import { formatRelativeTime } from '@/utils/review-helpers';

export function DashboardPage() {
  const { data, isLoading } = useListReviewsQuery({ limit: 5 });
  const navigate = useNavigate();

  const recent = data?.items ?? [];

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 4 }}>
        <Typography variant="h4">Dashboard</Typography>
        <Button
          variant="contained"
          startIcon={<AddCircleIcon />}
          onClick={() => navigate('/reviews/new')}
        >
          New Review
        </Button>
      </Box>

      {/* Stats */}
      <Grid container spacing={2} sx={{ mb: 4 }}>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Paper sx={{ p: 3 }}>
            <Typography variant="caption" color="text.secondary">
              Total Reviews
            </Typography>
            <Typography variant="h4">{data?.total ?? '—'}</Typography>
          </Paper>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Paper sx={{ p: 3 }}>
            <Typography variant="caption" color="text.secondary">
              Completed
            </Typography>
            <Typography variant="h4">
              {recent.filter((r) => r.status === 'COMPLETED').length}
            </Typography>
          </Paper>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Paper sx={{ p: 3 }}>
            <Typography variant="caption" color="text.secondary">
              In Progress
            </Typography>
            <Typography variant="h4">
              {recent.filter(
                (r) => r.status === 'QUEUED' || r.status === 'PROCESSING',
              ).length}
            </Typography>
          </Paper>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Paper sx={{ p: 3 }}>
            <Typography variant="caption" color="text.secondary">
              Failed
            </Typography>
            <Typography variant="h4">
              {recent.filter((r) => r.status === 'FAILED').length}
            </Typography>
          </Paper>
        </Grid>
      </Grid>

      {/* Recent reviews */}
      <Typography variant="h6" gutterBottom>
        Recent Reviews
      </Typography>
      <Divider sx={{ mb: 2 }} />

      {isLoading ? (
        <Typography color="text.secondary">Loading…</Typography>
      ) : recent.length === 0 ? (
        <Paper sx={{ p: 4, textAlign: 'center' }}>
          <Typography variant="body1" color="text.secondary" gutterBottom>
            No reviews yet.
          </Typography>
          <Button
            variant="contained"
            startIcon={<AddCircleIcon />}
            onClick={() => navigate('/reviews/new')}
            sx={{ mt: 1 }}
          >
            Create your first review
          </Button>
        </Paper>
      ) : (
        <Paper>
          <List>
            {recent.map((item) => (
              <ListItem key={item.id} disablePadding divider>
                <ListItemButton onClick={() => navigate(`/reviews/${item.id}`)}>
                  <ListItemText
                    primary={
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography variant="body1" fontWeight={500} noWrap>
                          {item.pullRequest.title}
                        </Typography>
                        <StatusBadge status={item.status} />
                        {item.status === 'COMPLETED' && <RiskBadge risk={item.riskLevel} />}
                      </Box>
                    }
                    secondary={
                      <Typography variant="body2" color="text.secondary">
                        {item.pullRequest.repository} #{item.pullRequest.number} ·{' '}
                        {formatRelativeTime(item.createdAt)}
                      </Typography>
                    }
                  />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        </Paper>
      )}
    </Box>
  );
}
