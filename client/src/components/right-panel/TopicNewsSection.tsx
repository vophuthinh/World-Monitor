import type { NewsItem, TechCyberItem } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { formatRelativeTime } from './shared';

const PER_TOPIC = 5;
// "Trong nước" is about what happens in Vietnam, whoever reports it: Vietnamese outlets also carry world news.
const VIETNAM = new RegExp(
  '(?<![\\p{L}\\p{N}])(việt nam|vietnam|hà nội|hanoi|tp\\.?\\s?hcm|hồ chí minh|sài gòn|đà nẵng|hải phòng|cần thơ|huế|quảng ninh|thanh hóa|nghệ an|đồng nai|bình dương|khánh hòa|nha trang|lâm đồng|đà lạt|phú quốc)(?![\\p{L}\\p{N}])',
  'iu',
);

// These outlet sections carry only home news, so their headlines need no place name.
const DOMESTIC_SECTION = /(Thời sự|Xã hội)$/;

export function isAboutVietnam(n: Pick<NewsItem, 'title' | 'titleVi' | 'matchedLocation' | 'source'>): boolean {
  return DOMESTIC_SECTION.test(n.source) || VIETNAM.test(`${n.title} ${n.titleVi ?? ''} ${n.matchedLocation ?? ''}`.normalize('NFC'));
}

// Vietnamese outlet feeds are all tagged `vietnam`, so their section name says the topic.
export const isBusiness = (n: Pick<NewsItem, 'category' | 'source'>) => n.category === 'finance' || /(Kinh doanh|Kinh tế)$/.test(n.source);
export const isWorld = (n: Pick<NewsItem, 'category' | 'source'>) => n.category === 'world' || /Thế giới$/.test(n.source);

type Story = Pick<NewsItem, 'id' | 'title' | 'titleVi' | 'source' | 'url' | 'publishedAt'>;

export function TopicNewsSection({ news, techItems, skipIds, translateVi }: {
  news: readonly NewsItem[];
  techItems: readonly TechCyberItem[];
  /** Stories already shown above. */
  skipIds: ReadonlySet<string>;
  translateVi: boolean;
}) {
  const newest = (items: readonly Story[]) =>
    items
      .filter((n) => n.url && !skipIds.has(n.id) && n.publishedAt <= Date.now())
      .sort((a, b) => b.publishedAt - a.publishedAt)
      .slice(0, PER_TOPIC);
  const topics = [
    { label: 'Trong nước', items: newest(news.filter((n) => !isBusiness(n) && n.category !== 'tech' && isAboutVietnam(n))) },
    { label: 'Kinh doanh', items: newest(news.filter(isBusiness)) },
    { label: 'Thế giới', items: newest(news.filter((n) => isWorld(n) && !isBusiness(n) && !isAboutVietnam(n))) },
    // Advisories and release feeds are specialist material: they stay in the Công nghệ & Cyber tab.
    { label: 'Công nghệ', items: newest(techItems.filter((t) => t.subCategory !== 'cyber' && t.subCategory !== 'github_release')) },
  ].filter((t) => t.items.length > 0);
  if (topics.length === 0) return null;
  return (
    <section aria-label="Tin theo chủ đề" className="grid gap-3 @2xl:grid-cols-2">
      {topics.map((topic) => (
        <div key={topic.label} className="min-w-0 rounded-lg border border-slate-800 bg-[#0a1220] px-4 pt-3 pb-1">
          <div className="border-b border-slate-800">
            <h2 className="-mb-px inline-block border-b-2 border-cyan-400 pb-1.5 text-[15px] font-bold text-slate-100">{topic.label}</h2>
          </div>
          <ul>
            {topic.items.map((n) => (
              <li key={n.id} className="border-b border-slate-800 last:border-b-0">
                <a href={safeHref(n.url)} target="_blank" rel="noopener noreferrer" className="group block py-2.5">
                  <span className="block text-sm font-semibold leading-snug text-slate-100 transition group-hover:text-cyan-300">
                    {translateVi ? n.titleVi || n.title : n.title}
                  </span>
                  <span className="mt-1 block text-xs text-slate-400">{n.source} · {formatRelativeTime(n.publishedAt)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
