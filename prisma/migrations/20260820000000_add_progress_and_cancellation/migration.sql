-- AlterEnum: Added the `STOPPING` and `STOPPED` values to the `ReviewStatus` enum.
-- This is a purely additive change — no existing rows are affected.

ALTER TYPE "ReviewStatus" ADD VALUE IF NOT EXISTS 'STOPPING';
ALTER TYPE "ReviewStatus" ADD VALUE IF NOT EXISTS 'STOPPED';

-- CreateEnum: Create the `ReviewStage` enum for granular pipeline stages.
CREATE TYPE "ReviewStage" AS ENUM (
  'QUEUED',
  'INITIALIZING',
  'FETCHING_PULL_REQUEST',
  'FETCHING_FILES',
  'PROCESSING_DIFF',
  'ANALYZING',
  'VALIDATING',
  'GENERATING_SUMMARY',
  'SAVING_RESULTS',
  'COMPLETED',
  'STOPPING',
  'STOPPED',
  'FAILED'
);

-- AlterTable: Add cancellation and progress tracking columns to the `reviews` table.
ALTER TABLE "reviews" ADD COLUMN "cancelRequested" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "reviews" ADD COLUMN "currentStage" "ReviewStage";
ALTER TABLE "reviews" ADD COLUMN "progress" INTEGER NOT NULL DEFAULT 0;

-- CreateTable: Create the `review_progress_events` table for user-facing progress events.
CREATE TABLE "review_progress_events" (
  "id" TEXT NOT NULL,
  "reviewId" TEXT NOT NULL,
  "stage" "ReviewStage" NOT NULL,
  "message" TEXT NOT NULL,
  "progress" INTEGER NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "review_progress_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: Indexes for efficient progress-event lookups.
CREATE INDEX "review_progress_events_reviewId_idx" ON "review_progress_events"("reviewId");
CREATE INDEX "review_progress_events_stage_idx" ON "review_progress_events"("stage");

-- AddForeignKey: Link progress events to reviews with cascade delete.
ALTER TABLE "review_progress_events"
  ADD CONSTRAINT "review_progress_events_reviewId_fkey"
  FOREIGN KEY ("reviewId") REFERENCES "reviews"("id") ON DELETE CASCADE;
