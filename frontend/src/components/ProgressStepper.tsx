import Box from '@mui/material/Box';
import Stepper from '@mui/material/Stepper';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Typography from '@mui/material/Typography';
import { ReviewStatus } from '@/types/api';
import { progressSteps } from '@/utils/review-helpers';

export function ProgressStepper({ status }: { status: ReviewStatus }) {
  const steps = progressSteps(status);
  const activeStep = steps.filter((s) => s.reached && !s.failed).length - 1;
  const hasFailed = steps.some((s) => s.failed);

  return (
    <Box sx={{ width: '100%', mb: 3 }}>
      <Stepper activeStep={hasFailed ? activeStep : activeStep + 1} alternativeLabel>
        {steps.map((step) => (
          <Step key={step.label} completed={step.reached && !step.failed}>
            <StepLabel
              error={step.failed}
              sx={
                step.reached && !step.failed
                  ? { '& .MuiStepLabel-label': { color: 'success.main' } }
                  : undefined
              }
            >
              {step.label}
            </StepLabel>
          </Step>
        ))}
      </Stepper>
      {hasFailed && (
        <Typography color="error" align="center" sx={{ mt: 1 }}>
          Review failed during processing
        </Typography>
      )}
    </Box>
  );
}
