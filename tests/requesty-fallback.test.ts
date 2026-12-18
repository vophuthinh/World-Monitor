import { afterEach, describe, expect, it, vi } from 'vitest';
import { callGroqChatCompletion } from '../server/lib/groq-intel';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('callGroqChatCompletion free fallback', () => {
  it('uses a Requesty free model when no Groq key is set, with enough max_tokens for reasoning', async () => {
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('REQUESTY_API_KEY', 'rqsty-test');
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'Chip AI đang khan hiếm trên thị trường.' } }], usage: { total_tokens: 90 } }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const r = await callGroqChatCompletion([{ role: 'user', content: 'hi' }], { maxTokens: 100 });
    expect(r?.provider).toBe('requesty');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://router.requesty.ai/v1/chat/completions');
    expect(JSON.parse(String(init.body)).max_tokens).toBe(1500);
  });
  it('returns null without any key', async () => {
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('REQUESTY_API_KEY', '');
    vi.stubGlobal('fetch', vi.fn());
    expect(await callGroqChatCompletion([{ role: 'user', content: 'hi' }])).toBeNull();
  });
});

describe('load spreading', () => {
  it('sends the call to the model with the least tokens used today', async () => {
    const { recordUsage } = await import('../server/lib/groq-budget');
    vi.stubEnv('GROQ_API_KEY', 'gsk-test');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('REQUESTY_API_KEY', 'rqsty-test');
    for (const m of ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b']) recordUsage(m, 50_000);
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'Trả lời đủ dài để được chấp nhận.' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const r = await callGroqChatCompletion([{ role: 'user', content: 'hi' }]);
    expect(r?.provider).toBe('requesty');
  });
});
