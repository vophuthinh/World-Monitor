import type {
  HptCompanyIntelSnapshot,
  PolicyLegalSnapshot,
  TechCyberItem,
  TechCyberSnapshot,
} from '@shared/types';

export type BriefBucket = 'cyber' | 'microsoft' | 'policy' | 'hpt';

export type BriefItem = {
  id: string;
  bucket: BriefBucket;
  title: string;
  source: string;
  publishedAt: number;
  url: string;
  summaryFacts: string[];
};

const MAX_PER_BUCKET = 25;

function cleanHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function compactFacts(values: Array<string | undefined | null | false>): string[] {
  const out: string[] = [];
  for (const v of values) {
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed) out.push(trimmed);
    }
  }
  return out;
}

function topRecent<T extends { publishedAt: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => b.publishedAt - a.publishedAt).slice(0, MAX_PER_BUCKET);
}

function mapTechItem(item: TechCyberItem, bucket: 'cyber' | 'microsoft'): BriefItem | null {
  const url = cleanHttpUrl(item.url);
  const title = (item.titleVi ?? item.title ?? '').trim();
  if (!url || !title) return null;

  const summaryFacts =
    bucket === 'cyber'
      ? compactFacts([
          item.severity,
          item.cveId,
          typeof item.cvssScore === 'number' && Number.isFinite(item.cvssScore) ? `CVSS ${item.cvssScore}` : undefined,
          typeof item.epssPercent === 'number' && Number.isFinite(item.epssPercent) ? `EPSS ${item.epssPercent}%` : undefined,
          ...(item.mitreTtps ?? []).map((t) => `${t.id} ${t.name}`),
        ])
      : compactFacts([item.msPillar, item.msTopic]);

  return {
    id: item.id,
    bucket,
    title,
    source: item.source,
    publishedAt: item.publishedAt,
    url,
    summaryFacts,
  };
}

export function buildMarketingBrief(
  tech: TechCyberSnapshot | null,
  policy: PolicyLegalSnapshot | null,
  hpt: HptCompanyIntelSnapshot | null,
): BriefItem[] {
  const techItems = Array.isArray(tech?.items) ? tech.items : [];

  const cyber = topRecent(
    techItems
      .filter((i) => i.subCategory === 'cyber')
      .map((i) => mapTechItem(i, 'cyber'))
      .filter((i): i is BriefItem => i !== null),
  );

  const microsoft = topRecent(
    techItems
      .filter((i) => i.subCategory === 'microsoft' || i.subCategory === 'ai')
      .map((i) => mapTechItem(i, 'microsoft'))
      .filter((i): i is BriefItem => i !== null),
  );

  const policyItems = topRecent(
    (Array.isArray(policy?.items) ? policy.items : [])
      .map((p): BriefItem | null => {
        const url = cleanHttpUrl(p.url);
        const title = (p.title ?? '').trim();
        if (!url || !title) return null;
        return {
          id: p.id,
          bucket: 'policy',
          title,
          source: p.source,
          publishedAt: p.publishedAt,
          url,
          summaryFacts: compactFacts([
            p.docCode,
            p.issuingBody,
            p.effectiveDate ? `Hiệu lực: ${p.effectiveDate}` : undefined,
            p.pillarResolution ? `Nghị quyết ${p.pillarResolution}` : undefined,
            ...(Array.isArray(p.highlights) ? p.highlights : []),
          ]),
        };
      })
      .filter((i): i is BriefItem => i !== null),
  );

  const hptItems = topRecent(
    (Array.isArray(hpt?.items) ? hpt.items : [])
      .map((h): BriefItem | null => {
        const url = cleanHttpUrl(h.url);
        const title = (h.title ?? '').trim();
        if (!url || !title) return null;
        return {
          id: h.id,
          bucket: 'hpt',
          title,
          source: h.source,
          publishedAt: h.publishedAt,
          url,
          summaryFacts: compactFacts([h.badge, h.aiSummary]),
        };
      })
      .filter((i): i is BriefItem => i !== null),
  );

  return [...cyber, ...microsoft, ...policyItems, ...hptItems];
}
