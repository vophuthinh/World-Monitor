import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CURATED_RSS_FEEDS } from '../server/collectors/polymarket-news';
import {
  parseEmergingThreatsCompromisedIps,
  parseIpsumMultiBlacklistIps,
} from '../server/collectors/cyber-threats';
import {
  TECH_CYBER_FEEDS,
  canClusterTechStory,
  fetchTechCyberIntelligence,
  isTechArticle,
  mergeBalancedTechItems,
  normalizeAwsStatusData,
  normalizeAzureStatusRss,
  normalizeCisaKevCatalog,
  normalizeGitHubSecurityAdvisories,
  normalizeGoogleCloudStatus,
  normalizeHuggingFaceDailyPapers,
  normalizeStatuspageSummary,
  parseGitHubTrendingHtml,
  parseTechFeedXml,
} from '../server/collectors/tech-cyber-intel';
import {
  AWS_STATUS_DATA_URL,
  AZURE_STATUS_RSS_URL,
  GCP_STATUS_INCIDENTS_URL,
  INFRA_STATUS_TARGETS,
  NCA_VN_NEWS_JSON_URL,
} from '../server/collectors/tech/feeds';
import { azureUpdatesToRss } from '../server/collectors/tech/release-comms';
import { loadPoliteFetch, politeFetch } from '../server/collectors/tech/polite-fetch';
import { normalizeShodanInternetDb } from '../server/lib/ioc-scanner';
import { rememberVerdict } from '../server/lib/news-verdicts';
import { VietnamTranslator } from '../server/lib/translator';

