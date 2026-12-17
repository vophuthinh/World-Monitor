import type {
  NewsItem,
  PolicyLegalSnapshot,
  TechCyberItem,
  TechCyberSnapshot,
} from '@shared/types';

export type BriefBucket = 'cyber' | 'ai' | 'microsoft' | 'tech' | 'policy';

export type BriefItem = {
  id: string;
  bucket: BriefBucket;
  title: string;
  source: string;
  publishedAt: number;
  url: string;
  summaryFacts: string[];
  excerpt?: string;
};

const TECH_SUB_LABEL: Partial<Record<TechCyberItem['subCategory'], string>> = {
  vn_tech: 'Công nghệ VN',
  tech_infra: 'Chip & Hạ tầng',
  quantum: 'Điện toán lượng tử',
  github_release: 'Phát hành GitHub',
};

function isMicrosoftGithubRelease(item: TechCyberItem): boolean {
  if (item.subCategory !== 'github_release') return false;
  if (item.msPillar || item.msTopic) return true;
  if (/github\.com\/(?:microsoft|azure|dotnet|powershell|typescript)\//i.test(item.url)) return true;
  if (/\b(?:microsoft|ms\b|azure|copilot|dotnet|playwright|markitdown|graphrag|autogen)\b/i.test(item.source)) {
    return true;
  }
  return false;
}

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

function sortRecent<T extends { publishedAt: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => b.publishedAt - a.publishedAt);
}

function mapTechItem(item: TechCyberItem, bucket: 'cyber' | 'ai' | 'microsoft' | 'tech'): BriefItem | null {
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
      : bucket === 'microsoft'
        ? compactFacts([
            item.msPillar,
            item.msTopic,
            item.subCategory === 'github_release' ? TECH_SUB_LABEL.github_release : undefined,
          ])
        : compactFacts([TECH_SUB_LABEL[item.subCategory], item.severity]);

  return {
    id: item.id,
    bucket,
    title,
    source: item.source,
    publishedAt: item.publishedAt,
    url,
    summaryFacts,
    ...(item.excerpt ? { excerpt: item.excerpt } : {}),
  };
}

export function buildMarketingBrief(
  tech: TechCyberSnapshot | null,
  policy: PolicyLegalSnapshot | null,
  news: NewsItem[] = [],
): BriefItem[] {
  const techItems = Array.isArray(tech?.items) ? tech.items : [];
  const seenTechUrls = new Set<string>();

  const cyber = sortRecent(
    techItems
      .filter((i) => i.subCategory === 'cyber')
      .map((i) => mapTechItem(i, 'cyber'))
      .filter((i): i is BriefItem => i !== null),
  );

  const ai = sortRecent(
    techItems
      .filter(
        (i) =>
          i.subCategory === 'ai' ||
          (i.subCategory === 'github_release' && !isMicrosoftGithubRelease(i)),
      )
      .map((i) => mapTechItem(i, 'ai'))
      .filter((i): i is BriefItem => i !== null),
  );

  const microsoft = sortRecent(
    techItems
      .filter((i) => i.subCategory === 'microsoft' || isMicrosoftGithubRelease(i))
      .map((i) => mapTechItem(i, 'microsoft'))
      .filter((i): i is BriefItem => i !== null),
  );

  const techFromCollector = techItems
    .filter(
      (i) =>
        i.subCategory === 'vn_tech' ||
        i.subCategory === 'tech_infra' ||
        i.subCategory === 'quantum',
    )
    .map((i) => mapTechItem(i, 'tech'))
    .filter((i): i is BriefItem => i !== null);

  for (const item of [...cyber, ...ai, ...microsoft, ...techFromCollector]) {
    seenTechUrls.add(item.url);
  }

  const techFromNews = (Array.isArray(news) ? news : [])
    .filter((n) => n.category === 'tech')
    .map((n): BriefItem | null => {
      const url = cleanHttpUrl(n.url);
      const title = (n.titleVi ?? n.title ?? '').trim();
      if (!url || !title || seenTechUrls.has(url)) return null;
      seenTechUrls.add(url);
      return {
        id: n.id,
        bucket: 'tech',
        title,
        source: n.source,
        publishedAt: n.publishedAt,
        url,
        summaryFacts: compactFacts(['Tin công nghệ', n.matchedLocation]),
      };
    })
    .filter((i): i is BriefItem => i !== null);

  const generalTech = sortRecent([...techFromCollector, ...techFromNews]);

  const policyItems = sortRecent(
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
            p.typeBadge,
            p.sector,
            p.issuingBody,
            p.effectiveDate ? `Hiệu lực: ${p.effectiveDate}` : undefined,
            p.pillarResolution ? `Nghị quyết ${p.pillarResolution}` : undefined,
            ...(Array.isArray(p.legalRelations)
              ? p.legalRelations.map((r) => `${r.label} ${r.targetCode}${r.clauseRef ? ` (${r.clauseRef})` : ''}`)
              : []),
            ...(Array.isArray(p.highlights) ? p.highlights : []),
          ]),
        };
      })
      .filter((i): i is BriefItem => i !== null),
  );

  return [...cyber, ...ai, ...microsoft, ...generalTech, ...policyItems];
}
