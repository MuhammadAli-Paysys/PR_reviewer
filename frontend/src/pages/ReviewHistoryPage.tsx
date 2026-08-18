import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Pagination from '@mui/material/Pagination';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Stack from '@mui/material/Stack';
import { useListReviewsQuery } from '@/store/api/reviewsApi';
import { ReviewStatus } from '@/types/api';
import { StatusBadge } from '@/components/StatusBadge';
import { RiskBadge } from '@/components/RiskBadge';
import { formatRelativeTime } from '@/utils/review-helpers';

const PAGE_SIZE = 10;

export function ReviewHistoryPage() {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [repoFilter, setRepoFilter] = useState('');
  const navigate = useNavigate();

  const { data, isLoading, isError } = useListReviewsQuery({
    page,
    limit: PAGE_SIZE,
    status: statusFilter ? (statusFilter as ReviewStatus) : undefined,
    repository: repoFilter.trim() || undefined,
  });

  const items = data?.items ?? [];

  return (
    <Box>
      <Typography variant="h4" gutterBottom>
        Review History
      </Typography>

      {/* Filters */}
      <Paper sx={{ p: 2, mb: 3 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            size="small"
            sx={{ minWidth: 140 }}
          >
            <MenuItem value="">All</MenuItem>
            <MenuItem value={ReviewStatus.QUEUED}>Queued</MenuItem>
            <MenuItem value={ReviewStatus.PROCESSING}>Processing</MenuItem>
            <MenuItem value={ReviewStatus.COMPLETED}>Completed</MenuItem>
            <MenuItem value={ReviewStatus.FAILED}>Failed</MenuItem>
          </TextField>
          <TextField
            label="Repository"
            placeholder="owner/repo"
            value={repoFilter}
            onChange={(e) => {
              setRepoFilter(e.target.value);
              setPage(1);
            }}
            size="small"
          />
        </Stack>
      </Paper>

      {/* List */}
      {isLoading ? (
        <Typography color="text.secondary">Loading…</Typography>
      ) : isError ? (
        <Typography color="error">Failed to load reviews.</Typography>
      ) : items.length === 0 ? (
        <Paper sx={{ p: 4, textAlign: 'center' }}>
          <Typography variant="body1" color="text.secondary" gutterBottom>
            No reviews found.
          </Typography>
          <Button
            variant="contained"
            onClick={() => navigate('/reviews/new')}
            sx={{ mt: 1 }}
          >
            Create a review
          </Button>
        </Paper>
      ) : (
        <>
          <Paper>
            <List>
              {items.map((item) => (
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

          {/* Pagination */}
          {data && data.totalPages > 1 && (
            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
              <Pagination
                count={data.totalPages}
                page={page}
                onChange={(_, p) => setPage(p)}
                color="primary"
              />
            </Box>
          )}
        </>
      )}
    </Box>
  );
}