describe('Dedicated AI, Tech, Semiconductor & Cybersecurity Intelligence Collector (Koala73 + VN)', () => {
  it('configures 40+ verified AI, Cybersecurity, Tech/Chip/Cloud, and Vietnamese Tech RSS/Atom feeds', () => {
    expect(TECH_CYBER_FEEDS.length).toBeGreaterThanOrEqual(40);

    const subCats = new Set(TECH_CYBER_FEEDS.map((f) => f.subCategory));
    expect(subCats.has('ai')).toBe(true);
    expect(subCats.has('cyber')).toBe(true);
    expect(subCats.has('tech_infra')).toBe(true);
    expect(subCats.has('vn_tech')).toBe(true);

    const names = TECH_CYBER_FEEDS.map((f) => f.name).join(' | ');
    expect(names).toContain('OpenAI');
    expect(names).toContain('DeepMind');
    expect(names).toContain('Hugging Face');
    expect(names).toContain('Krebs on Security');
    expect(names).toContain('CISA');
    expect(names).toContain('Palo Alto Unit 42');
    expect(names).toContain('Google Project Zero');
    expect(names).toContain('Ars Technica');
    expect(names).toContain('MIT Tech Review');
    expect(names).toContain('VnExpress Số hóa');
    expect(names).toContain('Tuổi Trẻ Công nghệ');
  });

  it('expands general geopolitical & defense intel feeds with Koala73 sources (Defense One, TWZ, Bellingcat, SCMP, Diplomat)', () => {
    expect(CURATED_RSS_FEEDS.length).toBeGreaterThanOrEqual(25);
    const names = CURATED_RSS_FEEDS.map((f) => f.name).join(' | ');
    expect(names).toContain('Defense One');
    expect(names).toContain('The War Zone');
    expect(names).toContain('Bellingcat');
    expect(names).toContain('The Diplomat');
    expect(names).toContain('South China Morning Post');
  });

  it('imports GenK RSS articles as Vietnamese technology news', () => {
    const feed = TECH_CYBER_FEEDS.find((item) => item.name === 'GenK');
    expect(feed).toBeDefined();
    if (!feed) throw new Error('GenK feed is not configured');

    const items = parseTechFeedXml(`<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><item>
        <title><![CDATA[Tin công nghệ Việt Nam]]></title>
        <link>https://genk.vn/bai-viet-thu-nghiem.chn</link>
        <pubDate>Fri, 04 Dec 2026 15:00:00 +0700</pubDate>
      </item></channel></rss>`, feed);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      source: 'GenK',
      subCategory: 'vn_tech',
      title: 'Tin công nghệ Việt Nam',
      titleVi: 'Tin công nghệ Việt Nam',
      url: 'https://genk.vn/bai-viet-thu-nghiem.chn',
      publishedAt: Date.parse('2026-12-04T08:00:00Z'),
    });
  });

  it.each([
    ['VietnamPlus Công nghệ', 'vn_tech', 'https://www.vietnamplus.vn/example', 'Tin công nghệ'],
    ['IEEE Spectrum AI', 'ai', 'https://spectrum.ieee.org/example', 'AI research'],
    ['Nature Technology', 'tech_infra', 'https://www.nature.com/articles/example', 'Technology research'],
  ] as const)('imports %s in the correct category', (name, subCategory, url, title) => {
    const feed = TECH_CYBER_FEEDS.find((item) => item.name === name);
    expect(feed).toBeDefined();
    if (!feed) throw new Error(`${name} feed is not configured`);

    const items = parseTechFeedXml(`<rss><channel><item>
      <title>${title}</title><link>${url}</link>
      <pubDate>Fri, 04 Dec 2026 08:00:00 GMT</pubDate>
    </item></channel></rss>`, feed);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      source: name,
      subCategory,
      title,
      url,
      publishedAt: Date.parse('2026-12-04T08:00:00Z'),
      ...(subCategory === 'vn_tech' ? { titleVi: title } : {}),
    });
  });

  it('normalizes CISA Known Exploited Vulnerabilities (KEV) JSON into cyber CVE items', () => {
    const items = normalizeCisaKevCatalog({
      vulnerabilities: [
        {
          cveID: 'CVE-2026-1111',
          vendorProject: 'Palo Alto Networks',
          product: 'PAN-OS',
          vulnerabilityName: 'PAN-OS Command Injection Vulnerability',
          dateAdded: '2026-11-20',
          shortDescription: 'Active exploitation detected in firewall management interface.',
          knownRansomwareCampaignUse: 'Known',
        },
        {
          cveID: 'CVE-2026-2222',
          vendorProject: 'Ivanti',
          product: 'Connect Secure',
          vulnerabilityName: 'Ivanti Auth Bypass',
          dateAdded: '2026-11-21',
        },
      ],
    });

    expect(items).toHaveLength(2);
    expect(items[0].cveId).toBe('CVE-2026-2222');
    expect(items[1].cveId).toBe('CVE-2026-1111');
    expect(items[1].subCategory).toBe('cyber');
    expect(items[1].severity).toBe('critical');
    expect(items[1].url).toContain('nvd.nist.gov/vuln/detail/CVE-2026-1111');
  });

  it('normalizes OpenAI / Anthropic / GitHub / Cloudflare Statuspage summary JSON accurately', () => {
    const okStatus = normalizeStatuspageSummary('OpenAI', 'https://status.openai.com', {
      status: { indicator: 'none', description: 'All Systems Operational' },
    });
    expect(okStatus.level).toBe('operational');

    const degradedStatus = normalizeStatuspageSummary('Cloudflare', 'https://www.cloudflarestatus.com', {
      status: { indicator: 'minor', description: 'Partially Degraded Service' },
    });
    expect(degradedStatus.level).toBe('degraded');
    expect(degradedStatus.description).toBe('Partially Degraded Service');
  });

  it('caps per-source volume in mergeBalancedTechItems so high-frequency feeds never drown out frontier labs', () => {
    const noisyAws = Array.from({ length: 12 }, (_, idx) => ({
      id: `aws:${idx}`,
      title: `AWS update ${idx}`,
      source: 'AWS What is New',
      subCategory: 'tech_infra' as const,
      publishedAt: 1_700_000_000_000 - idx * 1000,
      url: `https://aws.amazon.com/new/${idx}`,
    }));
    const openAiPost = {
      id: 'openai:1',
      title: 'Introducing next-gen reasoning model',
      source: 'OpenAI News',
      subCategory: 'ai' as const,
      publishedAt: 1_699_900_000_000,
      url: 'https://openai.com/index/model',
    };

    const merged = mergeBalancedTechItems([...noisyAws, openAiPost], 4);
    const awsCount = merged.filter((x) => x.source === 'AWS What is New').length;
    expect(awsCount).toBeLessThanOrEqual(4);
    expect(merged.some((x) => x.id === 'openai:1')).toBe(true);
  });

  it('parses GitHub Trending HTML (daily & weekly) accurately without matching SVG <path> tags', () => {
    const sampleHtml = `
      <div>
        <article class="Box-row">
          <div class="float-right"><svg><path d="M8 14.25"></path></svg></div>
          <h2 class="h3 lh-condensed">
            <a href="/elementalsouls/Claude-BugHunter" class="Link">
              <span class="text-normal">elementalsouls /</span> Claude-BugHunter
            </a>
          </h2>
          <p class="col-9 color-fg-muted my-1">
            A Claude Code skill bundle for bug hunting &amp; red-team work.
          </p>
          <div class="f6 color-fg-muted mt-2">
            <span>
              <span class="repo-language-color" style="background-color: #3572A5"></span>
              <span itemprop="programmingLanguage">Python</span>
            </span>
            <a href="/elementalsouls/Claude-BugHunter/stargazers">16,602</a>
            <a href="/elementalsouls/Claude-BugHunter/forks">1,878</a>
            <span class="float-sm-right">1,803 stars today</span>
          </div>
        </article>
        <article class="Box-row">
          <h2 class="h3 lh-condensed">
            <a href="/cursor/plugins">cursor / plugins</a>
          </h2>
          <p class="col-9 color-fg-muted my-1">Cursor plugin specification and official plugins.</p>
          <div class="f6 color-fg-muted mt-2">
            <span class="repo-language-color" style="background-color: #3178c6"></span>
            <span itemprop="programmingLanguage">TypeScript</span>
            <a href="/cursor/plugins/stargazers">18,202</a>
            <a href="/cursor/plugins/forks">1,989</a>
            <span class="float-sm-right">260 stars today</span>
          </div>
        </article>
      </div>
    `;

    const parsed = parseGitHubTrendingHtml(sampleHtml, 'daily');
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      rank: 1,
      fullName: 'elementalsouls/Claude-BugHunter',
      owner: 'elementalsouls',
      repoName: 'Claude-BugHunter',
      description: 'A Claude Code skill bundle for bug hunting & red-team work.',
      language: 'Python',
      languageColor: '#3572A5',
      totalStars: 16602,
      forks: 1878,
      periodStars: 1803,
      period: 'daily',
      url: 'https://github.com/elementalsouls/Claude-BugHunter',
    });
    expect(parsed[1]).toMatchObject({
      rank: 2,
      fullName: 'cursor/plugins',
      language: 'TypeScript',
      languageColor: '#3178c6',
      totalStars: 18202,
      periodStars: 260,
    });
  });

  it('normalizes Hugging Face Daily Papers JSON, truncates multi-megabyte MSRC RSS safely, and deduplicates overlapping CVEs/headlines', () => {
    const hfItems = normalizeHuggingFaceDailyPapers([
      {
        title: 'Multi-Agent Verification for Tool-Augmented LLMs',
        publishedAt: '2026-12-04T14:00:00.000Z',
        paper: { id: '2612.01234', upvotes: 64 },
      },
    ]);
    expect(hfItems).toHaveLength(1);
    expect(hfItems[0]).toMatchObject({
      id: 'hf-paper:2612.01234',
      source: 'HF Daily Papers (▲64)',
      subCategory: 'ai',
      url: 'https://huggingface.co/papers/2612.01234',
    });

    const msrcFeed = TECH_CYBER_FEEDS.find((f) => f.name === 'MSRC Security Updates')!;
    const padding = '<!-- ' + 'x'.repeat(130_000) + ' -->';
    const bigMsrcXml = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
      <item><title>CVE-2026-69515 Azure Portal Elevation of Privilege Vulnerability</title>
      <link>https://msrc.microsoft.com/update-guide/vulnerability/CVE-2026-69515</link>
      <pubDate>Thu, 03 Dec 2026 08:00:00 -0800</pubDate></item>${padding}
    </channel></rss>`;
    const msrcItems = parseTechFeedXml(bigMsrcXml, msrcFeed);
    expect(msrcItems).toHaveLength(1);
    expect(msrcItems[0].cveId).toBe('CVE-2026-69515');

    // Same CVE across CISA KEV + NVD + MSRC collapses to 1 entry (preferring CISA KEV)
    const deduped = mergeBalancedTechItems([
      msrcItems[0],
      {
        id: 'nvd:CVE-2026-69515',
        title: 'CVE-2026-69515: Improper input validation in Azure Portal',
        source: 'NIST NVD CVE 2.0',
        subCategory: 'cyber',
        cveId: 'CVE-2026-69515',
        cvssScore: 8.8,
        publishedAt: Date.now(),
        url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-69515',
      },
      {
        id: 'cisa-kev:CVE-2026-69515',
        title: 'CVE-2026-69515 (Microsoft): Azure Portal EoP [Active Ransomware]',
        source: 'CISA KEV Exploit',
        subCategory: 'cyber',
        cveId: 'CVE-2026-69515',
        severity: 'critical',
        publishedAt: Date.now() - 5_000,
        url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-69515',
      },
    ]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].source).toBe('CISA KEV Exploit');
  });

  it('registers regional APAC/EU CERTs and tier-1 APT/RCE/supply-chain labs with zero duplicate URLs or names', () => {
    const urls = TECH_CYBER_FEEDS.map((f) => f.url.trim().toLowerCase());
    const names = TECH_CYBER_FEEDS.map((f) => f.name.trim().toLowerCase());
    expect(new Set(urls).size).toBe(TECH_CYBER_FEEDS.length);
    expect(new Set(names).size).toBe(TECH_CYBER_FEEDS.length);

    const cyberFeeds = TECH_CYBER_FEEDS.filter((f) => f.subCategory === 'cyber');
    expect(cyberFeeds.length).toBeGreaterThanOrEqual(42);

    const cyberNames = cyberFeeds.map((f) => f.name).join(' | ');
    for (const expected of [
      'Cục ATTT · VNCERT & NCA VN',
      'SingCERT (CSA Singapore)',
      'ACSC Australia (Cyber)',
      'HKCERT Advisories',
      'TWCERT/CC (Taiwan)',
      'CERT-FR (ANSSI France)',
      'BSI / CERT-Bund (Đức)',
      'CISecurity Advisories',
      'Kaspersky Securelist (APAC APT)',
      'ESET WeLiveSecurity',
      'watchTowr Labs (0-Day RCE)',
      'Check Point Research',
      'Wiz Cloud Threat',
      'Rapid7 Security Research',
      'Red Canary Threat Intel',
      'Huntress Threat Labs',
      'PortSwigger Web Security',
      'BleepingComputer Security',
      'Sonatype OSS Malware',
    ]) {
      expect(cyberNames).toContain(expected);
    }
  });

  it('normalizes GitHub Security Advisories for critical CVEs and open-source supply-chain malware (MITRE T1195.002)', () => {
    const items = normalizeGitHubSecurityAdvisories(
      [
        {
          ghsa_id: 'GHSA-xxxx-1111-2222',
          cve_id: 'CVE-2026-88888',
          summary: 'Unauthenticated Remote Code Execution in Kubernetes Ingress',
          html_url: 'https://github.com/advisories/GHSA-xxxx-1111-2222',
          published_at: '2026-12-05T02:00:00Z',
          severity: 'critical',
          cvss: { score: 9.8 },
          vulnerabilities: [{ package: { ecosystem: 'go', name: 'k8s.io/ingress-nginx' } }],
        },
      ],
      [
        {
          ghsa_id: 'GHSA-malw-9999-0000',
          cve_id: null,
          summary: 'Malicious credential stealer in typosquatted npm package',
          html_url: 'https://github.com/advisories/GHSA-malw-9999-0000',
          published_at: '2026-12-05T03:00:00Z',
          type: 'malware',
          severity: 'critical',
          vulnerabilities: [{ package: { ecosystem: 'npm', name: 'vite-plugin-auth-helper' } }],
        },
      ],
    );

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: 'ghsa:GHSA-XXXX-1111-2222',
      source: 'GitHub Security Advisories',
      subCategory: 'cyber',
      severity: 'critical',
      cveId: 'CVE-2026-88888',
      cvssScore: 9.8,
    });
    expect(items[0].title).toContain('[GO: k8s.io/ingress-nginx]');

    expect(items[1]).toMatchObject({
      id: 'ghsa:GHSA-MALW-9999-0000',
      source: 'GitHub Supply-Chain Malware',
      subCategory: 'cyber',
      severity: 'critical',
    });
    expect(items[1].title).toContain('[NPM: vite-plugin-auth-helper]');
    expect(items[1].mitreTtps?.some((t) => t.id === 'T1195.002')).toBe(true);
  });

  it('parses Stamparm IPSUM multi-blacklist & Proofpoint Emerging Threats IPs while filtering private ranges', () => {
    const ipsum = parseIpsumMultiBlacklistIps(`
      # IPSUM aggregated threat feed
      193.47.62.152\t8
      185.220.101.42\t5
      10.0.0.8\t9
      127.0.0.1\t9
    `);
    expect(ipsum).toHaveLength(2);
    expect(ipsum[0]).toMatchObject({
      ip: '193.47.62.152',
      sourceName: 'Stamparm IPSUM Threat Feed',
      severity: 'critical',
      attackVolume: 8,
    });
    expect(ipsum[1].severity).toBe('high');

    const et = parseEmergingThreatsCompromisedIps(`
      # Proofpoint Emerging Threats compromised hosts
      192.168.1.10
      45.148.10.240
    `);
    expect(et).toHaveLength(1);
    expect(et[0]).toMatchObject({
      ip: '45.148.10.240',
      sourceName: 'Emerging Threats Compromised',
      severity: 'high',
    });
  });

  it('enriches IP IOC risk levels with GreyNoise Community mass-scanner vs RIOT benign classification', () => {
    const maliciousScanner = normalizeShodanInternetDb(
      '193.47.62.152',
      { ports: [22, 443], vulns: [] },
      { country: 'Netherlands', city: 'Amsterdam', org: 'Example Hosting' },
      {
        ip: '193.47.62.152',
        noise: true,
        riot: false,
        classification: 'malicious',
        name: 'Mirai Scanner',
        last_seen: '2026-12-05',
        link: 'https://viz.greynoise.io/ip/193.47.62.152',
      },
    );
    expect(maliciousScanner.riskLevel).toBe('critical');
    expect(maliciousScanner.greynoiseClassification).toBe('malicious');
    expect(maliciousScanner.greynoiseScannerNoise).toBe(true);
    expect(maliciousScanner.greynoiseActorName).toBe('Mirai Scanner');
    expect(maliciousScanner.greynoiseUrl).toBe('https://viz.greynoise.io/ip/193.47.62.152');

    const riotBenignDns = normalizeShodanInternetDb(
      '8.8.8.8',
      { ports: [53, 443], vulns: [] },
      { country: 'United States', org: 'Google LLC' },
      {
        ip: '8.8.8.8',
        noise: false,
        riot: true,
        classification: 'benign',
        name: 'Google Public DNS',
        link: 'https://viz.greynoise.io/ip/8.8.8.8',
      },
    );
    expect(riotBenignDns.riskLevel).toBe('low');
    expect(riotBenignDns.greynoiseRiot).toBe(true);
    expect(riotBenignDns.greynoiseClassification).toBe('benign');
  });

  it('registers Microsoft feeds across all 3 topics (product_news, use_cases, ms_learn) with unique URLs', () => {
    const msFeeds = TECH_CYBER_FEEDS.filter((f) => f.subCategory === 'microsoft');
    expect(msFeeds.length).toBeGreaterThanOrEqual(15);

    const topics = new Set(msFeeds.map((f) => f.msTopic));
    expect(topics).toEqual(new Set(['product_news', 'use_cases', 'ms_learn']));

    const msNames = msFeeds.map((f) => f.name).join(' | ');
    expect(msNames).toContain('Azure Updates');
    expect(msNames).toContain('Microsoft Foundry');
    expect(msNames).toContain('Customer Stories');
    expect(msNames).toContain('Azure Architecture Center');
    expect(msNames).toContain('MS Learn');
  });

  it('filters static root hubs from learn.microsoft.com/api/search/rss and sorts newest articles first', () => {
    const learnFeed = TECH_CYBER_FEEDS.find(
      (f) => f.subCategory === 'microsoft' && f.url.includes('learn.microsoft.com/api/search/rss'),
    );
    expect(learnFeed).toBeDefined();

    const xml = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
      <item>
        <title>.NET documentation - .NET</title>
        <link>https://learn.microsoft.com/en-us/dotnet/</link>
        <pubDate>Fri, 09 Oct 2026 12:14:00 GMT</pubDate>
      </item>
      <item>
        <title>Microsoft Foundry documentation</title>
        <link>https://learn.microsoft.com/en-us/azure/foundry/</link>
        <pubDate>Tue, 17 Nov 2026 19:54:00 GMT</pubDate>
      </item>
      <item>
        <title>Build a multi-agent workflow in Azure Architecture Center - Microsoft Learn</title>
        <link>https://learn.microsoft.com/en-us/azure/architecture/ai-ml/idea/multi-agent-workflow</link>
        <pubDate>Tue, 01 Dec 2026 08:00:00 GMT</pubDate>
      </item>
      <item>
        <title>What's new in Copilot Studio - Microsoft Copilot Studio</title>
        <link>https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new</link>
        <pubDate>Fri, 04 Dec 2026 01:04:00 GMT</pubDate>
      </item>
    </channel></rss>`;

    const parsed = parseTechFeedXml(xml, { ...learnFeed!, maxItems: 2 });
    expect(parsed).toHaveLength(2);
    expect(parsed[0].url).toBe('https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new');
    expect(parsed[0].msTopic).toBe('ms_learn');
    expect(parsed[1].url).toBe('https://learn.microsoft.com/en-us/azure/architecture/ai-ml/idea/multi-agent-workflow');
    expect(parsed[1].title).toBe('Build a multi-agent workflow in Azure Architecture Center');
  });

  it('keeps legitimate Microsoft Cloud/Use-Case articles in isTechArticle even when Groq LLM verdict rejects non-AI/chip topics, while still blocking webinar/Magic Quadrant promos', () => {
    const cloudArchTitle = 'Hub-spoke network topology with Azure Firewall';
    rememberVerdict('tech', cloudArchTitle, false);

    expect(
      isTechArticle({
        source: 'Azure Architecture Center',
        subCategory: 'microsoft',
        title: cloudArchTitle,
      }),
    ).toBe(true);
    expect(
      isTechArticle({
        source: 'Microsoft Official Blog',
        subCategory: 'microsoft',
        title: 'Microsoft named a Leader in the 2026 Magic Quadrant for Cloud',
      }),
    ).toBe(false);
  });

  it('normalizes Azure Status RSS for operational (empty channel) vs active incident feeds', () => {
    const healthy = normalizeAzureStatusRss(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Azure Status</title></channel></rss>`,
    );
    expect(healthy).toEqual({
      name: 'Azure',
      level: 'operational',
      description: 'Operational',
      url: 'https://azure.status.microsoft/en-us/status',
    });

    const incident = normalizeAzureStatusRss(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
        <item><title>Major outage impacting Azure OpenAI in Southeast Asia</title></item>
      </channel></rss>`,
    );
    expect(incident.name).toBe('Azure');
    expect(incident.level).toBe('outage');
    expect(incident.description).toContain('Azure OpenAI in Southeast Asia');
  });

  it('rejects non-RSS HTML responses, evaluates all active items, and avoids false-positive "down" matches in normalizeAzureStatusRss', () => {
    expect(() => normalizeAzureStatusRss('<!doctype html><html><body>Access Denied</body></html>')).toThrow();

    const multiItem = normalizeAzureStatusRss(`<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
      <item><title>[Resolved] Previous storage issue mitigated</title></item>
      <item><title>Investigating elevated latency narrowed down to non-critical batch jobs</title></item>
      <item><title><![CDATA[Service unavailable impacting Azure SQL in East Asia]]></title></item>
    </channel></rss>`);
    expect(multiItem.level).toBe('outage');
    expect(multiItem.description).toContain('Service unavailable impacting Azure SQL');

    const degradedOnly = normalizeAzureStatusRss(`<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
      <item><title>Root cause narrowed down to scale-down throttling with no major impact</title></item>
    </channel></rss>`);
    expect(degradedOnly.level).toBe('degraded');
  });

  it('preserves multi-week Microsoft use_cases and ms_learn items under high daily feed volume in mergeBalancedTechItems', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    const dailyFlood = Array.from({ length: 340 }, (_, i) => ({
      id: `daily:${i}`,
      title: `Unique daily cyber advisory bulletin number ${i} on distinct target`,
      source: `DailySource-${Math.floor(i / 4)}`,
      subCategory: 'cyber' as const,
      publishedAt: now - i * 60_000,
      url: `https://security.example.com/post/${i}`,
    }));
    const olderUseCase = {
      id: 'ms-uc:1',
      title: 'Zurich reaches 93% Copilot adoption across global underwriting teams',
      source: 'Microsoft Customer Stories',
      subCategory: 'microsoft' as const,
      msTopic: 'use_cases' as const,
      publishedAt: now - 25 * 86_400_000,
      url: 'https://www.microsoft.com/en/customers/story/zurich',
    };
    const olderMsLearn = {
      id: 'ms-learn:1',
      title: 'Baseline Foundry chat reference architecture in landing zones',
      source: 'MS Learn · Architecture & Adoption',
      subCategory: 'microsoft' as const,
      msTopic: 'ms_learn' as const,
      publishedAt: now - 30 * 86_400_000,
      url: 'https://learn.microsoft.com/en-us/azure/architecture/ai-ml/architecture/baseline-foundry',
    };

    const merged = mergeBalancedTechItems([...dailyFlood, olderUseCase, olderMsLearn], 4, 330);
    expect(merged.length).toBeLessThanOrEqual(330);
    expect(merged.some((x) => x.id === 'ms-uc:1')).toBe(true);
    expect(merged.some((x) => x.id === 'ms-learn:1')).toBe(true);
  });

  it('clamps future pubDates on tech feeds and drops undated entries from learn.microsoft.com/api/search/rss', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    const vsCodeFeed = TECH_CYBER_FEEDS.find((f) => f.name === 'VS Code Blog')!;
    const futureAtom = `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <title>Visual Studio Code 1.150 (Insiders)</title>
        <link rel="alternate" href="https://code.visualstudio.com/updates/v1_150" />
        <updated>2026-12-09T17:00:00Z</updated>
      </entry>
    </feed>`;
    const vsParsed = parseTechFeedXml(futureAtom, vsCodeFeed, now);
    expect(vsParsed).toHaveLength(1);
    expect(vsParsed[0].publishedAt).toBe(now);

    const learnFeed = TECH_CYBER_FEEDS.find((f) =>
      f.url.includes('learn.microsoft.com/api/search/rss'),
    )!;
    const undatedLearnXml = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
      <item>
        <title>Undated Evergreen Guide</title>
        <link>https://learn.microsoft.com/en-us/azure/ai-foundry/concepts/agents</link>
      </item>
      <item>
        <title>Dated Release Notes</title>
        <link>https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new</link>
        <pubDate>Thu, 03 Dec 2026 08:00:00 GMT</pubDate>
      </item>
    </channel></rss>`;
    const learnParsed = parseTechFeedXml(undatedLearnXml, learnFeed, now);
    expect(learnParsed).toHaveLength(1);
    expect(learnParsed[0].title).toBe('Dated Release Notes');
  });

  it('filters Google News MS Learn static hub & exam titles and scopes MS Learn Architecture query to Documentation', () => {
    const archFeed = TECH_CYBER_FEEDS.find((f) => f.name === 'MS Learn · Architecture & Adoption')!;
    expect(archFeed.url).toContain('category%20eq%20%27Documentation%27');
    expect(archFeed.url).not.toContain('scope=');

    const gnewsLearnFeed = TECH_CYBER_FEEDS.find((f) => f.name === 'MS Learn · Cập nhật mới')!;
    const xml = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
      <item>
        <title>Cloud Adoption Framework for Azure - Cloud Adoption Framework - Microsoft Learn</title>
        <link>https://news.google.com/rss/articles/CBMi1</link>
        <pubDate>Fri, 04 Dec 2026 08:00:00 GMT</pubDate>
      </item>
      <item>
        <title>Study guide for Exam AB-100: Agentic AI Architect - Microsoft Learn</title>
        <link>https://news.google.com/rss/articles/CBMi2</link>
        <pubDate>Fri, 04 Dec 2026 08:00:00 GMT</pubDate>
      </item>
      <item>
        <title>Use Copilot Cowork for multi-step workflows - Microsoft Learn</title>
        <link>https://news.google.com/rss/articles/CBMi3</link>
        <pubDate>Thu, 03 Dec 2026 08:00:00 GMT</pubDate>
      </item>
    </channel></rss>`;
    const parsed = parseTechFeedXml(xml, gnewsLearnFeed);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe('Use Copilot Cowork for multi-step workflows');
  });

  it('allows Microsoft articles to cluster across feeds while keeping releases and CVEs unclustered', () => {
    expect(
      canClusterTechStory({
        source: 'Azure Blog',
        subCategory: 'microsoft',
      }),
    ).toBe(true);
    expect(
      canClusterTechStory({
        source: 'Release · MS Agent Framework',
        subCategory: 'microsoft',
      }),
    ).toBe(false);
    expect(
      canClusterTechStory({
        source: 'Microsoft Security Blog',
        subCategory: 'microsoft',
        cveId: 'CVE-2026-9999',
      }),
    ).toBe(false);
  });

  it('masks Microsoft product names (Azure, Foundry, Entra, Teams) during Vietnamese translation and uses active Agent Framework feed', async () => {
    const names = TECH_CYBER_FEEDS.map((f) => f.name);
    expect(names).toContain('Release · MS Agent Framework');
    expect(names).not.toContain('Release · MS AutoGen');

    const translator = new VietnamTranslator(async (lines) =>
      // Simulate machine translator leaving XQ..Z tokens intact while translating surrounding English
      lines.map((l) =>
        l
          .replace('What is new in', 'Có gì mới trong')
          .replace('Foundry', 'Xưởng đúc')
          .replace('Teams', 'Các đội'),
      ),
    );
    const [out] = await translator.translateBatch([
      'What is new in Microsoft Foundry and Teams on Azure Entra',
    ]);
    expect(out).toContain('Foundry');
    expect(out).toContain('Teams');
    expect(out).toContain('Azure');
    expect(out).toContain('Entra');
    expect(out).not.toContain('Xưởng đúc');
  });

  it('registers expanded Microsoft feeds across all 5 product pillars, propagates msPillar, and masks Fabric/Sentinel/Defender/Playwright', async () => {
    const msFeeds = TECH_CYBER_FEEDS.filter((f) => f.subCategory === 'microsoft');
    expect(msFeeds.length).toBeGreaterThanOrEqual(38);

    // Every Microsoft feed must declare both msTopic and msPillar
    for (const feed of msFeeds) {
      expect(feed.msTopic).toBeDefined();
      expect(feed.msPillar).toBeDefined();
    }

    const msNames = msFeeds.map((f) => f.name);
    for (const expected of [
      'TechCommunity · Defender XDR',
      'TechCommunity · Microsoft Sentinel',
      'TechCommunity · Intune',
      'TechCommunity · Exchange',
      'MS Learn · Security & Entra',
      'Microsoft Fabric Blog',
      'Power BI Blog',
      'Copilot Studio Blog',
      'Power Apps Blog',
      'Power Automate Blog',
      'TechCommunity · Microsoft Teams',
      'TechCommunity · Azure Architecture',
      'Engineering @ Microsoft',
      'DevBlogs · .NET',
      'DevBlogs · TypeScript',
      'DevBlogs · Azure SQL',
      'Release · MS Playwright',
      'Release · MS GraphRAG',
      'Microsoft tại Việt Nam',
    ]) {
      expect(msNames).toContain(expected);
    }

    const sentinelFeed = msFeeds.find((f) => f.name === 'TechCommunity · Microsoft Sentinel')!;
    const parsed = parseTechFeedXml(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
        <item>
          <title>Ignite 2026: What's new in Microsoft Sentinel</title>
          <link>https://techcommunity.microsoft.com/t5/microsoft-sentinel-blog/ignite-2026/ba-p/4570000</link>
          <pubDate>Tue, 17 Nov 2026 20:14:42 GMT</pubDate>
        </item>
      </channel></rss>`,
      sentinelFeed,
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      subCategory: 'microsoft',
      msTopic: 'product_news',
      msPillar: 'security_it',
    });

    // Drop MS Learn hub titles ending in "documentation - <Product>"
    const secLearnFeed = msFeeds.find((f) => f.name === 'MS Learn · Security & Entra')!;
    const learnParsed = parseTechFeedXml(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
        <item>
          <title>Microsoft Fabric documentation - Microsoft Fabric</title>
          <link>https://learn.microsoft.com/en-us/fabric/fundamentals/whats-new</link>
          <pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate>
        </item>
        <item>
          <title>What's new in Microsoft Sentinel SIEM &amp; XDR</title>
          <link>https://learn.microsoft.com/en-us/azure/sentinel/whats-new</link>
          <pubDate>Wed, 02 Dec 2026 10:00:00 GMT</pubDate>
        </item>
      </channel></rss>`,
      secLearnFeed,
    );
    expect(learnParsed).toHaveLength(1);
    expect(learnParsed[0].title).toBe("What's new in Microsoft Sentinel SIEM & XDR");

    const translator = new VietnamTranslator(async (lines) =>
      lines.map((l) =>
        l
          .replace('Upgrade', 'Nâng cấp')
          .replace('Ignite', 'Đốt cháy')
          .replace('Fabric', 'Vải')
          .replace('Sentinel', 'Lính gác')
            .replace('Defender', 'Hậu vệ')
          .replace('Playwright', 'Nhà viết kịch')
          .replace('Power Apps', 'Ứng dụng điện')
          .replace('Power Automate', 'Tự động hóa điện')
          .replace('Copilot Studio', 'Phòng thu cơ phó'),
      ),
    );
    const [viLine, viPowerLine] = await translator.translateBatch([
      'Ignite 2026: Upgrade Fabric and Sentinel with Defender and Playwright',
      'Upgrade Power Apps, Power Automate and Copilot Studio workflows',
    ]);
    expect(viLine).toContain('Ignite');
    expect(viPowerLine).toContain('Power Apps');
    expect(viPowerLine).toContain('Power Automate');
    expect(viPowerLine).toContain('Copilot Studio');
    expect(viPowerLine).not.toContain('Ứng dụng điện');
    expect(viLine).toContain('Fabric');
    expect(viLine).toContain('Sentinel');
    expect(viLine).toContain('Defender');
    expect(viLine).toContain('Playwright');
    expect(viLine).not.toContain('Đốt cháy');
    expect(viLine).not.toContain('Vải');
    expect(viLine).not.toContain('Lính gác');
    expect(viLine).not.toContain('Nhà viết kịch');
  });

  it('registers all 75 official & MVP/analyst/video Microsoft feeds with msOrigin, strips emojis/hashtags, and filters Xbox gaming & off-topic CRM promos', () => {
    const msFeeds = TECH_CYBER_FEEDS.filter((f) => f.subCategory === 'microsoft');
    expect(msFeeds.length).toBeGreaterThanOrEqual(75);

    // Every single Microsoft feed URL must be unique
    const msUrls = msFeeds.map((f) => f.url);
    expect(new Set(msUrls).size).toBe(msUrls.length);

    for (const feed of msFeeds) {
      expect(feed.msOrigin).toMatch(/^(official|community)$/);
    }

    const msNames = msFeeds.map((f) => f.name);
    for (const expected of [
      'Office 365 for IT Pros',
      'Entra.News (Merill Fernando)',
      'Practical 365',
      'Petri IT Knowledgebase (M365 & Entra)',
      'TechCommunity · M365 Copilot',
      'AKS Engineering Blog',
      'TechCommunity · Windows IT Pro',
      'Microsoft Power Platform Blog',
      'Microsoft Dynamics 365 Blog',
      'DevBlogs · Azure Cosmos DB',
      'GitHub Blog (Copilot & AI Dev)',
      'DevBlogs · PowerShell',
      'Call4Cloud (Intune & Defender)',
      'Build5Nines (Azure MVP)',
      'Directions on Microsoft',
      'Crossjoin (Chris Webb · Fabric)',
      'SQLBI (DAX & Fabric)',
      'Matthew Devaney (Power Platform & Copilot)',
      'Jukka Niiranen (Perspectives Plus)',
      'Carl de Souza (Copilot & Dynamics 365)',
      'Reza Dorrani (Power Platform & Copilot)',
      'Lisa Crosbie (Copilot Studio & BizApps)',
      'Shane Young (PowerApps911)',
      'Megan V. Walker (Dynamics 365 & Power Platform)',
      'M365 & Power Platform Community (PnP)',
      'Andrew Connell (M365 Copilot Dev)',
      'Jeffrey Appel (Defender & Sentinel MVP)',
      'Sentinel.blog (Sentinel-as-Code)',
      'KQL Query (Defender & Hunting)',
      'Rod Trent (MS Security & AI)',
      'Thomas Maurer (Azure Cloud & Arc)',
      'John Savill Technical Training',
      'Microsoft Mechanics',
      'Guy in a Cube (Fabric & Power BI)',
      'Neowin · Microsoft',
      'The Verge · Microsoft',
    ]) {
      expect(msNames).toContain(expected);
    }

    // 1. Strip pictographic emojis from Entra.News titles & propagate msOrigin='community'
    const entraFeed = msFeeds.find((f) => f.name === 'Entra.News (Merill Fernando)')!;
    const entraItems = parseTechFeedXml(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
        <item>
          <title>Entra 🆔 News #177 → This week in Microsoft Entra</title>
          <link>https://entra.news/p/entra-news-177</link>
          <pubDate>Sun, 29 Nov 2026 14:17:44 GMT</pubDate>
        </item>
      </channel></rss>`,
      entraFeed,
    );
    expect(entraItems).toHaveLength(1);
    expect(entraItems[0].msOrigin).toBe('community');
    expect(/\p{Extended_Pictographic}/u.test(entraItems[0].title)).toBe(false);
    expect(entraItems[0].title).toBe('Entra News #177 → This week in Microsoft Entra');

    // 2. Parse YouTube Atom <entry> & strip trailing hashtags
    const guyFeed = msFeeds.find((f) => f.name === 'Guy in a Cube (Fabric & Power BI)')!;
    const ytItems = parseTechFeedXml(
      `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Direct Lake calculated columns are powerful, but not free. #PowerBI #MicrosoftFabric</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=JnXxW4nGzz8" />
          <published>2026-12-02T16:30:34+00:00</published>
        </entry>
      </feed>`,
      guyFeed,
    );
    expect(ytItems).toHaveLength(1);
    expect(ytItems[0].title).toBe('Direct Lake calculated columns are powerful, but not free.');
    expect(ytItems[0].url).toBe('https://www.youtube.com/watch?v=JnXxW4nGzz8');

    // 2b. Matthew Devaney feed deduplicates companion "Video: <Title>" posts and routes Copilot Studio to ai_copilot vs Power Apps to data_bizapps
    const mdFeed = msFeeds.find((f) => f.name === 'Matthew Devaney (Power Platform & Copilot)')!;
    const mdItems = parseTechFeedXml(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
        <item>
          <title>Copilot Studio: Connect An MCP Server To Your Bot</title>
          <link>https://www.matthewdevaney.com/m365-agents-toolkit-connect-mcp-server/</link>
          <pubDate>Sun, 22 Nov 2026 21:19:47 +0000</pubDate>
        </item>
        <item>
          <title>Video: Copilot Studio: Connect An MCP Server To Your Bot</title>
          <link>https://www.matthewdevaney.com/video-m365-agents-toolkit-connect-mcp-server/</link>
          <pubDate>Sun, 15 Nov 2026 18:46:21 +0000</pubDate>
        </item>
        <item>
          <title>Power Apps Modern Table Control Deep Dive With Dataverse</title>
          <link>https://www.matthewdevaney.com/power-apps-modern-table-control/</link>
          <pubDate>Sun, 08 Nov 2026 17:00:00 +0000</pubDate>
        </item>
      </channel></rss>`,
      mdFeed,
    );
    expect(mdItems).toHaveLength(2);
    expect(mdItems[0].msOrigin).toBe('community');
    expect(mdItems[0].msPillar).toBe('ai_copilot');
    expect(mdItems[1].msPillar).toBe('data_bizapps');

    // 2c. Filter PnP boilerplate "Weekly Agenda - ..." and pure non-MS HubSpot CRM posts while keeping D365/PnP technical posts
    const pnpFeed = msFeeds.find((f) => f.name === 'M365 & Power Platform Community (PnP)')!;
    const pnpItems = parseTechFeedXml(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
        <item>
          <title>Weekly Agenda - 7th of December week</title>
          <link>https://pnp.github.io/blog/post/weekly-agenda-07-dec/</link>
          <pubDate>Fri, 04 Dec 2026 02:00:00 +0000</pubDate>
        </item>
        <item>
          <title>Build Custom MCP Connectors for Microsoft 365 Copilot with SPFx</title>
          <link>https://pnp.github.io/blog/post/spfx-mcp-copilot/</link>
          <pubDate>Wed, 02 Dec 2026 10:00:00 +0000</pubDate>
        </item>
      </channel></rss>`,
      pnpFeed,
    );
    expect(pnpItems).toHaveLength(1);
    expect(pnpItems[0].title).toContain('Build Custom MCP Connectors');

    const meganFeed = msFeeds.find((f) => f.name === 'Megan V. Walker (Dynamics 365 & Power Platform)')!;
    const meganItems = parseTechFeedXml(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
        <item>
          <title>Sharing HubSpot Records Across Teams Without Changing Ownership</title>
          <link>https://meganvwalker.com/hubspot-only/</link>
          <pubDate>Wed, 02 Dec 2026 00:00:00 +0000</pubDate>
        </item>
        <item>
          <title>Syncing HubSpot Leads into Dataverse with Power Automate</title>
          <link>https://meganvwalker.com/hubspot-dataverse/</link>
          <pubDate>Mon, 30 Nov 2026 00:00:00 +0000</pubDate>
        </item>
      </channel></rss>`,
      meganFeed,
    );
    expect(meganItems).toHaveLength(1);
    expect(meganItems[0].title).toContain('Dataverse');

    // 3. Filter Xbox/Halo gaming noise from The Verge · Microsoft while keeping enterprise AI/Cloud news
    const vergeMsFeed = msFeeds.find((f) => f.name === 'The Verge · Microsoft')!;
    const vergeItems = parseTechFeedXml(
      `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Xbox’s next Halo game is being built by Fortnite veterans</title>
          <link rel="alternate" href="https://www.theverge.com/games/1049/xbox-halo" />
          <published>2026-12-03T11:51:59-05:00</published>
        </entry>
        <entry>
          <title>Microsoft revamps Copilot enterprise licensing and AI agents</title>
          <link rel="alternate" href="https://www.theverge.com/tech/1050/microsoft-copilot-enterprise" />
          <published>2026-12-03T10:00:00-05:00</published>
        </entry>
      </feed>`,
      vergeMsFeed,
    );
    expect(vergeItems).toHaveLength(1);
    expect(vergeItems[0].title).toContain('Microsoft revamps Copilot enterprise licensing');

    // 4. Reject SQLBI course pre-order discount promos via isTechArticle / AD_TITLE_RE
    expect(
      isTechArticle({
        source: 'SQLBI (DAX & Fabric)',
        title: 'SQLBI in-person courses 2027: pre-order now and save 20%',
        subCategory: 'microsoft',
      }),
    ).toBe(false);
  });
});

