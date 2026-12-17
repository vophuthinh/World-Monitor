import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { AiSitrepSnapshot } from '@shared/types';
import type { SnapshotStore } from '../cache/snapshot-store';
import type { TelegramAlertEngine } from './telegram-alerter';

const VN_OFFSET_MS = 7 * 3_600_000;
/** Digest goes out on the first fresh Sitrep between 07:00 and 11:59 Vietnam time. */
const DIGEST_FROM_HOUR = 7;
const DIGEST_TO_HOUR = 12;
const MAX_SITREP_AGE_MS = 2 * 3_600_000;
const MAX_BULLETS = 6;
const MAX_OUTLOOKS = 4;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function vnDayKey(now: number): string {
  return new Date(now + VN_OFFSET_MS).toISOString().slice(0, 10);
}

export function vnHour(now: number): number {
  return new Date(now + VN_OFFSET_MS).getUTCHours();
}

/** True when a digest should be sent now: morning window, fresh Sitrep, not yet sent today. */
export function isDigestDue(sitrep: AiSitrepSnapshot | undefined, lastDigestDay: string | undefined, now: number): boolean {
  if (!sitrep || now - sitrep.generatedAt > MAX_SITREP_AGE_MS) return false;
  const hour = vnHour(now);
  if (hour < DIGEST_FROM_HOUR || hour >= DIGEST_TO_HOUR) return false;
  return lastDigestDay !== vnDayKey(now);
}

export function buildMorningDigestHtml(sitrep: AiSitrepSnapshot, now: number): string {
  const lines: string[] = [`🌅 <b>Bản tin sáng ${vnDayKey(now)}</b>`, escapeHtml(sitrep.headline)];
  const bullets = sitrep.bullets.slice(0, MAX_BULLETS);
  if (bullets.length) {
    lines.push('', ...bullets.map((b) => `• <b>${escapeHtml(b.tag)}</b>: ${escapeHtml(b.text)}`));
  }
  const outlooks = (sitrep.forecastOutlooks ?? []).slice(0, MAX_OUTLOOKS);
  if (outlooks.length) {
    lines.push('', '<b>Dự báo</b>');
    for (const o of outlooks) {
      const conf = typeof o.confidencePct === 'number' ? ` (${Math.round(o.confidencePct)}%)` : '';
      const watch = o.triggerToWatch ? ` — theo dõi: ${escapeHtml(o.triggerToWatch)}` : '';
      lines.push(`• ${escapeHtml(o.horizon)} · ${escapeHtml(o.domain)}: ${escapeHtml(o.prediction)}${conf}${watch}`);
    }
  }
  return lines.join('\n');
}

/** Sends one digest per Vietnam day; the sent day is kept in `.cache/telegram-digest.json` so restarts do not repeat it. */
export class MorningDigest {
  private readonly filePath: string;
  private lastDay: string | undefined;
  private sending = false;

  constructor(cacheDir: string, private readonly alerter: Pick<TelegramAlertEngine, 'sendMessageHtml'>) {
    this.filePath = resolve(cacheDir, 'telegram-digest.json');
    try {
      if (existsSync(this.filePath)) {
        const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as { lastDay?: unknown };
        if (typeof parsed.lastDay === 'string') this.lastDay = parsed.lastDay;
      }
    } catch {
      // Corrupt file: worst case one repeated digest.
    }
  }

  async evaluate(store: SnapshotStore, now = Date.now()): Promise<void> {
    if (this.sending) return;
    const sitrep = store.get<AiSitrepSnapshot>('ai-sitrep', now);
    if (!sitrep || !isDigestDue(sitrep, this.lastDay, now)) return;
    this.sending = true;
    try {
      // retryable_failure also covers missing credentials: try again on the next Sitrep run.
      if ((await this.alerter.sendMessageHtml(buildMorningDigestHtml(sitrep, now))) === 'retryable_failure') return;
      this.lastDay = vnDayKey(now);
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      await mkdir(resolve(this.filePath, '..'), { recursive: true });
      await writeFile(tmp, JSON.stringify({ lastDay: this.lastDay }), 'utf8');
      await rename(tmp, this.filePath);
    } finally {
      this.sending = false;
    }
  }
}
