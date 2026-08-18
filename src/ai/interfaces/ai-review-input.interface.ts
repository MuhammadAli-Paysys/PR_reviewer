/**
 * Input for the AI review module.
 *
 * The user never constructs this directly — it is assembled internally
 * after URL parsing, GitHub API fetching, and diff processing.
 */
export interface AIReviewInput {
  repository: {
    owner: string;
    name: string;
  };

  pullRequest: {
    number: number;
    title: string;
    description?: string;
    baseBranch: string;
    headBranch: string;
  };

  chunk: {
    filePath: string;
    language: string;
    startLine: number;
    endLine: number;
    changedLines: number[];
    diff: string;
  };

  additionalContext?: string;
}
