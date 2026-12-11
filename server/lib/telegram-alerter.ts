import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { CollectorId, HptCompanyIntelSnapshot, HptCompanyItem } from '@shared/types';
import { sanitizeSourceError, type SnapshotStore } from '../cache/snapshot-store';
import { buildHptStoryFingerprint, canonicalizeHptUrl } from '../collectors/hpt/config';
import { wichartFailureStreak } from '../collectors/markets/vn-official-macro';
import { sanitizeHttpUrl } from './http';

interface PersistedTelegramState {
  sentCount: number;
  baselineDone: boolean;
  lastSentAt?: number;
  lastError?: string;
  seenIds: string[];
}

type TelegramDeliveryResult = 'sent' | 'permanent_failure' | 'retryable_failure';

export interface TelegramCredentialsOverride {
  botToken?: string;
  chatId?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeHttpUrl(raw: unknown): string | undefined {
  return sanitizeHttpUrl(raw);
}

const MAX_TELEGRAM_SEEN_IDS = 2_000;
let tgTmpSeq = 0;

/**
 * Headless 24/7 Telegram Alert Engine — reads credentials strictly from `.env`
 * (`TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID`) and alerts exclusively on fresh,
 * non-recruitment HPT articles and forum discussions.
 */
export class TelegramAlertEngine {
  private readonly filePath: string;
  private readonly credentialsOverride?: TelegramCredentialsOverride;
  private state: PersistedTelegramState = {
    sentCount: 0,
    baselineDone: false,
    seenIds: [],
  };
  private evaluating = false;
  private pendingStore?: SnapshotStore;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(cacheDir: string, credentialsOverride?: TelegramCredentialsOverride) {
    this.filePath = resolve(cacheDir, 'telegram-alerts.json');
    this.credentialsOverride = credentialsOverride;
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!existsSync(this.filePath)) return;
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<PersistedTelegramState>;
      const seenIds = Array.isArray(parsed.seenIds)
        ? parsed.seenIds.slice(-MAX_TELEGRAM_SEEN_IDS)
        : [];
      this.state = {
        sentCount: typeof parsed.sentCount === 'number' ? parsed.sentCount : 0,
        baselineDone:
          typeof parsed.baselineDone === 'boolean' ? parsed.baselineDone : seenIds.length > 0,
        ...(typeof parsed.lastSentAt === 'number' ? { lastSentAt: parsed.lastSentAt } : {}),
        ...(typeof parsed.lastError === 'string' ? { lastError: sanitizeSourceError(parsed.lastError) } : {}),
        seenIds,
      };
    } catch {
      // Ignore corrupt cache file
    }
  }

  private saveToDisk(): Promise<void> {
    const payload = JSON.stringify(this.state, null, 2);
    const nextWrite = this.writeChain.then(async () => {
      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.${++tgTmpSeq}.tmp`;
      try {
        await mkdir(dirname(this.filePath), { recursive: true });
        await writeFile(tmpPath, payload, 'utf8');
        await rename(tmpPath, this.filePath);
      } catch {
        // Non-fatal
      }
    });
    this.writeChain = nextWrite.catch(() => {});
    return nextWrite;
  }

  private buildDedupeKeys(it: Pick<HptCompanyItem, 'id' | 'url' | 'title'>): string[] {
    const keys = [`hpt:${it.id}`];
    if (typeof it.url === 'string' && it.url.trim() !== '') {
      const canonUrl = canonicalizeHptUrl(it.url);
      if (canonUrl) keys.push(`hpt-url:${canonUrl}`);
    }
    if (typeof it.title === 'string' && it.title.trim() !== '') {
      const storyKey = buildHptStoryFingerprint(it.title);
      if (storyKey.length >= 12) keys.push(`hpt-story:${storyKey}`);
    }
    return keys;
  }

  private hasSeenAnyKey(keys: readonly string[]): boolean {
    return keys.some((k) => this.state.seenIds.includes(k));
  }

  private markAllKeysSeen(keys: readonly string[]): void {
    for (const k of keys) {
      this.markSeen(k);
    }
  }

  private resolveCredentials(): { botToken?: string; chatId?: string } {
    const botToken = (this.credentialsOverride?.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
    const chatId = (this.credentialsOverride?.chatId ?? process.env.TELEGRAM_CHAT_ID ?? '').trim();
    return {
      ...(botToken ? { botToken } : {}),
      ...(chatId ? { chatId } : {}),
    };
  }

  private markSeen(id: string): boolean {
    if (this.state.seenIds.includes(id)) return false;
    this.state.seenIds.push(id);
    if (this.state.seenIds.length > MAX_TELEGRAM_SEEN_IDS) {
      this.state.seenIds = this.state.seenIds.slice(-MAX_TELEGRAM_SEEN_IDS);
    }
    return true;
  }

  async sendMessageHtml(htmlText: string): Promise<TelegramDeliveryResult> {
    const creds = this.resolveCredentials();
    if (!creds.botToken || !creds.chatId) {
      return 'retryable_failure';
    }

    const now = Date.now();
    try {
      const resp = await fetch(`https://api.telegram.org/bot${creds.botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: creds.chatId,
          text: htmlText,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      const json = (await resp.json()) as { ok?: boolean; description?: string; error_code?: number };
      if (!resp.ok || !json.ok) {
        this.state.lastError = sanitizeSourceError(json.description || `HTTP ${resp.status}`);
        await this.saveToDisk();
        const status = json.error_code ?? resp.status;
        const invalidMessage = status === 400 && /can't parse entities|message is too long|message text is empty/i.test(json.description ?? '');
        return invalidMessage
          ? 'permanent_failure'
          : 'retryable_failure';
      }

      this.state.sentCount += 1;
      this.state.lastSentAt = now;
      this.state.lastError = undefined;
      await this.saveToDisk();
      return 'sent';
    } catch (err) {
      this.state.lastError = sanitizeSourceError(err instanceof Error ? err.message : 'Lỗi kết nối Telegram API');
      await this.saveToDisk();
      return 'retryable_failure';
    }
  }

  /** Outages already reported, so overlapping refreshes send one alert and recovery re-arms it. */
  private readonly outagesSent = new Set<string>();

  /** One alert per outage, when a source has failed three runs in a row (usually blocked or redesigned). */
  async alertSourceHealth(collectorId: string, store: SnapshotStore): Promise<void> {
    const check = async (key: string, failures: number, message: () => string) => {
      if (failures < 3) {
        this.outagesSent.delete(key);
        return;
      }
      if (this.outagesSent.has(key)) return;
      this.outagesSent.add(key);
      if ((await this.sendMessageHtml(message())) === 'retryable_failure') this.outagesSent.delete(key);
    };
    try {
      const health = store.getHealth(collectorId as CollectorId);
      await check(collectorId, health?.consecutiveFailures ?? 0, () =>
        `⚠️ <b>Nguồn dữ liệu lỗi 3 lần liên tiếp:</b> ${escapeHtml(health?.label ?? collectorId)}`,
      );
      if (collectorId === 'markets-crypto') {
        await check('wichart', wichartFailureStreak(), () =>
          '⚠️ <b>WiChart lỗi hoặc ngừng cập nhật 3 lần liên tiếp</b> (lãi suất liên ngân hàng, CPI)',
        );
      }
    } catch (err) {
      console.error('[telegram] source health alert failed:', sanitizeSourceError(err));
    }
  }

  async evaluateCollectorUpdate(collectorId: string, store: SnapshotStore): Promise<void> {
    if (collectorId !== 'hpt-intel') return;
    if (this.evaluating) {
      this.pendingStore = store;
      return;
    }

    this.evaluating = true;
    try {
      let nextStore: SnapshotStore | undefined = store;
      while (nextStore) {
        this.pendingStore = undefined;
        try {
          await this.evaluateHptUpdate(nextStore);
        } catch (err) {
          console.error('[telegram] HPT alert evaluation failed:', sanitizeSourceError(err));
        }
        nextStore = this.pendingStore;
      }
    } finally {
      this.pendingStore = undefined;
      this.evaluating = false;
    }
  }

  private async evaluateHptUpdate(store: SnapshotStore): Promise<void> {

    const now = Date.now();
    const hpt = store.get<HptCompanyIntelSnapshot>('hpt-intel', now);
    if (!hpt) return;

    // Seed baseline IDs, canonical URLs, and story fingerprints on first pass so boot never re-sends existing items
    if (!this.state.baselineDone) {
      for (const it of hpt.items ?? []) {
        if (typeof it.id === 'string' && it.id !== '') {
          this.markAllKeysSeen(this.buildDedupeKeys(it));
        }
      }
      this.state.baselineDone = true;
      await this.saveToDisk();
      return;
    }

    const creds = this.resolveCredentials();
    if (!creds.botToken || !creds.chatId) return;

    const refNow = hpt.updatedAt || now;
    const maxAlertAgeMs = 72 * 3_600_000;
    const unseen: typeof hpt.items = [];

    for (const it of hpt.items ?? []) {
      if (
        typeof it.id !== 'string' ||
        it.id.trim() === '' ||
        typeof it.title !== 'string' ||
        it.title.trim() === '' ||
        typeof it.badge !== 'string' ||
        it.badge.trim() === '' ||
        typeof it.source !== 'string' ||
        it.source.trim() === '' ||
        !Number.isFinite(it.publishedAt) ||
        (it.aiSummary !== undefined && typeof it.aiSummary !== 'string')
      ) {
        console.warn('[telegram] skipping malformed HPT alert item');
        continue;
      }
      const dedupeKeys = this.buildDedupeKeys(it);
      if (this.hasSeenAnyKey(dedupeKeys)) continue;
      if (refNow - it.publishedAt > maxAlertAgeMs) {
        // Never record >72h archival items in seenIds: they are permanently outside the alert window
        // and inserting them would evict recently alerted <72h keys from the bounded ring.
        continue;
      }
      unseen.push(it);
    }

    if (unseen.length === 0) {
      await this.saveToDisk();
      return;
    }

    for (const item of unseen.slice(0, 4)) {
      if (this.hasSeenAnyKey(this.buildDedupeKeys(item))) continue;
      const url = safeHttpUrl(item.url);
      const isNegative = item.sentiment === 'negative';
      const header = isNegative
        ? `🚨 <b>[CẢNH BÁO ĐỎ] TÍN HIỆU TIÊU CỰC VỀ HPT (${escapeHtml(item.badge)})</b>`
        : `🏢 <b>BÀI MỚI VỀ HPT (${escapeHtml(item.badge)})</b>`;
      const lines = [
        header,
        escapeHtml(item.title),
        item.aiSummary ? `🤖 <i>${escapeHtml(item.aiSummary)}</i>` : '',
        url
          ? `Nguồn: <b>${escapeHtml(item.source)}</b> · <a href="${escapeHtml(url)}">Xem bài gốc</a>`
          : `Nguồn: <b>${escapeHtml(item.source)}</b>`,
      ].filter(Boolean);

      const delivered = await this.sendMessageHtml(lines.join('\n'));
      if (delivered === 'sent' || delivered === 'permanent_failure') {
        this.markAllKeysSeen(this.buildDedupeKeys(item));
        await this.saveToDisk();
      }
    }
  }
}
