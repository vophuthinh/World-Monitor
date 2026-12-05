// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TechCyberTab from '../client/src/components/right-panel/TechCyberTab';
import type { TechCyberSnapshot } from '../shared/types';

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
});

const SNAPSHOT: TechCyberSnapshot = {
  updatedAt: 1_796_460_000_000,
  activeSourceCount: 120,
  infraStatus: [
    {
      name: 'Azure',
      level: 'operational',
      description: 'Operational',
      url: 'https://azure.status.microsoft/en-us/status',
    },
  ],
  githubTrending: { daily: [], weekly: [] },
  items: [
    {
      id: 'ms:1',
      title: 'What is new in Microsoft Foundry Agents',
      titleVi: 'Có gì mới trong Microsoft Foundry Agents',
      source: 'Microsoft Foundry (AI Agents)',
      subCategory: 'microsoft',
      msTopic: 'product_news',
      msPillar: 'ai_copilot',
      msOrigin: 'official',
      publishedAt: 1_796_459_000_000,
      url: 'https://devblogs.microsoft.com/foundry/agents',
    },
    {
      id: 'ms:2',
      title: 'Zurich reaches 93% Copilot adoption with Azure AI',
      titleVi: 'Zurich đạt 93% tỷ lệ áp dụng Copilot với Azure AI',
      source: 'Microsoft Customer Stories',
      subCategory: 'microsoft',
      msTopic: 'use_cases',
      msPillar: 'azure_cloud',
      msOrigin: 'official',
      publishedAt: 1_796_458_000_000,
      url: 'https://www.microsoft.com/en/customers/story/zurich',
    },
    {
      id: 'ms:3',
      title: 'Multi-agent workflow design on Microsoft Learn',
      titleVi: 'Thiết kế luồng đa tác tử trên Microsoft Learn',
      source: 'MS Learn · Architecture & Adoption',
      subCategory: 'microsoft',
      msTopic: 'ms_learn',
      msPillar: 'azure_cloud',
      msOrigin: 'official',
      publishedAt: 1_796_457_000_000,
      url: 'https://learn.microsoft.com/en-us/azure/architecture/ai-ml/idea/multi-agent',
    },
    {
      id: 'ms:4',
      title: 'Ignite 2026: What is new in Microsoft Sentinel',
      titleVi: 'Ignite 2026: Có gì mới trong Microsoft Sentinel',
      source: 'TechCommunity · Microsoft Sentinel',
      subCategory: 'microsoft',
      msTopic: 'product_news',
      msPillar: 'security_it',
      msOrigin: 'official',
      publishedAt: 1_796_456_500_000,
      url: 'https://techcommunity.microsoft.com/t5/microsoft-sentinel-blog/ignite/ba-p/1',
    },
    {
      id: 'ms:5',
      title: 'Meter Made: Microsoft Lets Slip the Hard Truth of AI Costs',
      titleVi: 'Meter Made: Microsoft để lộ sự thật khốc liệt về chi phí AI',
      source: 'Directions on Microsoft',
      subCategory: 'microsoft',
      msTopic: 'use_cases',
      msPillar: 'azure_cloud',
      msOrigin: 'community',
      publishedAt: 1_796_456_200_000,
      url: 'https://www.directionsonmicrosoft.com/meter-made',
    },
    {
      id: 'ai:1',
      title: 'OpenAI releases new eval suite',
      source: 'OpenAI News',
      subCategory: 'ai',
      publishedAt: 1_796_456_000_000,
      url: 'https://openai.com/news/eval',
    },
  ],
};

function findButton(labelSubstring: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(labelSubstring),
  );
}

