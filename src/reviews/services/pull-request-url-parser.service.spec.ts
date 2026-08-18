import { Test, TestingModule } from '@nestjs/testing';
import { PullRequestUrlParserService } from './pull-request-url-parser.service';

describe('PullRequestUrlParserService', () => {
  let service: PullRequestUrlParserService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PullRequestUrlParserService],
    }).compile();

    service = module.get<PullRequestUrlParserService>(
      PullRequestUrlParserService,
    );
  });

  describe('parse — valid URLs', () => {
    const validCases: Array<{
      label: string;
      url: string;
      expected: { owner: string; repository: string; pullRequestNumber: number };
    }> = [
      {
        label: 'facebook/react #123',
        url: 'https://github.com/facebook/react/pull/123',
        expected: { owner: 'facebook', repository: 'react', pullRequestNumber: 123 },
      },
      {
        label: 'nestjs/nest #4567',
        url: 'https://github.com/nestjs/nest/pull/4567',
        expected: { owner: 'nestjs', repository: 'nest', pullRequestNumber: 4567 },
      },
      {
        label: 'owner with dots and dashes',
        url: 'https://github.com/my-org.io/repo-name/pull/1',
        expected: { owner: 'my-org.io', repository: 'repo-name', pullRequestNumber: 1 },
      },
      {
        label: 'trailing slash',
        url: 'https://github.com/owner/repo/pull/42/',
        expected: { owner: 'owner', repository: 'repo', pullRequestNumber: 42 },
      },
      {
        label: 'large PR number',
        url: 'https://github.com/owner/repo/pull/999999999',
        expected: { owner: 'owner', repository: 'repo', pullRequestNumber: 999999999 },
      },
    ];

    it.each(validCases)('parses $label', ({ url, expected }) => {
      const result = service.parse(url);
      expect(result).toEqual(expected);
    });
  });

  describe('parse — invalid URLs', () => {
    const invalidCases: Array<{ label: string; url: unknown }> = [
      { label: 'empty string', url: '' },
      { label: 'whitespace only', url: '   ' },
      { label: 'not a string (number)', url: 12345 },
      { label: 'not a string (null)', url: null },
      { label: 'not a string (undefined)', url: undefined },
      { label: 'random invalid string', url: 'invalid string' },
      { label: 'missing pull segment', url: 'https://github.com/facebook/react' },
      { label: 'issues URL instead of pull', url: 'https://github.com/facebook/react/issues/123' },
      { label: 'missing PR number', url: 'https://github.com/facebook/react/pull/' },
      { label: 'PR number zero', url: 'https://github.com/facebook/react/pull/0' },
      { label: 'PR number negative', url: 'https://github.com/facebook/react/pull/-1' },
      { label: 'PR number decimal', url: 'https://github.com/facebook/react/pull/1.5' },
      { label: 'PR number with text', url: 'https://github.com/facebook/react/pull/abc' },
      { label: 'PR number with leading zeros', url: 'https://github.com/facebook/react/pull/007' },
      { label: 'gitlab host', url: 'https://gitlab.com/user/repository/merge_requests/12' },
      { label: 'bitbucket host', url: 'https://bitbucket.org/user/repo/pull-requests/12' },
      { label: 'http instead of https', url: 'http://github.com/facebook/react/pull/123' },
      { label: 'extra path segment', url: 'https://github.com/facebook/react/pull/123/extra' },
      { label: 'missing repo name', url: 'https://github.com/facebook/pull/123' },
      { label: 'with query string', url: 'https://github.com/facebook/react/pull/123?diff=1' },
      { label: 'with fragment', url: 'https://github.com/facebook/react/pull/123#discussion' },
    ];

    it.each(invalidCases)('throws for $label', ({ url }) => {
      expect(() => service.parse(url as string)).toThrow(Error);
    });
  });

  describe('parse — error messages are descriptive', () => {
    it('mentions the unsupported host', () => {
      expect(() =>
        service.parse('https://gitlab.com/user/repo/merge_requests/12'),
      ).toThrow(/Unsupported host 'gitlab\.com'/);
    });

    it('mentions issues vs pull', () => {
      expect(() =>
        service.parse('https://github.com/facebook/react/issues/123'),
      ).toThrow(/'pull'/);
    });

    it('mentions positive integer for zero', () => {
      expect(() =>
        service.parse('https://github.com/facebook/react/pull/0'),
      ).toThrow(/positive integer/);
    });
  });
});
