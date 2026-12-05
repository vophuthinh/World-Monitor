import { describe, expect, it } from 'vitest';
import { CURATED_RSS_FEEDS } from '../server/collectors/polymarket-news';
import {
  parseEmergingThreatsCompromisedIps,
  parseIpsumMultiBlacklistIps,
} from '../server/collectors/cyber-threats';
import {
  TECH_CYBER_FEEDS,
  mergeBalancedTechItems,
  normalizeCisaKevCatalog,
  normalizeGitHubSecurityAdvisories,
  normalizeHuggingFaceDailyPapers,
  normalizeStatuspageSummary,
  parseGitHubTrendingHtml,
  parseTechFeedXml,
} from '../server/collectors/tech-cyber-intel';
import { normalizeShodanInternetDb } from '../server/lib/ioc-scanner';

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
});
