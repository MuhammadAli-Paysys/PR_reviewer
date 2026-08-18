import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import Paper from '@mui/material/Paper';
import InputAdornment from '@mui/material/InputAdornment';
import GitHubIcon from '@mui/icons-material/GitHub';
import SendIcon from '@mui/icons-material/Send';
import { useCreateReviewMutation } from '@/store/api/reviewsApi';
import { isValidPrUrl } from '@/utils/review-helpers';

export function CreateReviewPage() {
  const [url, setUrl] = useState('');
  const [touched, setTouched] = useState(false);
  const [createReview, { isLoading, error }] = useCreateReviewMutation();
  const navigate = useNavigate();

  const trimmed = url.trim();
  const isInvalid = touched && trimmed.length > 0 && !isValidPrUrl(trimmed);
  const canSubmit = trimmed.length > 0 && !isInvalid && !isLoading;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    try {
      const result = await createReview({ pullRequestUrl: trimmed }).unwrap();
      navigate(`/reviews/${result.id}`);
    } catch {
      /* error surfaced via RTK Query `error` */
    }
  };

  // Extract a human-friendly error message from the RTK Query error
  let errorMessage: string | null = null;
  if (error) {
    if ('status' in error) {
      const status = error.status;
      if (status === 404) {
        errorMessage = 'Pull request not found. The repository may be private or the PR may not exist.';
      } else if (status === 400) {
        errorMessage = 'Invalid pull request URL. Please check the URL and try again.';
      } else if (status === 429) {
        errorMessage = 'Too many requests. Please wait a moment and try again.';
      } else if (typeof status === 'number' && status >= 500) {
        errorMessage = 'Server error. Please try again later.';
      } else {
        errorMessage = 'Failed to create review. Please try again.';
      }
    } else {
      errorMessage = 'Network error. Please check your connection and try again.';
    }
  }

  return (
    <Box sx={{ maxWidth: 640, mx: 'auto' }}>
      <Typography variant="h4" gutterBottom>
        Review a Pull Request
      </Typography>
      <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
        Paste a GitHub pull request URL and let AI analyze the code for security,
        performance, correctness, and more.
      </Typography>

      <Paper sx={{ p: 4 }}>
        <TextField
          fullWidth
          label="GitHub Pull Request URL"
          placeholder="https://github.com/owner/repo/pull/123"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => setTouched(true)}
          error={isInvalid}
          helperText={
            isInvalid
              ? 'Enter a valid GitHub PR URL (e.g. https://github.com/owner/repo/pull/123)'
              : ' '
          }
          disabled={isLoading}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canSubmit) handleSubmit();
          }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <GitHubIcon />
              </InputAdornment>
            ),
          }}
        />

        {errorMessage && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {errorMessage}
          </Alert>
        )}

        <Box sx={{ mt: 3, display: 'flex', justifyContent: 'flex-end' }}>
          <Button
            variant="contained"
            size="large"
            startIcon={<SendIcon />}
            onClick={handleSubmit}
            disabled={!canSubmit}
            loading={isLoading}
          >
            Review Pull Request
          </Button>
        </Box>
      </Paper>

      <Typography variant="body2" color="text.secondary" sx={{ mt: 3, textAlign: 'center' }}>
        The review typically takes 30–90 seconds depending on PR size.
      </Typography>
    </Box>
  );
}
