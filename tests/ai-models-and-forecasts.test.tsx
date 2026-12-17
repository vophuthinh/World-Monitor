// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiForecastsSection } from '../client/src/components/right-panel/AiForecastsSection';
import { AiModelsRadarPanel, formatContextWindow } from '../client/src/components/right-panel/AiModelsRadarPanel';
import TechCyberTab from '../client/src/components/right-panel/TechCyberTab';
import {
  HF_TRENDING_MODELS_URL,
  NCA_VN_NEWS_JSON_URL,
  OPENROUTER_MODELS_URL,
  fetchTechCyberIntelligence,
  normalizeHfTrendingModels,
  normalizeOpenRouterModels,
} from '../server/collectors/tech-cyber-intel';
import { buildProductionRuntime } from '../server/index';
import { resetHostGuard } from '../server/lib/http';
import type { AiForecastsSnapshot, TechCyberSnapshot } from '../shared/types';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetHostGuard();
});

describe('Slice 7: OpenRouter Frontier Models & HuggingFace Hub Trending Open-Weight Models', () => {
  it('converts OpenRouter per-token USD strings to per-1M USD, filters meta-routers/negatives/colon suffixes, and sorts top 12 newest', () => {
    const models = Array.from({ length: 14 }, (_, idx) => ({
      id: `vendor/model-${idx + 1}`,
      name: `Vendor: Model ${idx + 1}`,
      created: 1_797_000_000 + idx * 1_000,
      context_length: idx === 13 ? 1_048_576 : 131_072,
      pricing: { prompt: '0.0000015', completion: '0.000006' },
      is_open_weight: idx % 2 === 0,
    }));

    const out = normalizeOpenRouterModels({
      data: [
        ...models,
        {
          id: 'google/lyria-4',
          name: 'Google: Lyria 4',
          created: 1_797_376_078,
          context_length: 1_048_576,
          pricing: { prompt: '0.0000032', completion: '0.0000176' },
          is_open_weight: false,
        },
        {
          id: 'openrouter/auto',
          name: 'Auto Router',
          created: 1_799_000_000,
          context_length: 2_000_000,
          pricing: { prompt: '-1', completion: '-1' },
          is_open_weight: false,
        },
        {
          id: 'openrouter/quasar-alpha',
          name: 'OpenRouter Quasar',
          created: 1_799_000_000,
          context_length: 1_000_000,
          pricing: { prompt: '0', completion: '0' },
          is_open_weight: false,
        },
        {
          id: 'deepseek/deepseek-r2:free',
          name: 'DeepSeek R2 (free)',
          created: 1_799_000_000,
          context_length: 128_000,
          pricing: { prompt: '0', completion: '0' },
          is_open_weight: true,
        },
        {
          id: 'anthropic/claude-4-sonnet:extended',
          name: 'Claude 4 Sonnet Extended',
          created: 1_799_000_000,
          context_length: 200_000,
          pricing: { prompt: '0.000003', completion: '0.000015' },
          is_open_weight: false,
        },
        {
          id: 'bad/negative-sentinel',
          name: 'Dynamic Sentinel',
          created: 1_799_000_000,
          context_length: 128_000,
          pricing: { prompt: '-0.000001', completion: '0.000002' },
          is_open_weight: false,
        },
      ],
    });

    expect(out).toHaveLength(12);
    expect(out[0]).toEqual({
      id: 'google/lyria-4',
      name: 'Google: Lyria 4',
      provider: 'google',
      contextLength: 1_048_576,
      promptUsdPer1M: 3.2,
      completionUsdPer1M: 17.6,
      isOpenWeight: false,
      createdAt: 1_797_376_078_000,
      url: 'https://openrouter.ai/google/lyria-4',
    });
    expect(out[1].id).toBe('vendor/model-14');
    expect(out[1].promptUsdPer1M).toBe(1.5);
    expect(out[1].completionUsdPer1M).toBe(6);
    expect(out.some((m) => m.id.startsWith('openrouter/'))).toBe(false);
    expect(out.some((m) => m.id.includes(':'))).toBe(false);
  });

  it('normalizes HuggingFace Hub trending open-weight models up to 12 items with safe URLs', () => {
    const now = Date.parse('2026-12-17T09:00:00Z');
    const payload = [
      {
        id: 'deepseek-ai/DeepSeek-V4.1-Flash-1214',
        likes: 3383,
        trendingScore: 2843,
        downloads: 44508,
        pipeline_tag: 'image-text-to-text',
        createdAt: '2026-12-12T15:40:56.000Z',
        library_name: 'transformers',
      },
      {
        id: '../evil/traversal',
        likes: 9999,
        trendingScore: 9999,
        downloads: 100,
      },
      ...Array.from({ length: 14 }, (_, i) => ({
        id: `Qwen/Qwen3-${i + 1}B`,
        likes: 500 - i,
        trendingScore: 1200 - i * 10,
        downloads: 15_000 + i,
        pipeline_tag: 'text-generation',
        createdAt: '2026-12-10T00:00:00.000Z',
      })),
    ];

    const out = normalizeHfTrendingModels(payload, now);
    expect(out).toHaveLength(12);
    expect(out[0]).toEqual({
      id: 'deepseek-ai/DeepSeek-V4.1-Flash-1214',
      likes: 3383,
      trendingScore: 2843,
      downloads: 44508,
      pipelineTag: 'image-text-to-text',
      libraryName: 'transformers',
      createdAt: Date.parse('2026-12-12T15:40:56.000Z'),
      url: 'https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214',
    });
    expect(out.some((m) => m.id.includes('..'))).toBe(false);
  });

  it('wires OpenRouter & HF Hub models into fetchTechCyberIntelligence and retains previous arrays on transient error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u === NCA_VN_NEWS_JSON_URL) {
          return new Response(
            JSON.stringify([
              {
                id: 1,
                slug: 'canh-bao-an-ninh-mang-2026',
                title: 'Cảnh báo chiến dịch tấn công mạng tại Việt Nam',
                published_time: Date.now() - 60_000,
              },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u === OPENROUTER_MODELS_URL) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: 'google/lyria-4',
                  name: 'Google: Lyria 4',
                  created: 1_797_376_078,
                  context_length: 1_048_576,
                  pricing: { prompt: '0.0000032', completion: '0.0000176' },
                  is_open_weight: false,
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u === HF_TRENDING_MODELS_URL) {
          return new Response(
            JSON.stringify([
              {
                id: 'deepseek-ai/DeepSeek-V4.1-Flash-1214',
                likes: 3383,
                trendingScore: 2843,
                downloads: 44508,
                pipeline_tag: 'image-text-to-text',
                createdAt: '2026-12-12T15:40:56.000Z',
                library_name: 'transformers',
              },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('unavailable', { status: 503 });
      }),
    );

    const firstSnap = await fetchTechCyberIntelligence();
    expect(firstSnap.frontierModels).toHaveLength(1);
    expect(firstSnap.frontierModels?.[0].id).toBe('google/lyria-4');
    expect(firstSnap.hfTrendingModels).toHaveLength(1);
    expect(firstSnap.hfTrendingModels?.[0].id).toBe('deepseek-ai/DeepSeek-V4.1-Flash-1214');

    // Simulate transient 503 on OpenRouter + HF Hub during next refresh -> must retain previous arrays
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u === NCA_VN_NEWS_JSON_URL) {
          return new Response(
            JSON.stringify([
              {
                id: 1,
                slug: 'canh-bao-an-ninh-mang-2026',
                title: 'Cảnh báo chiến dịch tấn công mạng tại Việt Nam',
                published_time: Date.now() - 30_000,
              },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('unavailable', { status: 503 });
      }),
    );

    const retainedSnap = await fetchTechCyberIntelligence(firstSnap);
    expect(retainedSnap.frontierModels).toEqual(firstSnap.frontierModels);
    expect(retainedSnap.hfTrendingModels).toEqual(firstSnap.hfTrendingModels);
  });

  it('formats context windows cleanly and renders AiModelsRadarPanel in TechCyberTab only for all/ai filters with zero raw emojis', async () => {
    expect(formatContextWindow(1_048_576)).toBe('1M ctx');
    expect(formatContextWindow(200_000)).toBe('200K ctx');
    expect(formatContextWindow(131_072)).toBe('128K ctx');
    expect(formatContextWindow(128_000)).toBe('128K ctx');

    const snapshot: TechCyberSnapshot = {
      updatedAt: Date.parse('2026-12-17T09:00:00Z'),
      activeSourceCount: 90,
      infraStatus: [],
      githubTrending: { daily: [], weekly: [] },
      frontierModels: [
        {
          id: 'google/lyria-4',
          name: 'Google: Lyria 4',
          provider: 'google',
          contextLength: 1_048_576,
          promptUsdPer1M: 3.2,
          completionUsdPer1M: 17.6,
          isOpenWeight: false,
          createdAt: 1_797_376_078_000,
          url: 'https://openrouter.ai/google/lyria-4',
        },
        {
          id: 'qwen/qwen3-coder-next',
          name: 'Qwen: Qwen3 Coder Next',
          provider: 'qwen',
          contextLength: 131_072,
          promptUsdPer1M: 0,
          completionUsdPer1M: 0,
          isOpenWeight: true,
          createdAt: 1_797_300_000_000,
          url: 'https://openrouter.ai/qwen/qwen3-coder-next',
        },
      ],
      hfTrendingModels: [
        {
          id: 'deepseek-ai/DeepSeek-V4.1-Flash-1214',
          likes: 3383,
          trendingScore: 2843,
          downloads: 44508,
          pipelineTag: 'image-text-to-text',
          libraryName: 'transformers',
          createdAt: Date.parse('2026-12-12T15:40:56.000Z'),
          url: 'https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214',
        },
      ],
      items: [
        {
          id: 'ai:1',
          title: 'Frontier model benchmark results',
          source: 'OpenAI News',
          subCategory: 'ai',
          publishedAt: Date.parse('2026-12-17T08:00:00Z'),
          url: 'https://openai.com/news/bench',
        },
        {
          id: 'cyber:1',
          title: 'CVE-2026-77777 zero-day advisory',
          source: 'CISA',
          subCategory: 'cyber',
          cveId: 'CVE-2026-77777',
          publishedAt: Date.parse('2026-12-17T08:00:00Z'),
          url: 'https://cisa.gov/adv/1',
        },
      ],
    };

    await act(async () => {
      root.render(
        <TechCyberTab
          techCyber={snapshot}
          cyberThreats={[]}
          translateVi={true}
          onToggleTranslateVi={vi.fn()}
          jumpPayload={null}
        />,
      );
    });

    // Visible under 'all' filter
    expect(container.textContent).toContain('Radar Mô hình AI Mới & Open-Weight Trending · OpenRouter + HuggingFace Hub');
    expect(container.textContent).toContain('Google: Lyria 4');
    expect(container.textContent).toContain('google');
    expect(container.textContent).toContain('Proprietary');
    expect(container.textContent).toContain('Open-weight');
    expect(container.textContent).toContain('1M ctx');
    expect(container.textContent).toContain('128K ctx');
    expect(container.textContent).toContain('$3.2 / $17.6');
    expect(container.textContent).toContain('Miễn phí');
    expect(container.textContent).toContain('deepseek-ai/DeepSeek-V4.1-Flash-1214');
    expect(container.textContent).toContain('44.5K');
    expect(container.textContent).toContain('image-text-to-text');
    expect(/\p{Extended_Pictographic}/u.test(container.textContent ?? '')).toBe(false);

    // Switch to 'ai' filter -> still visible
    const aiBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('AI & ML'));
    expect(aiBtn).toBeDefined();
    await act(async () => aiBtn!.click());
    expect(container.textContent).toContain('Radar Mô hình AI Mới & Open-Weight Trending · OpenRouter + HuggingFace Hub');

    // Switch to 'cyber' filter -> hidden
    const cyberBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Cyber · NVD'));
    expect(cyberBtn).toBeDefined();
    await act(async () => cyberBtn!.click());
    expect(container.textContent).not.toContain('Radar Mô hình AI Mới & Open-Weight Trending · OpenRouter + HuggingFace Hub');

    // Standalone AiModelsRadarPanel tab toggle check
    await act(async () => {
      root.render(
        <AiModelsRadarPanel
          frontierModels={snapshot.frontierModels!}
          hfTrendingModels={snapshot.hfTrendingModels!}
        />,
      );
    });
    const hfOnlyBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('HuggingFace Hub'),
    );
    expect(hfOnlyBtn).toBeDefined();
    await act(async () => hfOnlyBtn!.click());
    expect(container.textContent).toContain('deepseek-ai/DeepSeek-V4.1-Flash-1214');
    expect(container.textContent).not.toContain('Google: Lyria 4');
  });
});

