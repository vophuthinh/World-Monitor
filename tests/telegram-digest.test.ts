import { describe, expect, it } from 'vitest';
import type { AiSitrepSnapshot } from '@shared/types';
import { buildMorningDigestHtml, isDigestDue, vnDayKey } from '../server/lib/telegram-digest';

// 08:00 Vietnam = 01:00 UTC
const AT_0800_VN = Date.UTC(2026, 11, 18, 1, 0, 0);
const sitrep = (generatedAt: number): AiSitrepSnapshot => ({
  format: 'daily-v2',
  headline: 'Giá dầu <tăng> & Biển Đông căng',
  bullets: [{ tag: 'DẦU', text: 'Brent +2%' }],
  forecastOutlooks: [{ horizon: '24h', domain: 'Dầu', prediction: 'Tiếp tục tăng', confidencePct: 61.4, triggerToWatch: 'OPEC' }],
  provider: 'deterministic',
  model: 'x',
  latencyMs: 0,
  generatedAt,
});

describe('telegram morning digest', () => {
  it('is due once per Vietnam day inside the 07-12h window with a fresh sitrep', () => {
    const s = sitrep(AT_0800_VN - 60_000);
    expect(isDigestDue(s, undefined, AT_0800_VN)).toBe(true);
    expect(isDigestDue(s, vnDayKey(AT_0800_VN), AT_0800_VN)).toBe(false);
    expect(isDigestDue(s, '2026-12-17', AT_0800_VN)).toBe(true);
  });
  it('is not due outside the window or with a stale/missing sitrep', () => {
    const at0600 = AT_0800_VN - 2 * 3_600_000;
    const at1200 = AT_0800_VN + 4 * 3_600_000;
    expect(isDigestDue(sitrep(at0600), undefined, at0600)).toBe(false);
    expect(isDigestDue(sitrep(at1200), undefined, at1200)).toBe(false);
    expect(isDigestDue(sitrep(AT_0800_VN - 3 * 3_600_000), undefined, AT_0800_VN)).toBe(false);
    expect(isDigestDue(undefined, undefined, AT_0800_VN)).toBe(false);
  });
  it('escapes HTML and renders outlooks', () => {
    const html = buildMorningDigestHtml(sitrep(AT_0800_VN), AT_0800_VN);
    expect(html).toContain('Giá dầu &lt;tăng&gt; &amp; Biển Đông căng');
    expect(html).toContain('24h · Dầu: Tiếp tục tăng (61%) — theo dõi: OPEC');
    expect(html).toContain('2026-12-18');
  });
});

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MorningDigest } from '../server/lib/telegram-digest';

describe('MorningDigest', () => {
  const store = (s: AiSitrepSnapshot) => ({ get: () => s }) as never;
  it('sends once per day, persists the day, and retries after a retryable failure', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'digest-'));
    const results = ['retryable_failure', 'sent', 'sent'] as const;
    let calls = 0;
    const alerter = { sendMessageHtml: async () => results[calls++] };
    const d = new MorningDigest(dir, alerter);
    const st = store(sitrep(AT_0800_VN));
    await d.evaluate(st, AT_0800_VN);
    await d.evaluate(st, AT_0800_VN);
    await d.evaluate(st, AT_0800_VN);
    expect(calls).toBe(2);
    expect(JSON.parse(readFileSync(join(dir, 'telegram-digest.json'), 'utf8')).lastDay).toBe('2026-12-18');
    await new MorningDigest(dir, alerter).evaluate(st, AT_0800_VN);
    expect(calls).toBe(2);
  });
});
