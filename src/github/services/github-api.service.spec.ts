import { Test, TestingModule } from '@nestjs/testing';
import { GithubApiService } from './github-api.service';
import { GithubConfigService } from './github-config.service';
import { GithubConfig } from '../interfaces/github-config.interface';
import {
  GithubResourceNotFoundException,
  GithubRateLimitExceededException,
  GithubApiException,
} from '../github.exceptions';

// Type helper for mocked fetch.
type FetchMock = jest.MockedFunction<typeof fetch>;

describe('GithubApiService', () => {
  let service: GithubApiService;
  let fetchMock: FetchMock;

  const mockConfig: GithubConfig = {
    apiUrl: 'https://api.github.com',
    authorizationHeader: 'Bearer test-token',
    authStrategy: 'PAT',
    maxPages: 50,
    perPage: 100,
  };

  const mockConfigService = {
    getConfig: jest.fn().mockReturnValue(mockConfig),
  };

  beforeEach(async () => {
    fetchMock = jest.fn() as FetchMock;
    global.fetch = fetchMock;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GithubApiService,
        { provide: GithubConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<GithubApiService>(GithubApiService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** Build a minimal OK Response. */
  function okResponse(body: unknown, headers: Record<string, string> = {}): Response {
    return {
      ok: true,
      status: 200,
      headers: new Headers(headers),
      json: () => Promise.resolve(body),
    } as Response;
  }

  /** Build an error Response. */
  function errorResponse(
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
  ): Response {
    return {
      ok: false,
      status,
      headers: new Headers(headers),
      json: () => Promise.resolve(body),
    } as Response;
  }

  describe('getPullRequest', () => {
    it('sends an authenticated GET request to the correct endpoint', async () => {
      fetchMock.mockResolvedValue(okResponse({ number: 42, title: 'Test' }));

      await service.getPullRequest('owner', 'repo', 42);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.github.com/repos/owner/repo/pulls/42');
      expect(init?.method).toBe('GET');
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        'Bearer test-token',
      );
    });

    it('returns the parsed JSON body', async () => {
      const body = { number: 42, title: 'Test PR' };
      fetchMock.mockResolvedValue(okResponse(body));

      const result = await service.getPullRequest('owner', 'repo', 42);

      expect(result).toEqual(body);
    });

    it('throws GithubResourceNotFoundException on 404', async () => {
      fetchMock.mockResolvedValue(
        errorResponse(404, { message: 'Not Found' }),
      );

      await expect(service.getPullRequest('owner', 'repo', 42)).rejects.toThrow(
        GithubResourceNotFoundException,
      );
    });

    it('throws GithubRateLimitExceededException on 403 with rate limit headers', async () => {
      fetchMock.mockResolvedValue(
        errorResponse(
          403,
          { message: 'rate limit exceeded' },
          {
            'x-ratelimit-remaining': '0',
            'x-ratelimit-reset': '1700000000',
          },
        ),
      );

      await expect(service.getPullRequest('owner', 'repo', 42)).rejects.toThrow(
        GithubRateLimitExceededException,
      );
    });

    it('throws GithubRateLimitExceededException on 429', async () => {
      fetchMock.mockResolvedValue(
        errorResponse(429, { message: 'too many requests' }),
      );

      await expect(service.getPullRequest('owner', 'repo', 42)).rejects.toThrow(
        GithubRateLimitExceededException,
      );
    });

    it('throws GithubApiException on 500', async () => {
      fetchMock.mockResolvedValue(
        errorResponse(500, { message: 'Server Error' }),
      );

      await expect(service.getPullRequest('owner', 'repo', 42)).rejects.toThrow(
        GithubApiException,
      );
    });

    it('throws GithubApiException on 403 without rate limit (e.g. forbidden)', async () => {
      fetchMock.mockResolvedValue(
        errorResponse(403, { message: 'Forbidden' }),
      );

      await expect(service.getPullRequest('owner', 'repo', 42)).rejects.toThrow(
        GithubApiException,
      );
    });
  });

  describe('getPullRequestFiles — pagination', () => {
    it('fetches a single page when there is no Link header', async () => {
      fetchMock.mockResolvedValue(okResponse([{ filename: 'a.ts' }]));

      const result = await service.getPullRequestFiles('owner', 'repo', 42);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result).toEqual([{ filename: 'a.ts' }]);
    });

    it('follows pagination via the Link header and aggregates results', async () => {
      // Page 1: has a next link
      fetchMock.mockResolvedValueOnce(
        okResponse(
          [{ filename: 'a.ts' }, { filename: 'b.ts' }],
          {
            link: '<https://api.github.com/repos/owner/repo/pulls/42/files?per_page=100&page=2>; rel="next", <https://api.github.com/repos/owner/repo/pulls/42/files?per_page=100&page=2>; rel="last"',
          },
        ),
      );
      // Page 2: no next link
      fetchMock.mockResolvedValueOnce(
        okResponse([{ filename: 'c.ts' }]),
      );

      const result = await service.getPullRequestFiles('owner', 'repo', 42);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(result).toEqual([
        { filename: 'a.ts' },
        { filename: 'b.ts' },
        { filename: 'c.ts' },
      ]);
    });

    it('stops paginating when maxPages is reached', async () => {
      // Override config to cap at 2 pages.
      mockConfigService.getConfig.mockReturnValueOnce({
        ...mockConfig,
        maxPages: 2,
      });
      mockConfigService.getConfig.mockReturnValue({
        ...mockConfig,
        maxPages: 2,
      });

      // Every response has a next link (infinite pages).
      fetchMock.mockResolvedValue(
        okResponse([{ filename: 'a.ts' }], {
          link: '<https://api.github.com/repos/owner/repo/pulls/42/files?per_page=100&page=999>; rel="next"',
        }),
      );

      const result = await service.getPullRequestFiles('owner', 'repo', 42);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(result).toEqual([{ filename: 'a.ts' }, { filename: 'a.ts' }]);
    });

    it('throws GithubResourceNotFoundException on 404', async () => {
      fetchMock.mockResolvedValue(
        errorResponse(404, { message: 'Not Found' }),
      );

      await expect(
        service.getPullRequestFiles('owner', 'repo', 42),
      ).rejects.toThrow(GithubResourceNotFoundException);
    });
  });

  describe('Link header parsing', () => {
    it('extracts the next URL from a complex Link header', async () => {
      const nextUrl = 'https://api.github.com/repos/o/r/pulls/1/files?page=3';
      fetchMock.mockResolvedValueOnce(
        okResponse([{ filename: 'a.ts' }], {
          link: `<${nextUrl}>; rel="next", <https://api.github.com/repos/o/r/pulls/1/files?page=5>; rel="last"`,
        }),
      );
      fetchMock.mockResolvedValueOnce(okResponse([{ filename: 'b.ts' }]));

      await service.getPullRequestFiles('o', 'r', 1);

      // Second call should use the extracted next URL.
      expect(fetchMock.mock.calls[1][0]).toBe(nextUrl);
    });
  });
});
