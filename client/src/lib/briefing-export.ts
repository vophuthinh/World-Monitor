import type { BootstrapResponse } from '@shared/types';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildExecutiveBriefingMarkdown(
  data: BootstrapResponse | null,
  now = Date.now(),
): string {
  const vnNow = new Date(now).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const lines: string[] = [
    '# BÁO CÁO TỔNG HỢP TRẠM TIN (VIỆT NAM · BIỂN ĐÔNG · VĨ MÔ · CYBER)',
    `- Thời điểm trích xuất: **${vnNow}** (GMT+7)`,
    '',
  ];

  // 1. AI Sitrep
  if (data?.aiSitrep && (!data.aiSitrep.format || data.aiSitrep.format === 'daily-v2')) {
    lines.push('## 1. Bản tin Điều hành AI Sitrep');
    lines.push(`**${data.aiSitrep.headline}**`);
    for (const b of data.aiSitrep.bullets) {
      lines.push(`- **[${b.tag}]** ${b.text}`);
    }
    lines.push('');
  }

  // 2. Markets & Vietnam Macro Snapshot
  lines.push('## 2. Thị trường Tài chính, Vàng, Xăng dầu & Dòng vốn HOSE');
  const quotes = data?.markets.quotes ?? [];
  const quoteSlotSyms: ReadonlyArray<readonly string[]> = [
    ['VN-Index'],
    ['USD/VND'],
    ['S&P 500'],
    ['Gold'],
    ['WTI Crude', 'WTI'],
  ];
  for (const candidates of quoteSlotSyms) {
    const q = candidates.map((sym) => quotes.find((x) => x.symbol === sym)).find(Boolean);
    if (q) {
      const chg = q.changePercent24h != null ? ` (${q.changePercent24h >= 0 ? '+' : ''}${q.changePercent24h.toFixed(2)}%)` : '';
      lines.push(`- **${q.symbol}**: ${q.price.toLocaleString('en-US')}${q.unit ? ` ${q.unit}` : ''}${chg}`);
    }
  }
  const btc = data?.markets.crypto.find((c) => c.symbol === 'BTC');
  if (btc) {
    const chg = btc.changePercent24h != null ? ` (${btc.changePercent24h >= 0 ? '+' : ''}${btc.changePercent24h.toFixed(2)}%)` : '';
    lines.push(`- **Bitcoin (BTC)**: $${btc.priceUsd.toLocaleString('en-US')}${chg}`);
  }
  const sjc = data?.markets.vnGold?.[0];
  if (sjc) {
    lines.push(`- **Vàng ${sjc.name}**: Mua ${sjc.buyPerLuongMillionVnd} – Bán ${sjc.sellPerLuongMillionVnd} triệu ₫/lượng`);
  }
  const ron95 = data?.markets.vnFuel?.[0];
  if (ron95) {
    lines.push(`- **${ron95.name}**: Vùng 1 ${ron95.zone1Vnd.toLocaleString('vi-VN')} ${ron95.unit}`);
  }
  const hose = data?.markets.hoseMicrostructure;
  if (hose) {
    lines.push(
      `- **Vi cấu trúc HOSE**: Thanh khoản khớp lệnh ${hose.matchedValueBillionVnd.toLocaleString('vi-VN')} tỷ ₫ · Khối ngoại ròng ${hose.foreignNetBillionVnd >= 0 ? '+' : ''}${hose.foreignNetBillionVnd.toLocaleString('vi-VN')} tỷ ₫ (${hose.advances} tăng / ${hose.declines} giảm)`,
    );
  }
  lines.push('');

  // 3. Top Multi-Source News
  const topNews = (data?.news ?? []).slice(0, 6);
  if (topNews.length > 0) {
    lines.push('## 3. Tin nóng Đa nguồn Tiêu điểm');
    for (const n of topNews) {
      const multi = (n.corroborationCount ?? 1) >= 2 ? ` [${n.corroborationCount} nguồn]` : '';
      lines.push(`- **${n.source}**${multi}: ${n.titleVi || n.title} (${n.url})`);
    }
    lines.push('');
  }

  // 4. Critical Cyber & Policy
  const cyberItems = (data?.techCyber?.items ?? []).filter((x) => x.subCategory === 'cyber').slice(0, 5);
  if (cyberItems.length > 0) {
    lines.push('## 4. Cảnh báo An ninh mạng & Lỗ hổng CVE');
    for (const c of cyberItems) {
      const epss = c.epssPercent !== undefined ? ` · EPSS ${c.epssPercent}%` : '';
      lines.push(`- **${c.source}${epss}**: ${c.titleVi || c.title} (${c.url})`);
    }
    lines.push('');
  }

  const policies = (data?.policyLegal?.items ?? []).slice(0, 5);
  if (policies.length > 0) {
    lines.push('## 5. Văn bản Chính sách & Pháp luật Việt Nam Mới');
    for (const p of policies) {
      lines.push(`- **[${p.docCode ?? p.typeBadge}]** ${p.title} (${p.source}) (${p.url})`);
    }
    lines.push('');
  }

  // 6. HPT Corporate Radar
  if (data?.hptIntel) {
    lines.push('## 6. Điểm tin Cổ phiếu HPT (UPCoM)');
    if (data.hptIntel.stock) {
      lines.push(`- **Giá HPT**: ${data.hptIntel.stock.priceThousandVnd.toFixed(1)} nghìn ₫/cp`);
    }
    for (const h of data.hptIntel.items.slice(0, 4)) {
      lines.push(`- **[${h.badge}]** ${h.title} (${h.source}) (${h.url})`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadBriefingMarkdown(markdown: string, now = Date.now()): void {
  if (typeof document === 'undefined') return;
  const dateStr = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `tramtin-briefing-${dateStr}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

export function printExecutiveBriefing(markdown: string, preOpenedWin?: Window | null): void {
  if (typeof window === 'undefined') return;
  const htmlParts: string[] = [];
  let listItems: string[] = [];
  const flushList = () => {
    if (listItems.length > 0) {
      htmlParts.push(`<ul>\n${listItems.join('\n')}\n</ul>`);
      listItems = [];
    }
  };

  for (const line of markdown.split('\n')) {
    if (line.startsWith('- ')) {
      const formatted = escapeHtml(line.slice(2)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        // Trailing "(url)" becomes a link; already escaped above, http(s) only.
        .replace(/\((https?:\/\/\S+)\)$/, '(<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>)');
      listItems.push(`<li>${formatted}</li>`);
      continue;
    }
    flushList();
    if (line.startsWith('# ')) {
      htmlParts.push(`<h1>${escapeHtml(line.slice(2))}</h1>`);
    } else if (line.startsWith('## ')) {
      htmlParts.push(`<h2>${escapeHtml(line.slice(3))}</h2>`);
    } else if (line.trim()) {
      htmlParts.push(`<p>${escapeHtml(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>`);
    }
  }
  flushList();
  const htmlBody = htmlParts.join('\n');

  const win =
    preOpenedWin === undefined
      ? window.open('', '_blank', 'width=900,height=760')
      : preOpenedWin;
  if (!win) return;
  win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo Trạm tin</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; max-width: 820px; margin: 28px auto; padding: 0 20px; line-height: 1.55; font-size: 13px; }
      h1 { font-size: 18px; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 8px; }
      h2 { font-size: 14px; color: #0369a1; margin-top: 18px; margin-bottom: 6px; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; }
      ul { margin: 6px 0 10px; padding-left: 20px; }
      li { margin-bottom: 4px; overflow-wrap: anywhere; }
      @media print { body { margin: 12mm; } }
    </style></head><body>${htmlBody}</body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}
