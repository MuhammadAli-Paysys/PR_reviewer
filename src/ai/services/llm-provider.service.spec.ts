import { LLMProvider } from './llm-provider.service';
import { AIProviderError, AIConfigError, AIResponseValidationError } from '../ai.errors';
import type { ChatCompletionResponse } from './llm-provider.service';

// Helper to access the private interface type at runtime
interface ChatCompletionResponseLike {
  choices: Array<{ message: { content: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

describe('LLMProvider', () => {
  const ORIGINAL_ENV = { ...process.env };
  let fetchMock: jest.Mock;

  beforeEach(() => {
    process.env = {
      ...ORIGINAL_ENV,
      LLM_API_KEY: 'test-key-123',
      LLM_MODEL: 'gpt-4o-test',
      LLM_MAX_TOKENS: '2048',
      LLM_TEMPERATURE: '0',
      LLM_MAX_RETRIES: '2',
      LLM_RETRY_BASE_DELAY_MS: '10',
      LLM_TIMEOUT_MS: '5000',
      LLM_API_ENDPOINT: 'https://test.example.com/v1/chat/completions',
    };

    fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  const mockSuccessResponse = (
    content: string,
    usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } = {},
  ): ChatCompletionResponseLike => ({
    choices: [{ message: { content } }],
    usage,
  });

  const jsonResponse = (obj: unknown): Response => {
    return {
      ok: true,
      status: 200,
      json: async () => obj,
      text: async () => JSON.stringify(obj),
    } as unknown as Response;
  };

  const errorResponse = (status: number, body = 'error'): Response => {
    return {
      ok: false,
      status,
      json: async () => ({ error: body }),
      text: async () => body,
    } as unknown as Response;
  };

  // -----------------------------------------------------------------------
  // Configuration
  // -----------------------------------------------------------------------

  describe('configuration', () => {
    it('throws AIConfigError when LLM_API_KEY is missing', () => {
      delete process.env['LLM_API_KEY'];
      expect(() => new LLMProvider()).toThrow(AIConfigError);
    });

    it('throws AIConfigError when LLM_API_KEY is empty', () => {
      process.env['LLM_API_KEY'] = '';
      expect(() => new LLMProvider()).toThrow(AIConfigError);
    });

    it('throws AIConfigError when LLM_MODEL is missing', () => {
      delete process.env['LLM_MODEL'];
      expect(() => new LLMProvider()).toThrow(AIConfigError);
    });

    it('throws AIConfigError when LLM_MODEL is empty', () => {
      process.env['LLM_MODEL'] = '';
      expect(() => new LLMProvider()).toThrow(AIConfigError);
    });

    it('uses default endpoint when LLM_API_ENDPOINT is not set', () => {
      delete process.env['LLM_API_ENDPOINT'];
      const provider = new LLMProvider();
      // Just verify it can be constructed — endpoint is private
      expect(provider).toBeDefined();
    });

    it('uses default max tokens when env var is not set', () => {
      delete process.env['LLM_MAX_TOKENS'];
      const provider = new LLMProvider();
      expect(provider.getConfig().maxTokens).toBe(4096);
    });

    it('uses default temperature when env var is not set', () => {
      delete process.env['LLM_TEMPERATURE'];
      const provider = new LLMProvider();
      expect(provider.getConfig().temperature).toBe(0);
    });

    it('uses default timeout when env var is not set', () => {
      delete process.env['LLM_TIMEOUT_MS'];
      const provider = new LLMProvider();
      expect(provider.getConfig().timeoutMs).toBe(120000);
    });

    it('parses numeric config values from env', () => {
      const provider = new LLMProvider();
      expect(provider.getConfig().maxTokens).toBe(2048);
      expect(provider.getConfig().temperature).toBe(0);
      expect(provider.getConfig().maxRetries).toBe(2);
      expect(provider.getConfig().retryBaseDelayMs).toBe(10);
      expect(provider.getConfig().timeoutMs).toBe(5000);
    });

    it('falls back to defaults for invalid numeric values', () => {
      process.env['LLM_MAX_TOKENS'] = 'not-a-number';
      const provider = new LLMProvider();
      expect(provider.getConfig().maxTokens).toBe(4096);
    });
  });

  // -----------------------------------------------------------------------
  // review() — happy path
  // -----------------------------------------------------------------------

  describe('review — success', () => {
    it('returns parsed JSON response and token usage', async () => {
      const findings = { findings: [] };
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          mockSuccessResponse(JSON.stringify(findings), {
            prompt_tokens: 100,
            completion_tokens: 50,
            total_tokens: 150,
          }),
        ),
      );

      const provider = new LLMProvider();
      const result = await provider.review('system prompt', 'user prompt');

      expect(result.response).toEqual(findings);
      expect(result.usage.promptTokens).toBe(100);
      expect(result.usage.completionTokens).toBe(50);
      expect(result.usage.totalTokens).toBe(150);
      expect(result.model).toBe('gpt-4o-test');
    });

    it('computes totalTokens when not provided by API', async () => {
      const findings = { findings: [] };
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          mockSuccessResponse(JSON.stringify(findings), {
            prompt_tokens: 80,
            completion_tokens: 40,
          }),
        ),
      );

      const provider = new LLMProvider();
      const result = await provider.review('sys', 'usr');

      expect(result.usage.totalTokens).toBe(120);
    });

    it('defaults token usage to 0 when not provided', async () => {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(mockSuccessResponse(JSON.stringify({ findings: [] }))),
      );

      const provider = new LLMProvider();
      const result = await provider.review('sys', 'usr');

      expect(result.usage.promptTokens).toBe(0);
      expect(result.usage.completionTokens).toBe(0);
      expect(result.usage.totalTokens).toBe(0);
    });

    it('sends correct request body to the API', async () => {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(mockSuccessResponse(JSON.stringify({ findings: [] }))),
      );

      const provider = new LLMProvider();
      await provider.review('my system prompt', 'my user prompt');

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(url).toBe('https://test.example.com/v1/chat/completions');
      const body = JSON.parse((init as RequestInit).body as string);
      expect(body.model).toBe('gpt-4o-test');
      expect(body.messages).toEqual([
        { role: 'system', content: 'my system prompt' },
        { role: 'user', content: 'my user prompt' },
      ]);
      expect(body.temperature).toBe(0);
      expect(body.max_tokens).toBe(2048);
      expect(body.response_format).toEqual({ type: 'json_object' });
    });

    it('sends Authorization header with API key', async () => {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(mockSuccessResponse(JSON.stringify({ findings: [] }))),
      );

      const provider = new LLMProvider();
      await provider.review('sys', 'usr');

      const init = fetchMock.mock.calls[0]![1] as RequestInit;
      expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer test-key-123');
    });

