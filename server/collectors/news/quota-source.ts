import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NewsCategory, NewsItem } from '@shared/types';

interface Query<R> {
  category: NewsCategory;
  url: string;
  /** Raw API response -> items; return null when the API reports a non-success status. */
  parse: (data: R, category: NewsCategory) => NewsItem[] | null;
}

// A "business" query also returns cyber incidents at companies; they belong with tech, not the finance tab.
const CYBER_RE = /(?<![\p{L}\p{N}])(?:hack(?:ed|ers?|ing)?|cyber\w*|ransomware|malware|data breach|tin tặc|tấn công mạng|mã độc|rò rỉ dữ liệu)(?![\p{L}\p{N}])/iu;
const retag = (items: NewsItem[]): NewsItem[] =>
  items.map((i) => (i.category === 'finance' && CYBER_RE.test(i.title) ? { ...i, category: 'tech' as const } : i));

export interface QuotaSourceConfig<R> {
  name: string;
  envKey: string;
  headers: (key: string) => Record<string, string>;
  /** One call is spent per `minIntervalMs`, rotating through `queries`. */
  minIntervalMs: number;
  /** Hard stop per period, set well under the provider's free limit (other environments share the key). */
  cap: number;
  /** Quota window in UTC; default 'day'. */
  period?: 'day' | 'month';
  /** Newest items this source may contribute; keeps it from crowding the 185-item news window. */
  maxItems: number;
  queries: readonly Query<R>[];
  fetchJson: (url: string, headers: Record<string, string>) => Promise<R>;
}

interface PersistedState {
  day: string; // current period key (UTC day or month)
  items?: Record<number, NewsItem[]>; // last result per query, so a restart does not empty the source
  used: number;
  lastCallAt: number;
  nextQuery: number;
}

const stateFile = (name: string) =>
  resolve(process.env.API_BUDGET_DIR ?? resolve(process.cwd(), '.cache'), `api-budget-${name}.json`);

/**
 * Rotating-query news source with a persisted daily budget. The counter survives restarts, so
 * redeploys and crash loops cannot reset it. A 401/402/403/429 stops the source until the next UTC day.
 */
export function createQuotaSource<R>(cfg: QuotaSourceConfig<R>) {
  const cache = new Map<number, NewsItem[]>();
  let state: PersistedState | null = null;

  const load = (): PersistedState => {
    if (state) return state;
    try {
      state = JSON.parse(readFileSync(stateFile(cfg.name), 'utf8')) as PersistedState;
    } catch {
      state = { day: '', used: 0, lastCallAt: 0, nextQuery: 0 };
    }
    for (const [i, items] of Object.entries(state.items ?? {})) cache.set(Number(i), items);
    return state;
  };
  const save = () => {
    try {
      const file = stateFile(cfg.name);
      mkdirSync(resolve(file, '..'), { recursive: true });
      writeFileSync(file, JSON.stringify(state));
    } catch (error) {
      console.warn(`${cfg.name}: cannot persist budget:`, error instanceof Error ? error.message : error);
    }
  };

  async function fetch(now = Date.now()): Promise<NewsItem[]> {
    const key = process.env[cfg.envKey]?.trim();
    if (!key) return [];

    const s = load();
    const today = new Date(now).toISOString().slice(0, cfg.period === 'month' ? 7 : 10);
    if (s.day !== today) Object.assign(s, { day: today, used: 0 });
    // Equal share per query: sorting everything by time would let the freshest query take every slot.
    const share = Math.ceil(cfg.maxItems / cfg.queries.length);
    const cached = () =>
      [...cache.values()].flatMap((items) => [...items].sort((a, b) => b.publishedAt - a.publishedAt).slice(0, share));
    if (now - s.lastCallAt < cfg.minIntervalMs || s.used >= cfg.cap) return cached();

    const idx = s.nextQuery % cfg.queries.length;
    s.nextQuery = (idx + 1) % cfg.queries.length;
    s.lastCallAt = now;
    s.used += 1;
    save(); // before the call: a crash mid-request must still count
    const q = cfg.queries[idx];
    try {
      const items = q.parse(await cfg.fetchJson(q.url, cfg.headers(key)), q.category);
      if (items) {
        cache.set(idx, retag(items));
        s.items = Object.fromEntries(cache);
        save();
      }
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status === 401 || status === 402 || status === 403 || status === 429) {
        s.used = cfg.cap;
        save();
      }
      console.warn(`${cfg.name} fetch failed:`, error instanceof Error ? error.message : error);
    }
    return cached();
  }

  function resetForTest(): void {
    cache.clear();
    state = null;
    rmSync(stateFile(cfg.name), { force: true });
  }

  return { fetch, resetForTest };
}
