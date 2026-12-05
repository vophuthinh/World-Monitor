import type { TechSubCategory } from '@shared/types';

export interface TechFeedDefinition {
  name: string;
  subCategory: TechSubCategory;
  url: string;
  maxItems?: number;
}

/**
 * Comprehensive AI, Cybersecurity, Semiconductor, Cloud, Dev & Vietnam Tech catalog
 * synthesized from koala73/worldmonitor's `tech` variant (`ai`, `security`, `tech`,
 * `hardware`, `cloud`, `github`, `startups`, `regionalStartups`, `DEFAULT_ENABLED_INTEL`)
 * plus major Vietnamese technology desks. Every URL verified 200 OK without API keys.
 */
export const TECH_CYBER_FEEDS: readonly TechFeedDefinition[] = [
  // 1. AI, LLM & Frontier Research Labs
  { name: 'OpenAI News', subCategory: 'ai', url: 'https://openai.com/news/rss.xml', maxItems: 4 },
  {
    name: 'Anthropic News',
    subCategory: 'ai',
    url: 'https://news.google.com/rss/search?q=site:anthropic.com/news+when:14d&hl=en-US&gl=US&ceid=US:en',
    maxItems: 3,
  },
  { name: 'Google DeepMind', subCategory: 'ai', url: 'https://deepmind.google/blog/rss.xml', maxItems: 4 },
  { name: 'Google AI Blog', subCategory: 'ai', url: 'https://blog.google/technology/ai/rss/', maxItems: 4 },
  { name: 'Hugging Face', subCategory: 'ai', url: 'https://huggingface.co/blog/feed.xml', maxItems: 4 },
  { name: 'MIT Tech Review AI', subCategory: 'ai', url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed', maxItems: 4 },
  { name: 'IEEE Spectrum AI', subCategory: 'ai', url: 'https://spectrum.ieee.org/feeds/topic/artificial-intelligence.rss', maxItems: 4 },
  { name: 'The Verge AI', subCategory: 'ai', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', maxItems: 4 },
  { name: 'TechCrunch AI', subCategory: 'ai', url: 'https://techcrunch.com/category/artificial-intelligence/feed/', maxItems: 4 },
  { name: 'NVIDIA Technical Blog', subCategory: 'ai', url: 'https://developer.nvidia.com/blog/feed/', maxItems: 3 },
  { name: 'Simon Willison AI', subCategory: 'ai', url: 'https://simonwillison.net/atom/everything/', maxItems: 3 },
  { name: 'MarkTechPost AI', subCategory: 'ai', url: 'https://www.marktechpost.com/feed/', maxItems: 3 },
  {
    name: 'ArXiv CS.AI & LLM',
    subCategory: 'ai',
    url: 'https://export.arxiv.org/api/query?search_query=cat:cs.AI+OR+cat:cs.CL&sortBy=submittedDate&sortOrder=descending&max_results=8',
    maxItems: 3,
  },

  // 1b. Frontier AI & Agent CLI GitHub Releases (fchchen/news-dashboard pattern — 8 feeds, 0 API keys)
  { name: 'Release · Claude Code', subCategory: 'github_release', url: 'https://github.com/anthropics/claude-code/releases.atom', maxItems: 3 },
  { name: 'Release · OpenAI Codex', subCategory: 'github_release', url: 'https://github.com/openai/codex/releases.atom', maxItems: 3 },
  { name: 'Release · Gemini CLI', subCategory: 'github_release', url: 'https://github.com/google-gemini/gemini-cli/releases.atom', maxItems: 3 },
  { name: 'Release · Ollama', subCategory: 'github_release', url: 'https://github.com/ollama/ollama/releases.atom', maxItems: 3 },
  { name: 'Release · vLLM Engine', subCategory: 'github_release', url: 'https://github.com/vllm-project/vllm/releases.atom', maxItems: 3 },
  { name: 'Release · llama.cpp', subCategory: 'github_release', url: 'https://github.com/ggml-org/llama.cpp/releases.atom', maxItems: 3 },
  { name: 'Release · LangGraph', subCategory: 'github_release', url: 'https://github.com/langchain-ai/langgraph/releases.atom', maxItems: 2 },
  { name: 'Release · Cline AI', subCategory: 'github_release', url: 'https://github.com/cline/cline/releases.atom', maxItems: 2 },

  // 2. National CERTs, APT Threat Labs, Cloud/RCE & OSS Supply-Chain Security (42 verified feeds)
  {
    name: 'Cục ATTT · VNCERT & NCA VN',
    subCategory: 'cyber',
    url: 'https://news.google.com/rss/search?q=(%22C%E1%BB%A5c+An+to%C3%A0n+th%C3%B4ng+tin%22+OR+%22VNCERT%22+OR+%22Hi%E1%BB%87p+h%E1%BB%99i+An+ninh+m%E1%BA%A1ng+qu%E1%BB%91c+gia%22+OR+%22t%E1%BA%A5n+c%C3%B4ng+m%E1%BA%A1ng%22+Vi%E1%BB%87t+Nam)+when:7d&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 4,
  },
  {
    name: 'SingCERT (CSA Singapore)',
    subCategory: 'cyber',
    url: 'https://news.google.com/rss/search?q=site:csa.gov.sg+%22SingCERT%22+when:30d&hl=en-SG&gl=SG&ceid=SG:en',
    maxItems: 3,
  },
  { name: 'ACSC Australia (Cyber)', subCategory: 'cyber', url: 'https://www.cyber.gov.au/rss/alerts', maxItems: 3 },
  { name: 'HKCERT Advisories', subCategory: 'cyber', url: 'https://www.hkcert.org/getrss/security-bulletin', maxItems: 3 },
  { name: 'TWCERT/CC (Taiwan)', subCategory: 'cyber', url: 'https://www.twcert.org.tw/en/rss-104-2.xml', maxItems: 3 },
  { name: 'CERT-FR (ANSSI France)', subCategory: 'cyber', url: 'https://www.cert.ssi.gouv.fr/feed/', maxItems: 3 },
  { name: 'BSI / CERT-Bund (Đức)', subCategory: 'cyber', url: 'https://wid.cert-bund.de/content/public/securityAdvisory/rss', maxItems: 3 },
  { name: 'CISecurity Advisories', subCategory: 'cyber', url: 'https://www.cisecurity.org/feed/advisories', maxItems: 3 },
  { name: 'CISA Advisories', subCategory: 'cyber', url: 'https://www.cisa.gov/cybersecurity-advisories/all.xml', maxItems: 4 },
  { name: 'UK NCSC Advisories', subCategory: 'cyber', url: 'https://www.ncsc.gov.uk/api/1/services/v1/all-rss-feed.xml', maxItems: 3 },
  { name: 'JPCERT/CC (APAC APT)', subCategory: 'cyber', url: 'https://blogs.jpcert.or.jp/en/atom.xml', maxItems: 3 },
  { name: 'MSRC Security Updates', subCategory: 'cyber', url: 'https://api.msrc.microsoft.com/update-guide/rss', maxItems: 4 },
  { name: 'Kaspersky Securelist (APAC APT)', subCategory: 'cyber', url: 'https://securelist.com/feed/', maxItems: 4 },
  { name: 'ESET WeLiveSecurity', subCategory: 'cyber', url: 'https://www.welivesecurity.com/en/rss/feed/', maxItems: 3 },
  { name: 'watchTowr Labs (0-Day RCE)', subCategory: 'cyber', url: 'https://labs.watchtowr.com/rss/', maxItems: 3 },
  { name: 'Check Point Research', subCategory: 'cyber', url: 'https://research.checkpoint.com/feed/', maxItems: 3 },
  { name: 'Wiz Cloud Threat', subCategory: 'cyber', url: 'https://www.wiz.io/feed/rss.xml', maxItems: 3 },
  { name: 'Rapid7 Security Research', subCategory: 'cyber', url: 'https://blog.rapid7.com/rss/', maxItems: 3 },
  { name: 'Red Canary Threat Intel', subCategory: 'cyber', url: 'https://redcanary.com/feed/', maxItems: 3 },
  { name: 'Huntress Threat Labs', subCategory: 'cyber', url: 'https://www.huntress.com/blog/rss.xml', maxItems: 3 },
  { name: 'PortSwigger Web Security', subCategory: 'cyber', url: 'https://portswigger.net/research/rss', maxItems: 2 },
  { name: 'BleepingComputer Security', subCategory: 'cyber', url: 'https://www.bleepingcomputer.com/feed/', maxItems: 4 },
  { name: 'Sonatype OSS Malware', subCategory: 'cyber', url: 'https://www.sonatype.com/blog/rss.xml', maxItems: 3 },
  { name: 'Google Mandiant Intel', subCategory: 'cyber', url: 'https://cloudblog.withgoogle.com/topics/threat-intelligence/rss/', maxItems: 3 },
  { name: 'CrowdStrike Adversary', subCategory: 'cyber', url: 'https://www.crowdstrike.com/en-us/blog/feed', maxItems: 3 },
  { name: 'SentinelOne Labs', subCategory: 'cyber', url: 'https://www.sentinelone.com/labs/feed/', maxItems: 3 },
  { name: 'Trail of Bits Security', subCategory: 'cyber', url: 'https://blog.trailofbits.com/feed/', maxItems: 2 },
  { name: 'Krebs on Security', subCategory: 'cyber', url: 'https://krebsonsecurity.com/feed/', maxItems: 4 },
  { name: 'The Hacker News', subCategory: 'cyber', url: 'https://feeds.feedburner.com/TheHackersNews', maxItems: 4 },
  { name: 'The Record (Cyber)', subCategory: 'cyber', url: 'https://therecord.media/feed', maxItems: 4 },
  { name: 'Palo Alto Unit 42', subCategory: 'cyber', url: 'https://unit42.paloaltonetworks.com/feed/', maxItems: 4 },
  { name: 'Cisco Talos Intel', subCategory: 'cyber', url: 'https://blog.talosintelligence.com/rss/', maxItems: 3 },
  { name: 'Google Project Zero', subCategory: 'cyber', url: 'https://googleprojectzero.blogspot.com/feeds/posts/default', maxItems: 3 },
  { name: 'Zero Day Initiative', subCategory: 'cyber', url: 'https://www.zerodayinitiative.com/blog?format=rss', maxItems: 3 },
  { name: 'Dark Reading', subCategory: 'cyber', url: 'https://www.darkreading.com/rss.xml', maxItems: 3 },
  { name: 'SecurityWeek', subCategory: 'cyber', url: 'https://www.securityweek.com/feed/', maxItems: 3 },
  { name: 'CyberScoop', subCategory: 'cyber', url: 'https://www.cyberscoop.com/feed/', maxItems: 3 },
  { name: 'SANS Storm Center', subCategory: 'cyber', url: 'https://isc.sans.edu/rssfeed_full.xml', maxItems: 2 },
  { name: 'Schneier on Security', subCategory: 'cyber', url: 'https://www.schneier.com/feed/atom/', maxItems: 3 },
  { name: 'Malwarebytes Labs', subCategory: 'cyber', url: 'https://www.malwarebytes.com/blog/feed/index.xml', maxItems: 3 },
  { name: 'Graham Cluley Cyber', subCategory: 'cyber', url: 'https://grahamcluley.com/feed/', maxItems: 2 },
  { name: 'Wired Security', subCategory: 'cyber', url: 'https://www.wired.com/feed/category/security/latest/rss', maxItems: 3 },

  // 3. Semiconductors, Cloud, Developer & Global Tech Industry
  { name: 'BBC Technology', subCategory: 'tech_infra', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', maxItems: 4 },
  { name: 'BBC Science & AI', subCategory: 'ai', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', maxItems: 3 },
  { name: 'Ars Technica', subCategory: 'tech_infra', url: 'https://feeds.arstechnica.com/arstechnica/index', maxItems: 4 },
  { name: 'The Verge', subCategory: 'tech_infra', url: 'https://www.theverge.com/rss/index.xml', maxItems: 3 },
  { name: 'MIT Tech Review', subCategory: 'tech_infra', url: 'https://www.technologyreview.com/feed/', maxItems: 3 },
  { name: 'Nature Technology', subCategory: 'tech_infra', url: 'https://www.nature.com/subjects/technology/nature.rss', maxItems: 3 },
  { name: 'TechCrunch', subCategory: 'tech_infra', url: 'https://techcrunch.com/feed/', maxItems: 3 },
  { name: 'Wired', subCategory: 'tech_infra', url: 'https://www.wired.com/feed/rss', maxItems: 3 },
  { name: 'The Register', subCategory: 'tech_infra', url: 'https://www.theregister.com/headlines.atom', maxItems: 3 },
  { name: "Tom's Hardware (Chips)", subCategory: 'tech_infra', url: 'https://www.tomshardware.com/feeds/all', maxItems: 3 },
  { name: 'Semiconductor Eng.', subCategory: 'tech_infra', url: 'https://semiengineering.com/feed/', maxItems: 3 },
  { name: 'SiliconANGLE Cloud', subCategory: 'tech_infra', url: 'https://siliconangle.com/feed/', maxItems: 3 },
  { name: 'GitHub Blog', subCategory: 'tech_infra', url: 'https://github.blog/feed/', maxItems: 3 },
  { name: 'Cloudflare Blog', subCategory: 'tech_infra', url: 'https://blog.cloudflare.com/rss/', maxItems: 3 },
  { name: 'AWS What is New', subCategory: 'tech_infra', url: 'https://aws.amazon.com/about-aws/whats-new/recent/feed/', maxItems: 2 },
  { name: 'Lobsters Dev', subCategory: 'tech_infra', url: 'https://lobste.rs/rss', maxItems: 3 },
  { name: 'DEV Community', subCategory: 'tech_infra', url: 'https://dev.to/feed', maxItems: 2 },
  { name: 'Product Hunt', subCategory: 'tech_infra', url: 'https://www.producthunt.com/feed', maxItems: 2 },
  { name: 'Crunchbase Startups', subCategory: 'tech_infra', url: 'https://news.crunchbase.com/feed/', maxItems: 3 },
  { name: 'Tech in Asia', subCategory: 'tech_infra', url: 'https://www.techinasia.com/feed', maxItems: 3 },
  { name: 'Rest of World Tech', subCategory: 'tech_infra', url: 'https://restofworld.org/feed/latest/', maxItems: 3 },

  // 4. Bộ Khoa học & Công nghệ + Báo Công nghệ & Chuyển đổi số Việt Nam
  { name: 'Bộ KH&CN (mst.gov.vn)', subCategory: 'vn_tech', url: 'https://mst.gov.vn/rss/home.rss', maxItems: 6 },
  { name: 'Bộ KH&CN Chính sách', subCategory: 'vn_tech', url: 'https://mst.gov.vn/rss/tieu-diem-chinh-sach.rss', maxItems: 5 },
  { name: 'Tạp chí Tia Sáng (Bộ KH&CN)', subCategory: 'vn_tech', url: 'https://tiasang.com.vn/rss/khoa-hoc-cong-nghe.rss', maxItems: 5 },
  { name: 'VnExpress Số hóa', subCategory: 'vn_tech', url: 'https://vnexpress.net/rss/so-hoa.rss', maxItems: 5 },
  { name: 'VnExpress KH-CN', subCategory: 'vn_tech', url: 'https://vnexpress.net/rss/khoa-hoc-cong-nghe.rss', maxItems: 5 },
  { name: 'GenK', subCategory: 'vn_tech', url: 'https://genk.vn/rss/home.rss', maxItems: 5 },
  { name: 'VietnamPlus Công nghệ', subCategory: 'vn_tech', url: 'https://www.vietnamplus.vn/rss/congnghe-212.rss', maxItems: 5 },
  { name: 'Tuổi Trẻ Công nghệ', subCategory: 'vn_tech', url: 'https://tuoitre.vn/rss/nhip-song-so.rss', maxItems: 5 },
  { name: 'Thanh Niên Công nghệ', subCategory: 'vn_tech', url: 'https://thanhnien.vn/rss/cong-nghe.rss', maxItems: 5 },
  { name: 'Dân Trí Công nghệ', subCategory: 'vn_tech', url: 'https://dantri.com.vn/rss/cong-nghe.rss', maxItems: 5 },
  { name: 'VietNamNet Công nghệ', subCategory: 'vn_tech', url: 'https://vietnamnet.vn/rss/cong-nghe.rss', maxItems: 5 },
  {
    name: 'Tạp chí TT&TT · An toàn thông tin',
    subCategory: 'vn_tech',
    url: 'https://news.google.com/rss/search?q=(site:ictvietnam.vn+OR+site:antoanthongtin.vn)+when:7d&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 5,
  },
  {
    name: 'VINASA · VNISA · Kinh tế số',
    subCategory: 'vn_tech',
    url: 'https://news.google.com/rss/search?q=(site:vinasa.org.vn+OR+site:vnisa.org.vn+OR+(site:vneconomy.vn+%22chuy%E1%BB%83n+%C4%91%E1%BB%95i+s%E1%BB%91%22))+when:7d&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 5,
  },
];

export const CISA_KEV_JSON_URL =
  'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
export const HF_DAILY_PAPERS_URL = 'https://huggingface.co/api/daily_papers?limit=8';
export const RANSOMWARE_LIVE_RECENT_URL = 'https://api.ransomware.live/v2/recentvictims';
export const GITHUB_CRITICAL_ADVISORIES_URL =
  'https://api.github.com/advisories?type=reviewed&severity=critical&per_page=6';
export const GITHUB_MALWARE_ADVISORIES_URL =
  'https://api.github.com/advisories?type=malware&per_page=6';
export const GITHUB_TRENDING_DAILY_URL = 'https://github.com/trending?since=daily';
export const GITHUB_TRENDING_WEEKLY_URL = 'https://github.com/trending?since=weekly';

export const INFRA_STATUS_TARGETS: ReadonlyArray<{ name: string; pageUrl: string; apiUrl: string }> = [
  { name: 'OpenAI', pageUrl: 'https://status.openai.com', apiUrl: 'https://status.openai.com/api/v2/summary.json' },
  { name: 'Anthropic', pageUrl: 'https://status.anthropic.com', apiUrl: 'https://status.anthropic.com/api/v2/summary.json' },
  { name: 'GitHub', pageUrl: 'https://www.githubstatus.com', apiUrl: 'https://www.githubstatus.com/api/v2/summary.json' },
  { name: 'Cloudflare', pageUrl: 'https://www.cloudflarestatus.com', apiUrl: 'https://www.cloudflarestatus.com/api/v2/summary.json' },
];