describe('Slice 7: Multi-Venue AiForecastsSection UI & Collector Registration', () => {
  it('renders Kalshi · CFTC and Metaculus venue badges/filters cleanly and registers updated ai-forecasts collector label', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-slice7-'));
    const runtime = buildProductionRuntime(dir);
    const health = runtime.store.getHealth('ai-forecasts');
    expect(health?.label).toBe('Dự báo AI (Polymarket · Kalshi · Manifold · Brief · 15p)');

    const snap: AiForecastsSnapshot = {
      updatedAt: Date.parse('2026-12-17T09:00:00Z'),
      briefs: [],
      markets: [
        {
          id: 'polymarket:best-ai',
          source: 'polymarket',
          title: 'Which company has best AI model?',
          theme: 'labs',
          prob: 0.62,
          leader: 'OpenAI',
          volume24h: 185_000,
          url: 'https://polymarket.com/event/best-ai',
        },
        {
          id: 'kalshi:KXLLM-26DEC',
          source: 'kalshi',
          title: 'Top LLM on Arena at year-end?',
          theme: 'labs',
          prob: 0.48,
          leader: 'Gemini 3',
          volume24h: 42_500,
          url: 'https://kalshi.com/markets/kxllm',
        },
        {
          id: 'manifold:agi-2028',
          source: 'manifold',
          title: 'Will we get AGI before 2028?',
          theme: 'agi',
          prob: 0.29,
          traders: 412,
          url: 'https://manifold.markets/u/agi-2028',
        },
        {
          id: 'metaculus:31245',
          source: 'metaculus',
          title: 'Will artificial general intelligence be announced before 2030?',
          theme: 'agi',
          prob: 0.41,
          traders: 890,
          url: 'https://www.metaculus.com/questions/31245/agi-before-2030',
        },
      ],
    };

    await act(async () => {
      root.render(<AiForecastsSection aiForecasts={snap} translateVi={false} />);
    });

    expect(container.textContent).toContain('Polymarket');
    expect(container.textContent).toContain('Kalshi · CFTC');
    expect(container.textContent).toContain('Manifold');
    expect(container.textContent).toContain('Metaculus');

    // Filter to Kalshi · CFTC only
    const kalshiBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Kalshi · CFTC (1)'),
    );
    expect(kalshiBtn).toBeDefined();
    await act(async () => kalshiBtn!.click());
    expect(kalshiBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Top LLM on Arena at year-end?');
    expect(container.textContent).not.toContain('Which company has best AI model?');

    // Filter to Metaculus only
    const metaBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Metaculus (1)'),
    );
    expect(metaBtn).toBeDefined();
    await act(async () => metaBtn!.click());
    expect(metaBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Will artificial general intelligence be announced before 2030?');
    expect(container.textContent).toContain('890');
    expect(container.textContent).not.toContain('Top LLM on Arena at year-end?');
  });
});
