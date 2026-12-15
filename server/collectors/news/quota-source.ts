import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
// Vietnamese outlets cover world affairs too; a story about foreign events with no Vietnamese anchor goes to the world tab.
const word = (list: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, 'iu');
const FOREIGN_RE = word(
  'Nga(?! Sơn)|Ukraine|Mỹ(?! phẩm| Tho| Đình| Hào| Đức| Lộc)|Hoa Kỳ|Trung Quốc|Israel|Iran|Gaza|Palestine|châu Âu|EU|NATO|G20|G7|Liên Hợp Quốc|LHQ|Trump|Putin|Tập Cận Bình|Venezuela|Syria|Triều Tiên|Hàn Quốc|Nhật Bản|Đài Loan|Ấn Độ|Thái Lan|Philippines|Indonesia|nước Pháp|nước Đức|nước Anh|Vương quốc Anh|Brazil|Nigeria',
);
const DOMESTIC_RE = word(
  'Việt Nam|VN|Hà Nội|TP\\.? ?HCM|Sài Gòn|Đà Nẵng|Huế|Hải Phòng|Cần Thơ|tỉnh|Quốc hội|Chính phủ|Thủ tướng|Tổng Bí thư|Chủ tịch nước|Bộ Công an|Bộ Quốc phòng|Tô Lâm|công an|VN-Index|NHNN|Biển Đông|Hoàng Sa|Trường Sa',
);
const retag = (items: NewsItem[]): NewsItem[] =>
  items.map((i) => {
    if (i.category === 'finance' && CYBER_RE.test(i.title)) return { ...i, category: 'tech' as const };
    if (i.category === 'vietnam' && FOREIGN_RE.test(i.title) && !DOMESTIC_RE.test(i.title)) {
      return { ...i, category: 'world' as const };
    }
    return i;
  });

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

interface CachedQuery {
  at: number; // when this query was last fetched
  items: NewsItem[];
}

interface PersistedState {
  day: string; // current period key (UTC day or month)
  items?: Record<number, CachedQuery | NewsItem[]>; // last result per query; the array form is the older file layout
  used: number;
  lastCallAt: number;
  nextQuery: number;
}

const stateFile = (name: string) =>
  resolve(process.env.API_BUDGET_DIR ?? resolve(process.cwd(), '.cache'), `api-budget-${name}.json`);

/**
 * Rotating-query news source with a persisted daily budget. The counter survives restarts, so
 * redeploys and crash loops cannot reset it. A 401/402/403/429 stops the source until the next UTC period.
 */
export function createQuotaSource<R>(cfg: QuotaSourceConfig<R>) {
  const cache = new Map<number, CachedQuery>();
  let state: PersistedState | null = null;
  const periodKey = (now: number) => new Date(now).toISOString().slice(0, cfg.period === 'month' ? 7 : 10);
  // Cached headlines are served for two full rotations; after that a dead source (bad key, quota) goes quiet.
  const maxAgeMs = cfg.minIntervalMs * cfg.queries.length * 2;

  const load = (now: number): PersistedState => {
    if (state) return state;
    let raw: string | null = null;
    try {
      raw = readFileSync(stateFile(cfg.name), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        // Unreadable (permissions, a directory...): treat like a damaged file instead of killing the source silently.
        console.warn(`${cfg.name}: budget file unreadable (${(error as NodeJS.ErrnoException).code}), pausing until the next period`);
        state = { day: periodKey(now), used: cfg.cap, lastCallAt: now, nextQuery: 0 };
        return state;
      }
    }
    if (raw === null) {
      state = { day: '', used: 0, lastCallAt: 0, nextQuery: 0 };
      return state;
    }
    try {
      const parsed = JSON.parse(raw) as PersistedState | null;
      if (parsed === null || typeof parsed !== 'object') throw new Error('not a budget object');
      state = parsed;
    } catch {
      // A damaged file must not look like a fresh budget: assume the period is spent.
      console.warn(`${cfg.name}: budget file unreadable, pausing until the next period`);
      state = { day: periodKey(now), used: cfg.cap, lastCallAt: now, nextQuery: 0 };
      return state;
    }
    for (const [i, v] of Object.entries(state.items ?? {})) {
      const entry = Array.isArray(v) ? { at: state.lastCallAt, items: v } : v;
      cache.set(Number(i), { at: entry.at, items: retag(entry.items) });
    }
    return state;
  };
  const save = () => {
    const file = stateFile(cfg.name);
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      mkdirSync(resolve(file, '..'), { recursive: true });
      writeFileSync(tmp, JSON.stringify(state));
      renameSync(tmp, file); // atomic: a crash leaves the old file or the new one, never half of one
    } catch (error) {
      console.warn(`${cfg.name}: cannot persist budget:`, error instanceof Error ? error.message : error);
    }
  };

  /** Fresh entries, newest first within each query, taken round-robin so every query gets a slot and the total stays <= maxItems. */
  const pick = (now: number): NewsItem[] => {
    const seen = new Set<string>(); // two queries can return the same story; it must take one slot
    const lists = [...cache.values()]
      .filter((c) => now - c.at <= maxAgeMs)
      .map((c) =>
        [...c.items]
          .sort((a, b) => b.publishedAt - a.publishedAt)
          .filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true))),
      );
    const out: NewsItem[] = [];
    for (let rank = 0; out.length < cfg.maxItems && lists.some((l) => l.length > rank); rank++) {
      for (const l of lists) if (l[rank] && out.length < cfg.maxItems) out.push(l[rank]);
    }
    return out;
  };

  async function fetch(now = Date.now()): Promise<NewsItem[]> {
    const key = process.env[cfg.envKey]?.trim();
    if (!key) return [];

    const s = load(now);
    const today = periodKey(now);
    if (s.day !== today) Object.assign(s, { day: today, used: 0 });
    if (now - s.lastCallAt < cfg.minIntervalMs || s.used >= cfg.cap) return pick(now);

    const idx = s.nextQuery % cfg.queries.length;
    s.nextQuery = (idx + 1) % cfg.queries.length;
    s.lastCallAt = now;
    s.used += 1;
    save(); // before the call: a crash mid-request must still count
    const q = cfg.queries[idx];
    try {
      const items = q.parse(await cfg.fetchJson(q.url, cfg.headers(key)), q.category);
      if (items) {
        cache.set(idx, { at: now, items: retag(items) });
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
    return pick(now);
  }

  function resetForTest(): void {
    cache.clear();
    state = null;
    rmSync(stateFile(cfg.name), { force: true });
  }

  return { fetch, resetForTest };
}