describe('Microsoft Tech & Learn Hub in TechCyberTab', () => {
  it('filters Microsoft news across all 3 sub-topics, links to learn.microsoft.com search, and resets sub-filter when switching categories', async () => {
    await act(async () => {
      root.render(
        <TechCyberTab
          techCyber={SNAPSHOT}
          cyberThreats={[]}
          onFlyToLocation={vi.fn()}
          translateVi={true}
          onToggleTranslateVi={vi.fn()}
          jumpPayload={null}
        />,
      );
    });

    expect(container.textContent).toContain('Azure');

    const msBtn = findButton('Microsoft (5)');
    expect(msBtn).toBeDefined();
    expect(msBtn?.querySelector('svg')).not.toBeNull();
    await act(async () => msBtn!.click());

    expect(msBtn?.getAttribute('aria-pressed')).toBe('true');
    // Zero raw OS pictographic emojis in TechCyberTab buttons & panels
    expect(/\p{Extended_Pictographic}/u.test(container.textContent ?? '')).toBe(false);
    expect(container.textContent).toContain('Có gì mới trong Microsoft Foundry Agents');
    expect(container.textContent).toContain('Zurich đạt 93% tỷ lệ áp dụng Copilot với Azure AI');
    expect(container.textContent).toContain('Thiết kế luồng đa tác tử trên Microsoft Learn');
    expect(container.textContent).toContain('Ignite 2026: Có gì mới trong Microsoft Sentinel');
    expect(container.textContent).toContain('Meter Made: Microsoft để lộ sự thật khốc liệt về chi phí AI');
    expect(container.textContent).toContain('MVP · ĐỘC LẬP');

    // Filter by source origin Chuyên gia & MVP (1) -> keeps Directions on Microsoft, hides official Foundry
    const mvpOriginBtn = findButton('Chuyên gia & MVP (1)');
    expect(mvpOriginBtn).toBeDefined();
    await act(async () => mvpOriginBtn!.click());
    expect(mvpOriginBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Meter Made: Microsoft để lộ sự thật khốc liệt về chi phí AI');
    expect(container.textContent).not.toContain('Có gì mới trong Microsoft Foundry Agents');

    const allOriginBtn = findButton('Mọi nguồn');
    expect(allOriginBtn).toBeDefined();
    await act(async () => allOriginBtn!.click());

    // Filter by product pillar Security & IT -> keeps Sentinel, hides Foundry & Zurich
    const secPillarBtn = findButton('Security & IT (1)');
    expect(secPillarBtn).toBeDefined();
    await act(async () => secPillarBtn!.click());
    expect(secPillarBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Ignite 2026: Có gì mới trong Microsoft Sentinel');
    expect(container.textContent).not.toContain('Có gì mới trong Microsoft Foundry Agents');

    // Reset pillar to Mọi mảng before testing topic sub-tabs
    const allPillarsBtn = findButton('Mọi mảng');
    expect(allPillarsBtn).toBeDefined();
    await act(async () => allPillarsBtn!.click());

    // Filter to Use Case & Kiến trúc only
    const useCasesBtn = findButton('Use Case & Kiến trúc (2)');
    expect(useCasesBtn).toBeDefined();
    await act(async () => useCasesBtn!.click());
    expect(container.textContent).toContain('Zurich đạt 93% tỷ lệ áp dụng Copilot với Azure AI');
    expect(container.textContent).not.toContain('Có gì mới trong Microsoft Foundry Agents');

    // Filter to MS Learn only and verify dynamic learn.microsoft.com search link
    const learnBtn = findButton('MS Learn (1)');
    expect(learnBtn).toBeDefined();
    await act(async () => learnBtn!.click());
    expect(container.textContent).toContain('Thiết kế luồng đa tác tử trên Microsoft Learn');

    const searchInput = container.querySelector('#tech-cyber-search') as HTMLInputElement | null;
    expect(searchInput).not.toBeNull();
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      nativeSetter?.call(searchInput, 'multi-agent');
      searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const learnLink = [...container.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Tra cứu MS Learn'),
    );
    expect(learnLink?.getAttribute('href')).toContain(
      'learn.microsoft.com/en-us/search/?terms=multi-agent',
    );

    // Clear search and switch to AI & ML: stale ms_learn filter must NOT hide OpenAI item
    await act(async () => {
      nativeSetter?.call(searchInput, '');
      searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const aiBtn = findButton('AI & ML (1)');
    expect(aiBtn).toBeDefined();
    expect(aiBtn?.querySelector('svg')).not.toBeNull();
    await act(async () => aiBtn!.click());
    expect(container.textContent).toContain('OpenAI releases new eval suite');
  });
});
