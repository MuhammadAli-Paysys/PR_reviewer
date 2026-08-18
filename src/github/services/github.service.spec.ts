import { Test, TestingModule } from '@nestjs/testing';
import { GithubService } from './github.service';
import { GithubApiService } from './github-api.service';
import { GithubApiPullRequestResponse, GithubApiFileDiffResponse } from '../interfaces/github-api-responses.interface';

describe('GithubService', () => {
  let service: GithubService;
  let apiService: jest.Mocked<GithubApiService>;

  const mockRawPr: GithubApiPullRequestResponse = {
    id: 12345,
    number: 42,
    title: 'Fix: resolve race condition',
    body: 'This PR fixes a race condition in the queue processor.',
    state: 'open',
    html_url: 'https://github.com/owner/repo/pull/42',
    user: { login: 'octocat' },
    base: { ref: 'main', sha: 'abc123' },
    head: { ref: 'fix/race', sha: 'def456' },
  };

  const mockRawFiles: GithubApiFileDiffResponse[] = [
    {
      filename: 'src/processor.ts',
      status: 'modified',
      additions: 10,
      deletions: 3,
      changes: 13,
      patch: '@@ -1,5 +1,12 @@\n+new line',
    },
    {
      filename: 'README.md',
      status: 'modified',
      additions: 1,
      deletions: 0,
      changes: 1,
      patch: '@@ -1 +1,2 @@\n+text',
    },
  ];

  beforeEach(async () => {
    const mockApiService = {
      getPullRequest: jest.fn(),
      getPullRequestFiles: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GithubService,
        { provide: GithubApiService, useValue: mockApiService },
      ],
    }).compile();

    service = module.get<GithubService>(GithubService);
    apiService = module.get(GithubApiService) as jest.Mocked<GithubApiService>;
  });

  describe('getPullRequestMetadata', () => {
    it('maps a raw GitHub PR response to the domain interface', async () => {
      apiService.getPullRequest.mockResolvedValue(mockRawPr);

      const result = await service.getPullRequestMetadata('owner', 'repo', 42);

      expect(result).toEqual({
        githubId: 12345,
        number: 42,
        title: 'Fix: resolve race condition',
        description: 'This PR fixes a race condition in the queue processor.',
        state: 'open',
        baseBranch: 'main',
        headBranch: 'fix/race',
        baseSha: 'abc123',
        headSha: 'def456',
        author: 'octocat',
        htmlUrl: 'https://github.com/owner/repo/pull/42',
      });
    });

    it('defaults description to empty string when body is null', async () => {
      apiService.getPullRequest.mockResolvedValue({ ...mockRawPr, body: null });

      const result = await service.getPullRequestMetadata('owner', 'repo', 42);

      expect(result.description).toBe('');
    });

    it('defaults author to "unknown" when user is null', async () => {
      apiService.getPullRequest.mockResolvedValue({ ...mockRawPr, user: null });

      const result = await service.getPullRequestMetadata('owner', 'repo', 42);

      expect(result.author).toBe('unknown');
    });

    it('propagates errors from the API service', async () => {
      const error = new Error('Not found');
      apiService.getPullRequest.mockRejectedValue(error);

      await expect(
        service.getPullRequestMetadata('owner', 'repo', 42),
      ).rejects.toThrow('Not found');
    });
  });

  describe('getPullRequestFiles', () => {
    it('maps raw file diffs to the domain interface', async () => {
      apiService.getPullRequestFiles.mockResolvedValue(mockRawFiles);

      const result = await service.getPullRequestFiles('owner', 'repo', 42);

      expect(result).toEqual([
        {
          filename: 'src/processor.ts',
          status: 'modified',
          additions: 10,
          deletions: 3,
          changes: 13,
          patch: '@@ -1,5 +1,12 @@\n+new line',
        },
        {
          filename: 'README.md',
          status: 'modified',
          additions: 1,
          deletions: 0,
          changes: 1,
          patch: '@@ -1 +1,2 @@\n+text',
        },
      ]);
    });

    it('preserves null patches (large diffs)', async () => {
      apiService.getPullRequestFiles.mockResolvedValue([
        { ...mockRawFiles[0], patch: null },
      ]);

      const result = await service.getPullRequestFiles('owner', 'repo', 42);

      expect(result[0].patch).toBeNull();
    });

    it('returns an empty array when there are no files', async () => {
      apiService.getPullRequestFiles.mockResolvedValue([]);

      const result = await service.getPullRequestFiles('owner', 'repo', 42);

      expect(result).toEqual([]);
    });

    it('propagates errors from the API service', async () => {
      apiService.getPullRequestFiles.mockRejectedValue(new Error('Rate limited'));

      await expect(
        service.getPullRequestFiles('owner', 'repo', 42),
      ).rejects.toThrow('Rate limited');
    });
  });
});
