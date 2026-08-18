/*
  Warnings:

  - The primary key for the `github_installations` table will be changed. If it partially fails, the table could be left without primary key constraint.

*/
-- DropForeignKey
ALTER TABLE "repositories" DROP CONSTRAINT "repositories_installationId_fkey";

-- AlterTable
ALTER TABLE "github_installations" DROP CONSTRAINT "github_installations_pkey",
ALTER COLUMN "installationId" SET DATA TYPE BIGINT,
ADD CONSTRAINT "github_installations_pkey" PRIMARY KEY ("installationId");

-- AlterTable
ALTER TABLE "pull_requests" ALTER COLUMN "githubPullRequestId" SET DATA TYPE BIGINT;

-- AlterTable
ALTER TABLE "repositories" ALTER COLUMN "githubRepositoryId" SET DATA TYPE BIGINT,
ALTER COLUMN "installationId" SET DATA TYPE BIGINT;

-- AddForeignKey
ALTER TABLE "repositories" ADD CONSTRAINT "repositories_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "github_installations"("installationId") ON DELETE SET NULL ON UPDATE CASCADE;