describe('Azure Updates via Release Communications MCP', () => {
  const reply = (items: unknown[]) =>
    `event: message\ndata: ${JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify({ items }) }] } })}\n`;
  const feed = TECH_CYBER_FEEDS.find((f) => f.name.startsWith('Azure Updates'))!;

  it('yields newest-first feed items that link to the Azure Updates page', () => {
    const rss = azureUpdatesToRss(
      reply([
        { id: '1', title: 'Public Preview: Older A & B feature', created: '2026-11-01T10:00:00.1234567Z' },
        { id: '2', title: 'Generally Available: Newer feature', created: '2026-12-01T10:00:00Z' },
      ]),
    );
    const items = parseTechFeedXml(rss, feed, Date.parse('2026-12-05T00:00:00Z'));
    expect(items.map((i) => i.url)).toEqual([
      'https://azure.microsoft.com/en-us/updates?id=2',
      'https://azure.microsoft.com/en-us/updates?id=1',
    ]);
    expect(items[1].title).toContain('A & B');
  });

  it('throws on an empty or blocked reply so the fallback feed is used', () => {
    expect(() => azureUpdatesToRss(reply([]))).toThrow();
    expect(() => azureUpdatesToRss('<!doctype html><title>Microsoft</title>')).toThrow();
  });
});

