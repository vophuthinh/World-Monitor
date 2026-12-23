import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { HptCompanyItem, HptSentiment } from '@shared/types';
import { setBounded } from '../../lib/bounded-map';
import { callGroqChatCompletion } from '../../lib/groq-intel';
import { isAuthoritativeProcurementItem } from './public-procurement';

export interface ParsedHptAiVerdict {
  isHpt: boolean;
  sentiment: HptSentiment;
  summary: string;
}

const HPT_AI_CACHE_MAX = 500;
const VALID_HPT_SENTIMENTS = new Set<string>(['positive', 'negative', 'neutral']);

export function parseGroqHptSentimentBatch(rawText: string): Map<number, ParsedHptAiVerdict> {
  const map = new Map<number, ParsedHptAiVerdict>();
  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.replace(/^[-*•\s]+/, '').trim();
    const parts = line.split('|').map((s) => s.trim());
    if (parts.length < 4) continue;
    const idx = Number.parseInt(parts[0], 10);
    if (!Number.isFinite(idx)) continue;

    const isHpt = /^YES$/i.test(parts[1]);
    const sentCode = parts[2].toUpperCase();
    const sentiment: HptSentiment =
      sentCode === 'POSITIVE' ? 'positive' : sentCode === 'NEGATIVE' ? 'negative' : 'neutral';
    const summary = parts.slice(3).join(' | ').replace(/\*\*/g, '').trim();

    map.set(idx, { isHpt, sentiment, summary });
  }
  return map;
}

export const aiHptCache = new Map<string, ParsedHptAiVerdict>();

let cacheFilePath: string | null = null;
let tmpSeq = 0;

function isValidVerdict(raw: unknown): raw is ParsedHptAiVerdict {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Record<string, unknown>;
  return (
    typeof candidate.isHpt === 'boolean' &&
    typeof candidate.sentiment === 'string' &&
    VALID_HPT_SENTIMENTS.has(candidate.sentiment) &&
    typeof candidate.summary === 'string'
  );
}

export function loadHptAiCache(cacheDir: string): void {
  cacheFilePath = resolve(cacheDir, 'hpt-ai-sentiment.json');
  aiHptCache.clear();
  try {
    const parsed = JSON.parse(readFileSync(cacheFilePath, 'utf8')) as unknown;
    const entries: Array<[string, unknown]> = Array.isArray(parsed)
      ? parsed.filter(
          (row): row is [string, unknown] =>
            Array.isArray(row) && typeof row[0] === 'string' && row[0].length > 0,
        )
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown }).entries)
        ? ((parsed as { entries: unknown[] }).entries.filter(
            (row): row is [string, unknown] =>
              Array.isArray(row) && typeof row[0] === 'string' && row[0].length > 0,
          ))
        : [];
    for (const [id, verdict] of entries) {
      if (isValidVerdict(verdict)) {
        setBounded(
          aiHptCache,
          id,
          {
            isHpt: verdict.isHpt,
            sentiment: verdict.sentiment,
            summary: verdict.summary,
          },
          HPT_AI_CACHE_MAX,
        );
      }
    }
  } catch {
    // Missing or unreadable cache file: start fresh in RAM and persist on next AI enrichment.
  }
}

export function saveHptAiCache(): void {
  if (!cacheFilePath) return;
  try {
    mkdirSync(dirname(cacheFilePath), { recursive: true });
    const rows = [...aiHptCache.entries()].slice(-HPT_AI_CACHE_MAX);
    const tmp = `${cacheFilePath}.${process.pid}.${Date.now()}.${++tmpSeq}.tmp`;
    writeFileSync(tmp, JSON.stringify(rows), 'utf8');
    renameSync(tmp, cacheFilePath);
  } catch {
    // Ignore transient filesystem errors; RAM cache remains usable.
  }
}

export function resetHptAiCacheForTest(): void {
  aiHptCache.clear();
  cacheFilePath = null;
}

export async function maybeEnrichHptWithGroqSentiment(items: HptCompanyItem[]): Promise<{
  items: HptCompanyItem[];
  aiEnabled: boolean;
}> {
  const hasKey = Boolean(process.env.GROQ_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim());
  if ((!hasKey && aiHptCache.size === 0) || items.length === 0) {
    return { items, aiEnabled: false };
  }

  const uncached = hasKey
    ? items
        .filter(
          (i) =>
            !aiHptCache.has(i.id) &&
            !isAuthoritativeProcurementItem(i) &&
            (i.source !== 'World Bank Procurement VN' || /\bhpt\b/i.test(i.title)),
        )
        .slice(0, 8)
    : [];

  if (uncached.length > 0) {
    const numbered = uncached.map((it, idx) => `${idx} | [${it.source}] ${it.title}`).join('\n');
    const llm = await callGroqChatCompletion(
      [
        {
          role: 'system',
          content:
            'Bạn là Chuyên gia Phân tích Chứng khoán & Đấu thầu CNTT Việt Nam. Với mỗi dòng tiêu đề dưới đây, hãy xác nhận xem tin đó có đang nói về Công ty Cổ phần Dịch vụ Công nghệ Tin học HPT (mã HPT sàn UPCoM, MST 0301447426, tích hợp hệ thống & an toàn thông tin) hay không. Lưu ý: nếu HPT trượt thầu/thua thầu thì đánh giá NEGATIVE; trúng thầu/chia cổ tức/đạt giải thưởng đối tác thì POSITIVE. Trả lời ĐÚNG định dạng mỗi dòng 4 trường cách nhau bởi dấu | (không thêm chữ thừa):\n<chỉ_số>|YES hoặc NO|POSITIVE hoặc NEGATIVE hoặc NEUTRAL|<Tóm tắt tác động 1 câu tiếng Việt ngắn dưới 20 từ>',
        },
        {
          role: 'user',
          content: numbered,
        },
      ],
      { maxTokens: 460, temperature: 0.1, timeoutMs: 7_500 },
    );

    if (llm) {
      const parsed = parseGroqHptSentimentBatch(llm.text);
      let mutated = false;
      for (const [idx, verdict] of parsed.entries()) {
        const target = uncached[idx];
        if (target) {
          setBounded(aiHptCache, target.id, verdict, HPT_AI_CACHE_MAX);
          mutated = true;
        }
      }
      if (mutated) {
        saveHptAiCache();
      }
    }
  }

  const filtered: HptCompanyItem[] = [];
  for (const item of items) {
    if (isAuthoritativeProcurementItem(item)) {
      filtered.push(item);
      continue;
    }
    const cached = aiHptCache.get(item.id);
    if (!cached) {
      filtered.push(item);
      continue;
    }
    if (
      !cached.isHpt &&
      item.source !== 'HNX / UBCKNN (qua CafeF)' &&
      item.source !== 'World Bank Procurement VN'
    ) {
      continue;
    }
    filtered.push({
      ...item,
      sentiment: cached.sentiment,
      aiSummary: cached.summary || item.aiSummary,
      aiVerified: true,
    });
  }

  return { items: filtered, aiEnabled: hasKey };
}

// ============================================================================
// 4. Live HPT UPCoM Stock + Simplize Fundamentals + Independent Multi-Source Collector
// ============================================================================
