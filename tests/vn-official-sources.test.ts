import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SnapshotStore } from '../server/cache/snapshot-store';
import { fetchVietnamOfficialMacro, parseWichart, wichartFailureStreak } from '../server/collectors/markets/vn-official-macro';
import { TelegramAlertEngine } from '../server/lib/telegram-alerter';
import { isRelevantNews } from '../server/collectors/news/dedup';
import { extractVnTickers } from '../shared/vn-ticker-tags';

const series = (name: string, data: [number, number][]) => JSON.stringify({ chart: { series: [{ name, data }] } });

describe('WiChart series', () => {
  it('takes the newest point, dated in Vietnam time', () => {
    const pulse = parseWichart(
      series('LS qua đêm liên ngân hàng', [[1796749200000, 4.52]]),
      series('CPI', [[1793466000000, 4.44], [1790787600000, 4.57]]),
    );
    expect(pulse).toMatchObject({ interbankRatePct: 4.52, monthlyCpiPct: 4.44, monthlyCpiPrevPct: 4.57 });
    expect(pulse.fieldMeta?.interbankRatePct?.period).toBe('09/12/2026');
    expect(pulse.fieldMeta?.monthlyCpiPct?.period).toBe('T11/2026');
  });

  it('ignores an error body', () => {
    expect(parseWichart('', '{"message":"Có lỗi xảy ra"}')).toEqual({});
  });
});

describe('headline ticker tags', () => {
  it('needs a cue for bare codes and knows common company names', () => {
    expect(extractVnTickers('Cổ phiếu HPG và SSI tăng, Vinamilk (VNM) chia cổ tức')).toEqual(['HPG', 'VNM']);
    expect(extractVnTickers('Hòa Phát lãi lớn (HOSE: HPG)')).toEqual(['HPG']);
    expect(extractVnTickers('GDP quý III (GDP) tăng, FDI vào Việt Nam, mã QR')).toEqual([]);
  });
});

describe('repetitive press items', () => {
  const item = (title: string) => ({ id: title, title, source: 'CafeF', category: 'finance' as const, publishedAt: 1, url: 'https://cafef.vn/a' });
  it('drops dated price tables and ceremonies but keeps results', () => {
    expect(isRelevantNews(item('Giá vàng hôm nay 11/12: vàng SJC đi ngang'))).toBe(false);
    expect(isRelevantNews(item('Ngân hàng được vinh danh nơi làm việc tốt nhất'))).toBe(false);
    expect(isRelevantNews(item('Giá vàng tăng mạnh, ngân hàng trung ương mua ròng'))).toBe(true);
    expect(isRelevantNews(item('Doanh nghiệp được vinh danh, cổ phiếu tăng trần'))).toBe(true);
  });
});

describe('WiChart outage alert', () => {
  const dirs: string[] = [];
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('alerts once on the third bad run and resets on recovery', async () => {
    const now = 1796922000000;
    let rateDate = now - 30 * 86_400_000; // answers, but stopped updating
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('telegram')) {
        sent.push(String(init?.body));
        return new Response('{"ok":true}');
      }
      return new Response(target.includes('lslnh')
        ? series('LS qua đêm liên ngân hàng', [[rateDate, 4.5]])
        : series('CPI', [[rateDate, 4.4]]));
    }));
    const dir = mkdtempSync(join(tmpdir(), 'wm-tg-'));
    dirs.push(dir);
    const alerter = new TelegramAlertEngine(dir, { botToken: 't', chatId: 'c' });
    const store = { getHealth: () => undefined } as unknown as SnapshotStore;

    for (let run = 1; run <= 4; run += 1) {
      await fetchVietnamOfficialMacro(now);
      await alerter.alertSourceHealth('markets-crypto', store);
    }
    expect(wichartFailureStreak()).toBe(4);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('WiChart');

    rateDate = now;
    await fetchVietnamOfficialMacro(now);
    expect(wichartFailureStreak()).toBe(0);
  });
});

describe('collector outage alert', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends once per outage, retries a failed send and re-arms after recovery', async () => {
    const replies = ['{"ok":false,"error_code":500}', '{"ok":true}', '{"ok":true}'];
    const send = vi.fn(async () => new Response(replies.shift()));
    vi.stubGlobal('fetch', send);
    const dir = mkdtempSync(join(tmpdir(), 'wm-tg-'));
    const alerter = new TelegramAlertEngine(dir, { botToken: 't', chatId: 'c' });
    let failures = 3;
    const store = { getHealth: () => ({ consecutiveFailures: failures, label: 'x' }) } as unknown as SnapshotStore;

    for (let run = 0; run < 3; run += 1, failures += 1) await alerter.alertSourceHealth('rss-news', store);
    expect(send).toHaveBeenCalledTimes(2);
    failures = 0;
    await alerter.alertSourceHealth('rss-news', store);
    failures = 3;
    await alerter.alertSourceHealth('rss-news', store);
    expect(send).toHaveBeenCalledTimes(3);
    rmSync(dir, { recursive: true, force: true });
  });
});