describe('politeFetch', () => {
  const T0 = 1_800_000_000_000;
  const MIN = 60_000;
  const blocked = (retryAfter: string | null = null) => Object.assign(new Error('HTTP 403'), { status: 403, retryAfter });

  it('reuses a result for 3 hours, then refetches', async () => {
    let calls = 0;
    const load = async () => ++calls;
    expect(await politeFetch('a', load, T0)).toBe(1);
    expect(await politeFetch('a', load, T0 + 179 * MIN)).toBe(1);
    expect(await politeFetch('a', load, T0 + 181 * MIN)).toBe(2);
  });

  it('pauses a blocked source for 6 hours and serves the old result meanwhile', async () => {
    let calls = 0;
    const load = async () => {
      if (++calls > 1) throw blocked();
      return 'old';
    };
    await politeFetch('b', load, T0);
    expect(await politeFetch('b', load, T0 + 181 * MIN)).toBe('old'); // the 403
    expect(await politeFetch('b', load, T0 + 500 * MIN)).toBe('old');
    expect(calls).toBe(2);
    await politeFetch('b', load, T0 + 181 * MIN + 361 * MIN);
    expect(calls).toBe(3);
  });

  it('keeps results and blocks across a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-polite-'));
    loadPoliteFetch(dir);
    await politeFetch('d', async () => 'saved', T0);
    await expect(politeFetch('e', async () => Promise.reject(blocked()), T0)).rejects.toThrow('403');
    await vi.waitFor(() => expect(existsSync(join(dir, 'polite-fetch.json'))).toBe(true), { timeout: 3_000 });
    loadPoliteFetch(dir); // what a fresh process does
    expect(await politeFetch('d', async () => 'refetched', T0 + MIN)).toBe('saved');
    await expect(politeFetch('e', async () => 'called', T0 + MIN)).rejects.toThrow('Paused');
  });

  it('obeys Retry-After and does not call again with nothing cached', async () => {
    let calls = 0;
    const load = async () => {
      calls += 1;
      throw blocked('120');
    };
    await expect(politeFetch('c', load, T0)).rejects.toThrow('403');
    await expect(politeFetch('c', load, T0 + MIN)).rejects.toThrow('Paused');
    expect(calls).toBe(1);
    await expect(politeFetch('c', load, T0 + 3 * MIN)).rejects.toThrow('403');
  });
});