    it('strips markdown fences from completion content', async () => {
      const json = JSON.stringify({ findings: [] });
      fetchMock.mockResolvedValueOnce(
        jsonResponse(mockSuccessResponse('```json\n' + json + '\n```')),
      );

      const provider = new LLMProvider();
      const result = await provider.review('sys', 'usr');

      expect(result.response).toEqual({ findings: [] });
    });
  });

  // -----------------------------------------------------------------------
  // review() — error handling
  // -----------------------------------------------------------------------

  describe('review — errors', () => {
    it('throws AIProviderError when completion content is null', async () => {
      fetchMock.mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: null } }],
        } as unknown as ChatCompletionResponse),
      );

      const provider = new LLMProvider();
      await expect(provider.review('sys', 'usr')).rejects.toThrow(AIProviderError);
    });

    it('throws AIResponseValidationError when completion is not valid JSON', async () => {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(mockSuccessResponse('not json at all')),
      );

      const provider = new LLMProvider();
      await expect(provider.review('sys', 'usr')).rejects.toThrow(AIResponseValidationError);
    });

    it('throws AIProviderError on 401 (non-retryable)', async () => {
      fetchMock.mockResolvedValue(errorResponse(401, 'Unauthorized'));

      const provider = new LLMProvider();
      await expect(provider.review('sys', 'usr')).rejects.toThrow(AIProviderError);
      expect(fetchMock).toHaveBeenCalledTimes(1); // no retry
    });

    it('throws AIProviderError on 400 (non-retryable)', async () => {
      fetchMock.mockResolvedValue(errorResponse(400, 'Bad Request'));

      const provider = new LLMProvider();
      await expect(provider.review('sys', 'usr')).rejects.toThrow(AIProviderError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('retries on 429 and succeeds on second attempt', async () => {
      fetchMock
        .mockResolvedValueOnce(errorResponse(429, 'Rate limited'))
        .mockResolvedValueOnce(
          jsonResponse(mockSuccessResponse(JSON.stringify({ findings: [] }))),
        );

      const provider = new LLMProvider();
      const result = await provider.review('sys', 'usr');

      expect(result.response).toEqual({ findings: [] });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('retries on 500 and succeeds on second attempt', async () => {
      fetchMock
        .mockResolvedValueOnce(errorResponse(500, 'Server Error'))
        .mockResolvedValueOnce(
          jsonResponse(mockSuccessResponse(JSON.stringify({ findings: [] }))),
        );

      const provider = new LLMProvider();
      const result = await provider.review('sys', 'usr');

      expect(result.response).toEqual({ findings: [] });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('retries on 503 and fails after max retries', async () => {
      fetchMock.mockResolvedValue(errorResponse(503, 'Unavailable'));

      const provider = new LLMProvider();
      await expect(provider.review('sys', 'usr')).rejects.toThrow(AIProviderError);
      // maxRetries=2 → 3 total attempts
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('retries on network error', async () => {
      fetchMock
        .mockRejectedValueOnce(new TypeError('fetch failed'))
        .mockResolvedValueOnce(
          jsonResponse(mockSuccessResponse(JSON.stringify({ findings: [] }))),
        );

      const provider = new LLMProvider();
      const result = await provider.review('sys', 'usr');

      expect(result.response).toEqual({ findings: [] });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('does not retry on 4xx (except 429)', async () => {
      fetchMock.mockResolvedValue(errorResponse(422, 'Unprocessable'));

      const provider = new LLMProvider();
      await expect(provider.review('sys', 'usr')).rejects.toThrow(AIProviderError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('includes status code in AIProviderError for HTTP errors', async () => {
      fetchMock.mockResolvedValue(errorResponse(403, 'Forbidden'));

      const provider = new LLMProvider();
      try {
        await provider.review('sys', 'usr');
        fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(AIProviderError);
        expect((err as AIProviderError).statusCode).toBe(403);
      }
    });
  });
});
