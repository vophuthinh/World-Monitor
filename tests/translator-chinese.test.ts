import { describe, expect, it, vi } from 'vitest';
import { callGroqChatCompletion } from '../server/lib/groq-intel';
import { VietnamTranslator } from '../server/lib/translator';

vi.mock('../server/lib/groq-intel', () => ({ callGroqChatCompletion: vi.fn() }));

describe('Chinese headline translation', () => {
  it('uses the LLM for Chinese titles and Google for the rest and for unanswered lines', async () => {
    vi.mocked(callGroqChatCompletion).mockResolvedValue({
      text: '1. Đạo diễn AI không còn được ưa chuộng', provider: 'groq-lpu', model: 'm', latencyMs: 1,
    });
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const q = new URL(url).searchParams.get('q')!;
      asked.push(q);
      return new Response(JSON.stringify([[[q.split('\n').map(() => 'bản dịch Google').join('\n')]]]));
    }));
    try {
      const out = await new VietnamTranslator().translateBatch(['AI导演不再吃香', 'Hello world', '市场逻辑']);
      expect(out).toEqual(['Đạo diễn AI không còn được ưa chuộng', 'bản dịch Google', 'bản dịch Google']);
      expect(asked.join('\n')).toBe('Hello world\n市场逻辑');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