function encodeUtf16LeWithBom(str: string): Uint8Array {
  const out = new Uint8Array(2 + str.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

describe('11-Provider Cloud / AI / Registry Infra Status Matrix', () => {
  it('registers all 8 Statuspage v2 targets plus Azure RSS, Google Cloud incidents.json, and AWS UTF-16LE data.json (11 total)', () => {
    const targetNames = INFRA_STATUS_TARGETS.map((t) => t.name);
    expect(targetNames).toEqual([
      'OpenAI',
      'Anthropic',
      'GitHub',
      'Cloudflare',
      'GroqCloud',
      'Vercel',
      'npm',
      'PyPI',
    ]);
  });

  it('normalizes Google Cloud incidents.json and AWS UTF-16LE BOM / UTF-8 data.json accurately', () => {
    expect(
      normalizeGoogleCloudStatus([
        {
          id: 'inc-old',
          begin: '2026-12-10T00:00:00Z',
          end: '2026-12-10T02:00:00Z',
          external_desc: 'Resolved issue',
          severity: 'high',
          service_name: 'Vertex AI',
        },
      ]),
    ).toEqual({
      name: 'Google Cloud',
      level: 'operational',
      description: 'Operational',
      url: 'https://status.cloud.google.com/',
    });

    const gcpDegraded = normalizeGoogleCloudStatus([
      {
        id: 'inc-med',
        begin: '2026-12-17T08:00:00Z',
        external_desc: 'Elevated latency in asia-southeast1',
        severity: 'medium',
        service_name: 'Google Compute Engine',
      },
    ]);
    expect(gcpDegraded.level).toBe('degraded');
    expect(gcpDegraded.url).toBe('https://status.cloud.google.com/');

    const gcpMajor = normalizeGoogleCloudStatus([
      {
        id: 'inc-high',
        begin: '2026-12-17T08:30:00Z',
        end: null,
        external_desc: 'API outage across multiple regions',
        severity: 'high',
        service_name: 'Cloud IAM',
      },
    ]);
    expect(gcpMajor.level).toBe('outage');

    // AWS UTF-16LE with BOM (0xFF 0xFE) nominal
    const awsNominalBytes = encodeUtf16LeWithBom(JSON.stringify({ current: [], archive: [{ service_name: 'EC2' }] }));
    expect(normalizeAwsStatusData(awsNominalBytes)).toEqual({
      name: 'AWS',
      level: 'operational',
      description: 'Operational',
      url: 'https://health.aws.amazon.com/health/status',
    });

    // AWS UTF-16LE with BOM degraded when current is non-empty
    const awsDegradedBytes = encodeUtf16LeWithBom(
      JSON.stringify({
        current: [{ service_name: 'Amazon Bedrock (ap-southeast-1)', summary: 'Increased error rates' }],
        archive: [],
      }),
    );
    const awsDegraded = normalizeAwsStatusData(awsDegradedBytes);
    expect(awsDegraded.level).toBe('degraded');
    expect(awsDegraded.url).toBe('https://health.aws.amazon.com/health/status');
  });

  it('collects all 11 providers end-to-end in fetchTechCyberIntelligence including UTF-16LE AWS data.json', async () => {
    const awsBytes = encodeUtf16LeWithBom(JSON.stringify({ current: [], archive: [] }));
    const origFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u === NCA_VN_NEWS_JSON_URL) {
          return new Response(
            JSON.stringify([
              {
                id: 1,
                slug: 'canh-bao-an-ninh-mang-2026',
                title: 'Cảnh báo chiến dịch tấn công mạng tại Việt Nam',
                published_time: Date.now() - 60_000,
              },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u === AZURE_STATUS_RSS_URL) {
          return new Response('<rss><channel></channel></rss>', { status: 200 });
        }
        if (u === GCP_STATUS_INCIDENTS_URL) {
          return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        if (u === AWS_STATUS_DATA_URL) {
          return new Response(awsBytes as unknown as BodyInit, {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (INFRA_STATUS_TARGETS.some((t) => t.apiUrl === u)) {
          return new Response(
            JSON.stringify({ status: { indicator: 'none', description: 'All Systems Operational' } }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('unavailable', { status: 503 });
      }),
    );

    try {
      const snap = await fetchTechCyberIntelligence();
      expect(snap.infraStatus.map((s) => s.name)).toEqual([
        'Azure',
        'OpenAI',
        'Anthropic',
        'GitHub',
        'Cloudflare',
        'GroqCloud',
        'Vercel',
        'npm',
        'PyPI',
        'Google Cloud',
        'AWS',
      ]);
    } finally {
      globalThis.fetch = origFetch;
      vi.unstubAllGlobals();
    }
  });
});
