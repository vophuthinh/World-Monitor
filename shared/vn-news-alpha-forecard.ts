import type {
  ForecastVerificationSummary,
  HoseSectorFlowItem,
  HptCompanyItem,
  MarketSnapshot,
  NewsFlowRegime,
  NewsItem,
  SectorSignalPulse,
  SymbolChartEventKind,
  SymbolChartEventPin,
  VnDerivativeContract,
  VnMarketAlphaOutlook,
  VnMarketAlphaStance,
  VnMarketAlphaVerification,
  VnNewsAlphaEvidence,
  VnNewsAlphaForecard,
  VnScreenerStock,
  VnSectorAlphaCard,
  VnSectorId,
  VnStockAlphaSignal,
  WorkstationSignalSnapshot,
} from './types';
import {
  VN_SECTOR_IDS,
  VN_TICKER_SECTOR_MAP,
  extractVnSectors,
  extractVnTickers,
  scoreHeadlineSentiment,
} from './vn-ticker-tags';

export type {
  NewsFlowRegime,
  SymbolChartEventKind,
  SymbolChartEventPin,
  VnMarketAlphaOutlook,
  VnMarketAlphaStance,
  VnMarketAlphaVerification,
  VnNewsAlphaEvidence,
  VnNewsAlphaForecard,
  VnSectorAlphaCard,
  VnStockAlphaSignal,
};

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const ICT_OFFSET_MS = 7 * HOUR_MS;
const MAX_STOCK_SIGNALS = 8;
const MAX_EVIDENCE_ITEMS = 2;
const MAX_CHART_EVENT_PINS = 10;
const MAX_CHART_SNAP_DAYS = 3;

export const VN_SECTOR_LABELS_VI: Record<VnSectorId, string> = {
  banking: 'Ngân hàng',
  securities: 'Chứng khoán',
  real_estate: 'Bất động sản',
  industrial_parks: 'KCN & Cao su',
  steel_materials: 'Thép & VLXD',
  oil_gas: 'Dầu khí & Hóa chất',
  power_utilities: 'Điện & Tiện ích',
  ports_logistics: 'Vận tải & Logistics',
  tech_telecom: 'Công nghệ & Viễn thông',
  retail_consumer: 'Bán lẻ & Tiêu dùng',
  export_agri: 'Xuất khẩu & Nông thủy sản',
};

export const NEWS_FLOW_REGIME_LABELS_VI: Record<NewsFlowRegime, string> = {
  confirmed_catalyst: 'TIN TÍCH CỰC · DÒNG TIỀN ỦNG HỘ',
  contrarian_absorption: 'TIN TIÊU CỰC · GIÁ VÀ DÒNG TIỀN VẪN VỮNG',
  news_exhaustion: 'COI CHỪNG TĂNG GIẢ',
  stealth_squeeze: 'TIỀN VÀO MẠNH · CHƯA CÓ NHIỀU TIN',
};

export const MARKET_ALPHA_STANCE_LABELS_VI: Record<VnMarketAlphaStance, string> = {
  bullish_confirmed: 'DÒNG TIỀN NGẮN HẠN TÍCH CỰC',
  absorption_accumulate: 'TIN XẤU · VẪN CÓ NGƯỜI MUA',
  exhaustion_trap: 'COI CHỪNG TĂNG GIẢ',
  defensive_distribution: 'TIÊU CỰC · ÁP LỰC BÁN',
  neutral: 'TRUNG TÍNH',
};

/** Official HOSE VN30 index constituents fallback when `markets.vn30` is omitted in partial snapshots. */
const DEFAULT_VN30_SYMBOLS = new Set<string>([
  'ACB', 'BCM', 'BID', 'BVH', 'CTG', 'FPT', 'GAS', 'GVR', 'HDB', 'HPG',
  'MBB', 'MSN', 'MWG', 'PLX', 'POW', 'SAB', 'SHB', 'SSB', 'SSI', 'STB',
  'TCB', 'TPB', 'VCB', 'VHM', 'VIB', 'VIC', 'VJC', 'VNM', 'VPB', 'VRE',
]);

const VN30_HEAVY_SECTORS = new Set<VnSectorId>([
  'banking',
  'securities',
  'real_estate',
  'steel_materials',
  'retail_consumer',
  'tech_telecom',
  'oil_gas',
  'power_utilities',
]);

export interface BuildVnNewsAlphaForecardInput {
  now?: number;
  news?: readonly NewsItem[];
  signalIntel?: WorkstationSignalSnapshot | null;
  hptItems?: readonly HptCompanyItem[];
  markets?: MarketSnapshot | null;
  verification?: ForecastVerificationSummary | null;
  translateVi?: boolean;
}

interface NormalizedSignalArticle {
  id: string;
  title: string;
  url: string;
  source: string;
  publishedAt: number;
  corroborationCount: number;
  sentimentScore: number;
  tickers: string[];
  sectors: VnSectorId[];
  isPeaking: boolean;
  isEmergingOrAccelerating: boolean;
  isVnMarketRelevant: boolean;
  kind: 'news' | 'filing' | 'tender';
  isPositiveFilingOrTender: boolean;
}

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(2));
  return Object.is(r, -0) ? 0 : r;
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(1));
  return Object.is(r, -0) ? 0 : r;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveReferenceNow(input: BuildVnNewsAlphaForecardInput): number {
  let latest = 0;
  if (typeof input.markets?.updatedAt === 'number' && Number.isFinite(input.markets.updatedAt)) {
    latest = Math.max(latest, input.markets.updatedAt);
  }
  if (typeof input.signalIntel?.updatedAt === 'number' && Number.isFinite(input.signalIntel.updatedAt)) {
    latest = Math.max(latest, input.signalIntel.updatedAt);
  }
  for (const it of input.news ?? []) {
    if (typeof it.publishedAt === 'number' && Number.isFinite(it.publishedAt)) {
      latest = Math.max(latest, it.publishedAt);
    }
  }
  for (const it of input.hptItems ?? []) {
    if (typeof it.publishedAt === 'number' && Number.isFinite(it.publishedAt)) {
      latest = Math.max(latest, it.publishedAt);
    }
  }
  if (typeof input.now === 'number' && Number.isFinite(input.now) && input.now > 0) {
    return latest > input.now + HOUR_MS ? latest : input.now;
  }
  return latest > 0 ? latest : Date.now();
}

function hptSentimentToNumeric(item: HptCompanyItem): number {
  if (item.sentiment === 'positive') return 0.65;
  if (item.sentiment === 'negative') return -0.65;
  const lex = scoreHeadlineSentiment(item.title);
  return Math.abs(lex) >= 0.15 ? lex : 0;
}

function normalizeArticles(
  news: readonly NewsItem[] | undefined,
  hptItems: readonly HptCompanyItem[] | undefined,
  translateVi: boolean,
): NormalizedSignalArticle[] {
  const out: NormalizedSignalArticle[] = [];
  const seenUrls = new Set<string>();

  for (const item of hptItems ?? []) {
    if (!item || !(item.publishedAt > 0)) continue;
    const isFiling = item.category === 'exchange_filing';
    const isTender = item.category === 'bidding_project';
    const isPartnerPress = item.category === 'it_press_partner';
    if (!isFiling && !isTender && !isPartnerPress) continue;

    const sentimentScore = hptSentimentToNumeric(item);
    const kind: 'news' | 'filing' | 'tender' = isFiling ? 'filing' : isTender ? 'tender' : 'news';
    const isPositiveFilingOrTender =
      (isFiling || isTender) && (item.sentiment === 'positive' || (item.sentiment !== 'negative' && sentimentScore >= 0.15));

    if (item.url) seenUrls.add(item.url);
    out.push({
      id: `hpt:${item.id}`,
      title: item.title.trim(),
      url: item.url,
      source: item.source,
      publishedAt: item.publishedAt,
      corroborationCount: 1,
      sentimentScore,
      tickers: ['HPT'],
      sectors: ['tech_telecom'],
      isPeaking: false,
      isEmergingOrAccelerating: isPositiveFilingOrTender,
      isVnMarketRelevant: true,
      kind,
      isPositiveFilingOrTender,
    });
  }

  for (const item of news ?? []) {
    if (!item || !(item.publishedAt > 0)) continue;
    if (item.url && seenUrls.has(item.url)) continue;
    const combinedText = `${item.title ?? ''} ${item.titleVi ?? ''}`.trim();
    if (!combinedText) continue;
    // Daily gold price lists name SJC / PNJ / DOJI as shops; they say nothing about the PNJ share.
    if (/giá vàng/iu.test(combinedText) && !/cổ phiếu|lợi nhuận|doanh thu|cổ tức/iu.test(combinedText)) continue;

    const tickers =
      item.tickers && item.tickers.length > 0
        ? [...new Set(item.tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))]
        : extractVnTickers(combinedText);
    const sectors =
      item.sectors && item.sectors.length > 0
        ? [...new Set(item.sectors)]
        : extractVnSectors(combinedText, tickers);
    const sentimentScore =
      typeof item.sentimentScore === 'number' && Number.isFinite(item.sentimentScore)
        ? clamp(item.sentimentScore, -1, 1)
        : scoreHeadlineSentiment(combinedText);
    const corroborationCount = Math.max(1, Math.round(item.corroborationCount ?? 1));
    const displayTitle =
      translateVi && item.titleVi && item.titleVi.trim().length > 0
        ? item.titleVi.trim()
        : item.title.trim();

    if (item.url) seenUrls.add(item.url);
    out.push({
      id: item.id,
      title: displayTitle,
      url: item.url,
      source: item.source,
      publishedAt: item.publishedAt,
      corroborationCount,
      sentimentScore,
      tickers,
      sectors,
      isPeaking: item.lifecycle === 'peaking',
      isEmergingOrAccelerating: item.lifecycle === 'emerging' || item.lifecycle === 'accelerating',
      isVnMarketRelevant:
        item.category === 'vietnam' ||
        item.category === 'finance' ||
        tickers.length > 0 ||
        sectors.length > 0,
      kind: 'news',
      isPositiveFilingOrTender: false,
    });
  }

  return out;
}

function inferSectorFromStock(stock: VnScreenerStock): VnSectorId | undefined {
  const mapped = VN_TICKER_SECTOR_MAP[stock.symbol.toUpperCase()];
  if (mapped) return mapped;
  const label = (stock.sector ?? '').toLowerCase();
  if (!label) return undefined;
  if (label.includes('ngân hàng') || label.includes('bank')) return 'banking';
  if (label.includes('chứng khoán')) return 'securities';
  if (label.includes('kcn') && !label.includes('bất động sản')) return 'industrial_parks';
  if (label.includes('bất động sản')) return 'real_estate';
  if (label.includes('thép') || label.includes('vlxd')) return 'steel_materials';
  if (label.includes('dầu khí') || label.includes('hóa chất') || label.includes('phân bón')) return 'oil_gas';
  if (label.includes('điện') || label.includes('năng lượng')) return 'power_utilities';
  if (label.includes('cảng') || label.includes('logistics') || label.includes('vận tải')) return 'ports_logistics';
  if (label.includes('công nghệ') || label.includes('viễn thông')) return 'tech_telecom';
  if (label.includes('bán lẻ') || label.includes('tiêu dùng')) return 'retail_consumer';
  if (label.includes('thủy sản') || label.includes('nông') || label.includes('xuất khẩu')) return 'export_agri';
  return undefined;
}

function findDirectSectorFlow(
  sector: VnSectorId,
  sectorFlows: readonly HoseSectorFlowItem[] | undefined,
): HoseSectorFlowItem | undefined {
  if (!sectorFlows || sectorFlows.length === 0) return undefined;
  const direct = sectorFlows.find((sf) => sf.id === sector);
  if (direct) return direct;
  if (sector === 'banking') return sectorFlows.find((sf) => sf.id === 'banks');
  return undefined;
}

function findFallbackBucketSectorFlow(
  sector: VnSectorId,
  sectorFlows: readonly HoseSectorFlowItem[] | undefined,
): HoseSectorFlowItem | undefined {
  if (!sectorFlows || sectorFlows.length === 0) return undefined;
  switch (sector) {
    case 'oil_gas':
    case 'power_utilities':
      return sectorFlows.find((sf) => sf.id === 'energy_utilities');
    case 'ports_logistics':
      return sectorFlows.find((sf) => sf.id === 'chem_logistics');
    default:
      return undefined;
  }
}

interface ClassifyRegimeParams {
  mentionCount24h: number;
  mentionZScore: number;
  netSentiment: number;
  hasPositiveFilingOrTender: boolean;
  hasPeakingLifecycle: boolean;
  activeBuyPct?: number;
  foreignNetBillionVnd: number;
  flowScore?: number;
  changePct?: number | null;
  isVn30: boolean;
  vn30f1mBasisPts?: number;
}

export function classifyNewsFlowRegime(params: ClassifyRegimeParams): NewsFlowRegime | null {
  const {
    mentionCount24h,
    mentionZScore,
    netSentiment,
    hasPositiveFilingOrTender,
    hasPeakingLifecycle,
    activeBuyPct,
    foreignNetBillionVnd,
    flowScore,
    changePct,
    isVn30,
    vn30f1mBasisPts,
  } = params;

  // 1. News Exhaustion ('COI CHỪNG TĂNG GIẢ'):
  // Elevated buzz (mentionZScore >= 1.2 or mentionCount24h >= 3 with netSentiment >= +0.15 or 'peaking' lifecycle)
  // YET weak/distributing order flow (activeBuyPct <= 46.5 or foreignNetBillionVnd <= -20 or VN30F1M basisPts <= -6 for VN30 large-caps).
  const hasElevatedBuzz =
    (mentionZScore >= 1.2 && netSentiment >= -0.05) ||
    (mentionCount24h >= 3 && netSentiment >= 0.15) ||
    (hasPeakingLifecycle && netSentiment >= -0.05);
  const hasDirectWeakFlow =
    (activeBuyPct !== undefined && activeBuyPct <= 46.5) || foreignNetBillionVnd <= -20;
  const hasStrongSpotOverride =
    activeBuyPct !== undefined && activeBuyPct >= 55 && foreignNetBillionVnd > 10;
  const hasVn30BasisTrap =
    isVn30 &&
    vn30f1mBasisPts !== undefined &&
    vn30f1mBasisPts <= -6 &&
    !hasStrongSpotOverride;

  if (hasElevatedBuzz && (hasDirectWeakFlow || hasVn30BasisTrap)) {
    return 'news_exhaustion';
  }

  // 2. Contrarian Absorption ('TIN TIÊU CỰC · GIÁ VÀ DÒNG TIỀN VẪN VỮNG'):
  // netSentiment <= -0.15 AND resilient accumulation ((activeBuyPct >= 52 && foreignNetBillionVnd >= 0) or foreignNetBillionVnd >= 15 or changePct > 0.3).
  const hasNegativeSentiment = netSentiment <= -0.15;
  const hasResilientAccumulation =
    (activeBuyPct !== undefined && activeBuyPct >= 52 && foreignNetBillionVnd >= 0) ||
    foreignNetBillionVnd >= 15 ||
    (typeof changePct === 'number' && Number.isFinite(changePct) && changePct > 0.3);

  if (hasNegativeSentiment && hasResilientAccumulation) {
    return 'contrarian_absorption';
  }

  // 3. Confirmed Catalyst ('TIN TÍCH CỰC · DÒNG TIỀN ỦNG HỘ'):
  // netSentiment >= +0.15 (or positive filing/tender) AND supportive order flow (activeBuyPct >= 53 or foreignNetBillionVnd > 0 or flowScore >= 58).
  const hasPositiveCatalyst = netSentiment >= 0.15 || hasPositiveFilingOrTender;
  const hasSupportiveFlow =
    (activeBuyPct !== undefined && activeBuyPct >= 53) ||
    foreignNetBillionVnd > 0 ||
    (flowScore !== undefined && flowScore >= 58);

  if (hasPositiveCatalyst && hasSupportiveFlow) {
    return 'confirmed_catalyst';
  }

  // 4. Stealth Squeeze ('TIỀN VÀO MẠNH · CHƯA CÓ NHIỀU TIN'):
  // mentionCount24h <= 1 AND strong institutional flow (flowScore >= 65 or (activeBuyPct >= 58 && foreignNetBillionVnd > 5)).
  const isQuietNews = mentionCount24h <= 1;
  const hasStrongInstitutionalFlow =
    (flowScore !== undefined && flowScore >= 65) ||
    (activeBuyPct !== undefined && activeBuyPct >= 58 && foreignNetBillionVnd > 5);

  if (isQuietNews && hasStrongInstitutionalFlow) {
    return 'stealth_squeeze';
  }

  return null;
}

function computeSignalStrength(regime: NewsFlowRegime, params: ClassifyRegimeParams): number {
  const buyDelta = params.activeBuyPct !== undefined ? params.activeBuyPct - 50 : 0;
  const fMag = Math.min(25, Math.abs(params.foreignNetBillionVnd) / 6);
  const sentMag = Math.abs(params.netSentiment) * 24;
  const zMag = Math.max(0, params.mentionZScore) * 6;
  const flowBoost = params.flowScore !== undefined ? Math.min(18, Math.max(0, params.flowScore - 50) * 0.6) : 0;

  switch (regime) {
    case 'confirmed_catalyst':
      return round1(
        clamp(52 + sentMag + Math.max(0, buyDelta) * 1.4 + fMag + flowBoost + (params.hasPositiveFilingOrTender ? 8 : 0), 50, 99),
      );
    case 'contrarian_absorption':
      return round1(clamp(52 + sentMag + Math.max(0, buyDelta) * 1.3 + fMag, 50, 98));
    case 'news_exhaustion':
      return round1(clamp(54 + zMag + sentMag * 0.7 + Math.max(0, -buyDelta) * 1.5 + fMag, 50, 98));
    case 'stealth_squeeze':
      return round1(clamp(50 + Math.max(0, buyDelta) * 1.5 + fMag + flowBoost, 50, 96));
  }
}

function pickTopEvidence(articles: readonly NormalizedSignalArticle[]): VnNewsAlphaEvidence[] {
  if (articles.length === 0) return [];
  const sorted = [...articles].sort((a, b) => {
    const rankA = (a.kind !== 'news' ? 100 : 0) + a.corroborationCount * 10 + Math.abs(a.sentimentScore) * 3;
    const rankB = (b.kind !== 'news' ? 100 : 0) + b.corroborationCount * 10 + Math.abs(b.sentimentScore) * 3;
    return rankB - rankA || b.publishedAt - a.publishedAt;
  });
  return sorted.slice(0, MAX_EVIDENCE_ITEMS).map((a) => ({
    title: a.title,
    url: a.url,
    source: a.source,
    corroborationCount: a.corroborationCount,
    kind: a.kind,
    publishedAt: a.publishedAt,
  }));
}

function computeWeightedSentiment(articles: readonly NormalizedSignalArticle[]): number {
  if (articles.length === 0) return 0;
  let weightedSum = 0;
  let weightTotal = 0;
  for (const a of articles) {
    const w = Math.min(4, Math.max(1, a.corroborationCount)) * (a.isEmergingOrAccelerating ? 1.25 : 1);
    weightedSum += a.sentimentScore * w;
    weightTotal += w;
  }
  return weightTotal > 0 ? round2(clamp(weightedSum / weightTotal, -1, 1)) : 0;
}

function formatSignedContractsVi(count: number): string {
  const abs = Math.abs(Math.round(count)).toLocaleString('en-US');
  return `${count > 0 ? '+' : count < 0 ? '-' : ''}${abs} hợp đồng`;
}

function buildDerivativesNote(contract: VnDerivativeContract | undefined): string {
  if (!contract) {
    return 'Chờ dữ liệu phái sinh KRX VN30F1M';
  }
  const parts: string[] = [contract.alias];
  if (typeof contract.basisPts === 'number' && Number.isFinite(contract.basisPts)) {
    const pctPart =
      typeof contract.basisPct === 'number' && Number.isFinite(contract.basisPct)
        ? ` (${contract.basisPct > 0 ? '+' : ''}${contract.basisPct.toFixed(2)}%)`
        : '';
    parts.push(
      contract.basisPts === 0
        ? `bằng VN30${pctPart}`
        : `${contract.basisPts > 0 ? 'cao hơn' : 'thấp hơn'} VN30 ${Math.abs(contract.basisPts).toFixed(2)} điểm${pctPart}`,
    );
  } else if (typeof contract.matchedPrice === 'number' && Number.isFinite(contract.matchedPrice)) {
    parts.push(`${contract.matchedPrice.toFixed(1)} đ`);
  }

  if (typeof contract.foreignNetContracts === 'number' && Number.isFinite(contract.foreignNetContracts)) {
    parts.push(`Khối ngoại ${formatSignedContractsVi(contract.foreignNetContracts)}`);
  }

  if (typeof contract.daysToExpiry === 'number' && Number.isFinite(contract.daysToExpiry) && contract.daysToExpiry <= 3) {
    parts.push(
      contract.daysToExpiry <= 0
        ? 'Cảnh báo đáo hạn hôm nay (đảo kỳ hạn VN30F2M)'
        : `Cảnh báo đáo hạn ${contract.daysToExpiry}N (nhiễu đảo HĐ)`,
    );
  }

  return parts.join(' · ');
}

function buildMarketVerification(
  verification?: ForecastVerificationSummary | null,
): VnMarketAlphaVerification | undefined {
  const acc = verification?.byDomain?.vn_market_5d;
  if (!acc) return undefined;
  if (acc.evaluatedCount <= 0 && acc.pendingCount <= 0 && acc.modelMae === undefined) {
    return undefined;
  }
  return {
    evaluatedCount: acc.evaluatedCount,
    pendingCount: acc.pendingCount,
    ...(acc.modelMae !== undefined ? { modelMae: acc.modelMae } : {}),
    ...(acc.baselineMae !== undefined ? { baselineMae: acc.baselineMae } : {}),
    ...(acc.hitRatePct !== undefined ? { hitRatePct: acc.hitRatePct } : {}),
    ...(acc.beatsBaseline !== undefined ? { beatsBaseline: acc.beatsBaseline } : {}),
  };
}

export function buildVnNewsAlphaForecard(
  input: BuildVnNewsAlphaForecardInput = {},
): VnNewsAlphaForecard {
  const refNow = resolveReferenceNow(input);
  const translateVi = input.translateVi ?? true;
  const cutoff24h = refNow - 24 * HOUR_MS;
  const cutoff72h = refNow - 72 * HOUR_MS;
  const upperWindow = refNow + 6 * HOUR_MS;

  const allArticles = normalizeArticles(input.news, input.hptItems, translateVi);
  const articles24h = allArticles.filter(
    (a) => a.publishedAt >= cutoff24h && a.publishedAt <= upperWindow,
  );
  const articles72h = allArticles.filter(
    (a) => a.publishedAt >= cutoff72h && a.publishedAt <= upperWindow,
  );

  const hose = input.markets?.hoseMicrostructure;
  const screenerStocks = hose?.screenerStocks ?? [];
  const vn30Set = new Set<string>(DEFAULT_VN30_SYMBOLS);
  for (const q of input.markets?.vn30 ?? []) {
    vn30Set.add(q.symbol.toUpperCase());
  }

  const vn30f1m =
    hose?.derivatives?.contracts.find((c) => c.alias === 'VN30F1M') ??
    hose?.derivatives?.contracts[0];
  const vn30f1mBasisPts =
    typeof vn30f1m?.basisPts === 'number' && Number.isFinite(vn30f1m.basisPts)
      ? vn30f1m.basisPts
      : undefined;
  const vn30f1mBasisPct =
    typeof vn30f1m?.basisPct === 'number' && Number.isFinite(vn30f1m.basisPct)
      ? vn30f1m.basisPct
      : undefined;
  const vn30f1mForeignNet =
    typeof vn30f1m?.foreignNetContracts === 'number' && Number.isFinite(vn30f1m.foreignNetContracts)
      ? vn30f1m.foreignNetContracts
      : undefined;

  // Aggregate HOSE + HNX + UPCoM foreign net & active buy %
  let aggForeignNetBillion: number | undefined;
  if (hose && Number.isFinite(hose.foreignNetBillionVnd)) {
    let sum = hose.foreignNetBillionVnd;
    for (const ex of hose.extraExchanges ?? []) {
      if (typeof ex.foreignNetBillionVnd === 'number' && Number.isFinite(ex.foreignNetBillionVnd)) {
        sum += ex.foreignNetBillionVnd;
      }
    }
    aggForeignNetBillion = round1(sum);
  }

  let aggActiveBuyPct: number | undefined =
    typeof hose?.activeBuyPct === 'number' && Number.isFinite(hose.activeBuyPct)
      ? round1(hose.activeBuyPct)
      : undefined;
  if (aggActiveBuyPct === undefined && screenerStocks.length > 0) {
    let wBuy = 0;
    let wTot = 0;
    for (const s of screenerStocks) {
      if (typeof s.activeBuyPct === 'number' && Number.isFinite(s.activeBuyPct)) {
        const w = Math.max(0.1, s.tradedValueBillionVnd || 0.1);
        wBuy += s.activeBuyPct * w;
        wTot += w;
      }
    }
    if (wTot > 0) aggActiveBuyPct = round1(wBuy / wTot);
  }

  // Aggregate 24h Vietnam finance/sector news sentiment & emerging velocity
  const marketArticles24h = articles24h.filter((a) => a.isVnMarketRelevant);
  let newsNetSentiment24h = computeWeightedSentiment(marketArticles24h);
  let newsMentionCount24h = marketArticles24h.length;
  let emergingStoryCount24h = marketArticles24h.filter((a) => a.isEmergingOrAccelerating).length;

  const pulsesBySector = new Map<VnSectorId, SectorSignalPulse>();
  for (const p of input.signalIntel?.sectorPulses ?? []) {
    pulsesBySector.set(p.sector, p);
  }

  if (newsMentionCount24h === 0 && pulsesBySector.size > 0) {
    let pulseSentSum = 0;
    let pulseMentions = 0;
    let pulseEmerging = 0;
    for (const p of pulsesBySector.values()) {
      if (p.mentionCount24h > 0) {
        pulseSentSum += p.netSentiment * p.mentionCount24h;
        pulseMentions += p.mentionCount24h;
        pulseEmerging += p.emergingStories;
      }
    }
    if (pulseMentions > 0) {
      newsNetSentiment24h = round2(clamp(pulseSentSum / pulseMentions, -1, 1));
      newsMentionCount24h = pulseMentions;
      emergingStoryCount24h = Math.max(emergingStoryCount24h, pulseEmerging);
    }
  }
  if (input.signalIntel?.delta24h?.emergingStoryCount) {
    emergingStoryCount24h = Math.max(
      emergingStoryCount24h,
      input.signalIntel.delta24h.emergingStoryCount,
    );
  }

  // Compute 5-session pressureScore (0..100, neutral 50)
  const foreignImpulse =
    aggForeignNetBillion !== undefined ? 10 * Math.tanh(aggForeignNetBillion / 450) : 0;
  const activeBuyImpulse =
    aggActiveBuyPct !== undefined ? 12 * Math.tanh((aggActiveBuyPct - 50) / 7.5) : 0;
  const orderFlowImpulse = foreignImpulse + activeBuyImpulse;

  const expiryDampen =
    vn30f1m && typeof vn30f1m.daysToExpiry === 'number' && vn30f1m.daysToExpiry <= 2 ? 0.65 : 1;
  const basisImpulse =
    vn30f1mBasisPts !== undefined ? 8 * expiryDampen * Math.tanh(vn30f1mBasisPts / 8) : 0;
  const futForeignImpulse =
    vn30f1mForeignNet !== undefined ? 6 * Math.tanh(vn30f1mForeignNet / 1_500) : 0;
  const derivImpulse = basisImpulse + futForeignImpulse;

  const weightedOutletVolume = marketArticles24h.reduce(
    (acc, a) => acc + Math.min(4, a.corroborationCount),
    0,
  );
  const newsConf = Math.min(1, Math.max(newsMentionCount24h, weightedOutletVolume) / 5);
  const newsImpulse = 14 * Math.tanh(newsNetSentiment24h * 1.8) * newsConf;

  let pressureScore = Math.round(clamp(50 + orderFlowImpulse + derivImpulse + newsImpulse, 0, 100));

  // Classify overall 5-session market stance
  const hasMarketHype =
    newsNetSentiment24h >= 0.15 &&
    (newsMentionCount24h >= 1 && (weightedOutletVolume >= 4 || emergingStoryCount24h >= 1 || newsMentionCount24h >= 3));
  const hasMarketDistribution =
    (aggActiveBuyPct !== undefined && aggActiveBuyPct <= 46.5) ||
    (aggForeignNetBillion !== undefined && aggForeignNetBillion <= -250) ||
    (vn30f1mBasisPts !== undefined &&
      vn30f1mBasisPts <= -6 &&
      (aggActiveBuyPct === undefined || aggActiveBuyPct < 52));

  const hasMarketNegativeNews = newsNetSentiment24h <= -0.15 && newsMentionCount24h >= 1;
  const hasMarketAbsorption =
    (aggActiveBuyPct !== undefined &&
      aggActiveBuyPct >= 52 &&
      (aggForeignNetBillion === undefined || aggForeignNetBillion >= -50)) ||
    (aggForeignNetBillion !== undefined && aggForeignNetBillion >= 150) ||
    ((vn30f1mBasisPts ?? 0) >= 3 && (aggActiveBuyPct ?? 50) >= 51);

  let stance: VnMarketAlphaStance = 'neutral';
  if (hasMarketHype && hasMarketDistribution) {
    stance = 'exhaustion_trap';
    pressureScore = Math.min(pressureScore, 46);
  } else if (hasMarketNegativeNews && hasMarketAbsorption) {
    stance = 'absorption_accumulate';
    pressureScore = Math.max(pressureScore, 54);
  } else if (
    pressureScore >= 57 ||
    (newsNetSentiment24h >= 0.15 &&
      pressureScore >= 55 &&
      ((aggActiveBuyPct !== undefined && aggActiveBuyPct >= 52.5) ||
        (aggForeignNetBillion !== undefined && aggForeignNetBillion > 50)))
  ) {
    stance = 'bullish_confirmed';
  } else if (pressureScore <= 42) {
    stance = 'defensive_distribution';
  }

  const verificationSummary = buildMarketVerification(input.verification);

  const marketOutlook: VnMarketAlphaOutlook = {
    pressureScore,
    stance,
    stanceLabel: MARKET_ALPHA_STANCE_LABELS_VI[stance],
    horizonLabel: '5 phiên (T+5)',
    derivativesNote: buildDerivativesNote(vn30f1m),
    ...(aggActiveBuyPct !== undefined ? { activeBuyPct: aggActiveBuyPct } : {}),
    ...(aggForeignNetBillion !== undefined ? { foreignNetBillionVnd: aggForeignNetBillion } : {}),
    ...(vn30f1mBasisPts !== undefined ? { vn30f1mBasisPts: round2(vn30f1mBasisPts) } : {}),
    ...(vn30f1mBasisPct !== undefined ? { vn30f1mBasisPct: round2(vn30f1mBasisPct) } : {}),
    ...(vn30f1mForeignNet !== undefined ? { vn30f1mForeignNetContracts: vn30f1mForeignNet } : {}),
    ...(vn30f1m?.daysToExpiry !== undefined ? { vn30f1mDaysToExpiry: vn30f1m.daysToExpiry } : {}),
    newsNetSentiment24h,
    newsMentionCount24h,
    emergingStoryCount24h,
    ...(verificationSummary ? { verification: verificationSummary } : {}),
  };

  // Group screenerStocks by canonical VnSectorId
  const stocksBySector = new Map<VnSectorId, VnScreenerStock[]>();
  for (const stock of screenerStocks) {
    const sec = inferSectorFromStock(stock);
    if (!sec) continue;
    const list = stocksBySector.get(sec);
    if (list) list.push(stock);
    else stocksBySector.set(sec, [stock]);
  }

  // Group 24h & 72h articles by canonical sector and ticker
  const articles24hBySector = new Map<VnSectorId, NormalizedSignalArticle[]>();
  const articles72hBySector = new Map<VnSectorId, NormalizedSignalArticle[]>();
  const articles24hByTicker = new Map<string, NormalizedSignalArticle[]>();
  const articles72hByTicker = new Map<string, NormalizedSignalArticle[]>();

  for (const art of articles24h) {
    for (const sec of art.sectors) {
      const list = articles24hBySector.get(sec);
      if (list) list.push(art);
      else articles24hBySector.set(sec, [art]);
    }
    for (const sym of art.tickers) {
      const list = articles24hByTicker.get(sym);
      if (list) list.push(art);
      else articles24hByTicker.set(sym, [art]);
    }
  }
  for (const art of articles72h) {
    for (const sec of art.sectors) {
      const list = articles72hBySector.get(sec);
      if (list) list.push(art);
      else articles72hBySector.set(sec, [art]);
    }
    for (const sym of art.tickers) {
      const list = articles72hByTicker.get(sym);
      if (list) list.push(art);
      else articles72hByTicker.set(sym, [art]);
    }
  }

  // Cross-sectional sector mention Z-score fallback when SignalHistoryLedger has not accumulated 4+ buckets yet
  const rawSectorCounts = VN_SECTOR_IDS.map((s) => articles24hBySector.get(s)?.length ?? 0);
  const sectorMean =
    rawSectorCounts.reduce((acc, c) => acc + c, 0) / Math.max(1, rawSectorCounts.length);
  const sectorVar =
    rawSectorCounts.reduce((acc, c) => acc + (c - sectorMean) ** 2, 0) /
    Math.max(1, rawSectorCounts.length - 1);
  const sectorStd = sectorVar > 0 ? Math.sqrt(sectorVar) : 0;

  // Build Active Sector Divergence Matrix (sectorCards)
  const sectorCards: VnSectorAlphaCard[] = [];
  for (const sector of VN_SECTOR_IDS) {
    const secStocks = stocksBySector.get(sector) ?? [];
    const directFlow = findDirectSectorFlow(sector, hose?.sectorFlows);
    const fallbackFlow =
      secStocks.length === 0 && !directFlow
        ? findFallbackBucketSectorFlow(sector, hose?.sectorFlows)
        : undefined;
    const effectiveSectorFlow = directFlow ?? fallbackFlow;

    const hasFlowData = secStocks.length > 0 || Boolean(effectiveSectorFlow);
    if (!hasFlowData) continue;

    let activeBuyPct: number | undefined;
    let flowScore: number | undefined;
    let changePct: number | undefined;
    let stockForeignSum = 0;

    if (secStocks.length > 0) {
      let buyWeighted = 0;
      let buyWeightDenom = 0;
      let flowWeighted = 0;
      let flowWeightDenom = 0;
      let chgWeighted = 0;
      let chgWeightDenom = 0;

      for (const s of secStocks) {
        stockForeignSum += Number.isFinite(s.foreignNetBillionVnd) ? s.foreignNetBillionVnd : 0;
        const w = Math.max(0.1, s.tradedValueBillionVnd || 0.1);
        if (typeof s.activeBuyPct === 'number' && Number.isFinite(s.activeBuyPct)) {
          buyWeighted += s.activeBuyPct * w;
          buyWeightDenom += w;
        }
        if (typeof s.flowScore === 'number' && Number.isFinite(s.flowScore)) {
          flowWeighted += s.flowScore * w;
          flowWeightDenom += w;
        }
        if (typeof s.changePercent === 'number' && Number.isFinite(s.changePercent)) {
          chgWeighted += s.changePercent * w;
          chgWeightDenom += w;
        }
      }
      if (buyWeightDenom > 0) activeBuyPct = round1(buyWeighted / buyWeightDenom);
      if (flowWeightDenom > 0) flowScore = round1(flowWeighted / flowWeightDenom);
      if (chgWeightDenom > 0) changePct = round2(chgWeighted / chgWeightDenom);
    }

    if (changePct === undefined && effectiveSectorFlow) {
      changePct = round2(effectiveSectorFlow.changePercentWeighted);
    }

    const foreignNetBillionVnd = round1(
      directFlow && (directFlow.tradedValueBillionVnd > 0 || directFlow.foreignNetBillionVnd !== 0)
        ? directFlow.foreignNetBillionVnd
        : secStocks.length > 0
          ? stockForeignSum
          : effectiveSectorFlow?.foreignNetBillionVnd ?? 0,
    );

    const secArts24h = articles24hBySector.get(sector) ?? [];
    const secArts72h = articles72hBySector.get(sector) ?? [];
    const pulse = pulsesBySector.get(sector);

    const liveMentions = secArts24h.length;
    const mentionCount24h = Math.max(liveMentions, pulse?.mentionCount24h ?? 0);
    const liveSentiment = computeWeightedSentiment(secArts24h);
    const netSentiment =
      Math.abs(liveSentiment) >= 0.15 || !pulse
        ? liveSentiment
        : pulse.mentionCount24h > 0
          ? round2(clamp(pulse.netSentiment, -1, 1))
          : liveSentiment;

    const fallbackCrossZ =
      sectorStd > 1e-6 && liveMentions > 0
        ? round2(clamp((liveMentions - sectorMean) / sectorStd, -4, 4))
        : 0;
    const mentionZScore =
      pulse && pulse.mentionZScore !== 0 ? round2(pulse.mentionZScore) : fallbackCrossZ;

    const hasPositiveFilingOrTender = secArts72h.some((a) => a.isPositiveFilingOrTender);
    const hasPeakingLifecycle = secArts24h.some((a) => a.isPeaking);

    const classifyParams: ClassifyRegimeParams = {
      mentionCount24h,
      mentionZScore,
      netSentiment,
      hasPositiveFilingOrTender,
      hasPeakingLifecycle,
      activeBuyPct,
      foreignNetBillionVnd,
      flowScore,
      changePct,
      isVn30: VN30_HEAVY_SECTORS.has(sector),
      vn30f1mBasisPts,
    };

    const regime = classifyNewsFlowRegime(classifyParams);
    if (!regime) continue;

    const tickerSet = new Set<string>();
    for (const a of secArts24h) {
      for (const t of a.tickers) {
        if (VN_TICKER_SECTOR_MAP[t] === sector) tickerSet.add(t);
      }
    }
    for (const t of pulse?.topTickers ?? []) {
      if (VN_TICKER_SECTOR_MAP[t] === sector) tickerSet.add(t);
    }
    const sortedSecStocks = [...secStocks].sort(
      (a, b) =>
        Math.abs(b.foreignNetBillionVnd) +
        b.tradedValueBillionVnd * 0.1 -
        (Math.abs(a.foreignNetBillionVnd) + a.tradedValueBillionVnd * 0.1),
    );
    for (const s of sortedSecStocks) {
      tickerSet.add(s.symbol.toUpperCase());
      if (tickerSet.size >= 4) break;
    }

    const evidencePool = secArts24h.length > 0 ? secArts24h : secArts72h;

    sectorCards.push({
      sector,
      sectorLabel: VN_SECTOR_LABELS_VI[sector],
      regime,
      regimeLabel: NEWS_FLOW_REGIME_LABELS_VI[regime],
      signalStrength: computeSignalStrength(regime, classifyParams),
      mentionCount24h,
      mentionZScore,
      netSentiment,
      foreignNetBillionVnd,
      ...(activeBuyPct !== undefined ? { activeBuyPct } : {}),
      ...(flowScore !== undefined ? { flowScore } : {}),
      ...(changePct !== undefined ? { changePct } : {}),
      tickers: [...tickerSet].slice(0, 4),
      evidence: regime === 'stealth_squeeze' && mentionCount24h === 0 ? [] : pickTopEvidence(evidencePool),
    });
  }

  sectorCards.sort((a, b) => b.signalStrength - a.signalStrength || b.mentionCount24h - a.mentionCount24h);

  // Build candidate stock universe from screenerStocks + topForeignNetBuy/Sell fallback
  const candidateStocks = new Map<string, VnScreenerStock>();
  for (const s of screenerStocks) {
    const sym = s.symbol.trim().toUpperCase();
    if (!sym) continue;
    candidateStocks.set(sym, s);
  }
  for (const leader of [...(hose?.topForeignNetBuy ?? []), ...(hose?.topForeignNetSell ?? [])]) {
    const sym = leader.symbol.trim().toUpperCase();
    if (!sym || candidateStocks.has(sym)) continue;
    const v30 = input.markets?.vn30?.find((q) => q.symbol.toUpperCase() === sym);
    candidateStocks.set(sym, {
      symbol: sym,
      name: leader.name || v30?.name || sym,
      exchange: 'HOSE',
      sector: leader.sector ?? v30?.sector,
      priceThousandVnd: v30?.priceThousandVnd ?? 0,
      changePercent: leader.changePercent ?? v30?.changePercent ?? null,
      tradedValueBillionVnd: Math.abs(leader.netValueBillionVnd),
      foreignNetBillionVnd: leader.netValueBillionVnd,
    });
  }

  // Cross-sectional stock mention stats for stock mentionZScore
  const candidateSymbols = [...candidateStocks.keys()];
  const stockOutlets = candidateSymbols.map((sym) =>
    (articles24hByTicker.get(sym) ?? []).reduce((acc, a) => acc + a.corroborationCount, 0),
  );
  const stockMean =
    stockOutlets.reduce((acc, c) => acc + c, 0) / Math.max(1, stockOutlets.length);
  const stockVar =
    stockOutlets.reduce((acc, c) => acc + (c - stockMean) ** 2, 0) /
    Math.max(1, stockOutlets.length - 1);
  const stockStd = stockVar > 0 ? Math.sqrt(stockVar) : 0;

  const stockSignals: VnStockAlphaSignal[] = [];
  for (const [sym, stock] of candidateStocks.entries()) {
    const sector = inferSectorFromStock(stock);
    const sectorPulse = sector ? pulsesBySector.get(sector) : undefined;
    const symArts24h = articles24hByTicker.get(sym) ?? [];
    const symArts72h = articles72hByTicker.get(sym) ?? [];

    const mentionCount24h = symArts24h.length;
    const outletSum24h = symArts24h.reduce((acc, a) => acc + a.corroborationCount, 0);
    const crossZ =
      stockStd > 1e-6 && outletSum24h > 0
        ? clamp((outletSum24h - stockMean) / stockStd, -4, 4)
        : 0;
    const inheritedPulseZ =
      mentionCount24h > 0 && sectorPulse?.topTickers?.includes(sym)
        ? sectorPulse.mentionZScore * 0.85
        : 0;
    const outletBurstZ =
      outletSum24h >= 5 ? 1.5 : outletSum24h >= 3 && mentionCount24h >= 2 ? 1.25 : 0;
    const mentionZScore =
      mentionCount24h === 0 ? 0 : round2(Math.max(crossZ, inheritedPulseZ, outletBurstZ));

    const netSentiment = computeWeightedSentiment(symArts24h);
    const hasPositiveFilingOrTender = symArts72h.some((a) => a.isPositiveFilingOrTender);
    const hasPeakingLifecycle = symArts24h.some((a) => a.isPeaking);
    const isVn30 = vn30Set.has(sym);

    const activeBuyPct =
      typeof stock.activeBuyPct === 'number' && Number.isFinite(stock.activeBuyPct)
        ? round1(stock.activeBuyPct)
        : undefined;
    const flowScore =
      typeof stock.flowScore === 'number' && Number.isFinite(stock.flowScore)
        ? round1(stock.flowScore)
        : undefined;
    const foreignNetBillionVnd = Number.isFinite(stock.foreignNetBillionVnd)
      ? round1(stock.foreignNetBillionVnd)
      : 0;

    const classifyParams: ClassifyRegimeParams = {
      mentionCount24h,
      mentionZScore,
      netSentiment,
      hasPositiveFilingOrTender,
      hasPeakingLifecycle,
      activeBuyPct,
      foreignNetBillionVnd,
      flowScore,
      changePct: stock.changePercent,
      isVn30,
      vn30f1mBasisPts,
    };

    const regime = classifyNewsFlowRegime(classifyParams);
    if (!regime) continue;

    const evidencePool =
      symArts24h.length > 0
        ? symArts24h
        : hasPositiveFilingOrTender
          ? symArts72h.filter((a) => a.isPositiveFilingOrTender)
          : [];

    stockSignals.push({
      symbol: sym,
      name: stock.name || sym,
      ...(stock.exchange ? { exchange: stock.exchange } : {}),
      ...(sector ? { sector, sectorLabel: VN_SECTOR_LABELS_VI[sector] } : {}),
      isVn30,
      regime,
      regimeLabel: NEWS_FLOW_REGIME_LABELS_VI[regime],
      signalStrength: computeSignalStrength(regime, classifyParams),
      mentionCount24h,
      mentionZScore,
      netSentiment,
      ...(hasPositiveFilingOrTender ? { hasPositiveFilingOrTender: true } : {}),
      foreignNetBillionVnd,
      ...(activeBuyPct !== undefined ? { activeBuyPct } : {}),
      ...(flowScore !== undefined ? { flowScore } : {}),
      changePct: stock.changePercent,
      ...(stock.priceThousandVnd > 0 ? { priceThousandVnd: stock.priceThousandVnd } : {}),
      tickers: [sym],
      evidence: regime === 'stealth_squeeze' && mentionCount24h === 0 ? [] : pickTopEvidence(evidencePool),
    });
  }

  stockSignals.sort(
    (a, b) =>
      b.signalStrength - a.signalStrength ||
      b.mentionCount24h - a.mentionCount24h ||
      Math.abs(b.foreignNetBillionVnd) - Math.abs(a.foreignNetBillionVnd),
  );

  return {
    generatedAt: refNow,
    marketOutlook,
    sectorCards,
    stockSignals: stockSignals.slice(0, MAX_STOCK_SIGNALS),
  };
}

function parseIsoDayNumber(yyyyMmDd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(yyyyMmDd.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function toIctDateString(publishedAtMs: number): string {
  return new Date(publishedAtMs + ICT_OFFSET_MS).toISOString().slice(0, 10);
}

function snapIctDateToBarDate(
  ictDate: string,
  sortedBars: ReadonlyArray<{ date: string; dayNum: number }>,
): string | null {
  const eventDay = parseIsoDayNumber(ictDate);
  if (eventDay === null || sortedBars.length === 0) return null;

  // Binary/linear scan for earliest trading bar >= eventDay (snaps weekend/holiday forward to next trading candle)
  for (const bar of sortedBars) {
    if (bar.dayNum >= eventDay) {
      return bar.dayNum - eventDay <= MAX_CHART_SNAP_DAYS ? bar.date : null;
    }
  }

  // After last bar in series -> snap backward to last bar if within <= 3 calendar days
  const lastBar = sortedBars[sortedBars.length - 1]!;
  return eventDay - lastBar.dayNum <= MAX_CHART_SNAP_DAYS ? lastBar.date : null;
}

interface RawPinCandidate {
  eventDateIct: string;
  publishedAt: number;
  title: string;
  url: string;
  source: string;
  sentimentScore: number;
  corroborationCount: number;
  kind: SymbolChartEventKind;
  badgeLabel: string;
  priorityRank: number;
}

function classifyPinKindAndBadge(
  originKind: 'news' | 'filing' | 'tender',
  sentimentScore: number,
): { kind: SymbolChartEventKind; badgeLabel: string; priorityRank: number } {
  if (originKind === 'filing') {
    return { kind: 'filing', badgeLabel: 'CBTT SÀN', priorityRank: 300 };
  }
  if (originKind === 'tender') {
    return { kind: 'tender', badgeLabel: 'ĐẤU THẦU', priorityRank: 240 };
  }
  if (sentimentScore >= 0.15) {
    return { kind: 'positive_news', badgeLabel: 'TIN TÍCH CỰC', priorityRank: 100 };
  }
  if (sentimentScore <= -0.15) {
    return { kind: 'negative_news', badgeLabel: 'TIN TIÊU CỰC', priorityRank: 100 };
  }
  return { kind: 'neutral_news', badgeLabel: 'BÁO CHÍ', priorityRank: 80 };
}

/**
 * Matches news headlines & HPT corporate filings/tenders onto OHLC candlestick bar dates (UTC+7),
 * snapping non-trading/weekend dates forward (or backward if after the last bar) within <= 3 calendar days.
 */
export function matchSymbolChartEvents(
  symbol: string,
  barDates: readonly string[],
  news?: readonly NewsItem[],
  hptItems?: readonly HptCompanyItem[],
  translateVi = true,
): SymbolChartEventPin[] {
  const normSym = (symbol ?? '').trim().toUpperCase();
  if (!normSym || !barDates || barDates.length === 0) return [];

  const uniqueBars = new Map<string, number>();
  for (const raw of barDates) {
    if (!raw) continue;
    const trimmed = raw.trim();
    const dayNum = parseIsoDayNumber(trimmed);
    if (dayNum !== null && !uniqueBars.has(trimmed)) {
      uniqueBars.set(trimmed, dayNum);
    }
  }
  if (uniqueBars.size === 0) return [];

  const sortedBars = [...uniqueBars.entries()]
    .map(([date, dayNum]) => ({ date, dayNum }))
    .sort((a, b) => a.dayNum - b.dayNum);

  const grouped = new Map<string, RawPinCandidate[]>();
  const seenPerBar = new Map<string, Set<string>>();

  const pushCandidate = (barDate: string, cand: RawPinCandidate) => {
    const dedupKey = cand.url ? cand.url.trim() : cand.title.toLowerCase();
    let seen = seenPerBar.get(barDate);
    if (!seen) {
      seen = new Set<string>();
      seenPerBar.set(barDate, seen);
    }
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);

    const list = grouped.get(barDate);
    if (list) list.push(cand);
    else grouped.set(barDate, [cand]);
  };

  if (normSym === 'HPT' && hptItems) {
    for (const item of hptItems) {
      if (!item || !(item.publishedAt > 0)) continue;
      if (
        item.category !== 'exchange_filing' &&
        item.category !== 'bidding_project' &&
        item.category !== 'it_press_partner'
      ) {
        continue;
      }
      const ictDate = toIctDateString(item.publishedAt);
      const barDate = snapIctDateToBarDate(ictDate, sortedBars);
      if (!barDate) continue;

      const sentimentScore = hptSentimentToNumeric(item);
      const originKind: 'news' | 'filing' | 'tender' =
        item.category === 'exchange_filing'
          ? 'filing'
          : item.category === 'bidding_project'
            ? 'tender'
            : 'news';
      const meta = classifyPinKindAndBadge(originKind, sentimentScore);
      pushCandidate(barDate, {
        eventDateIct: ictDate,
        publishedAt: item.publishedAt,
        title: item.title.trim(),
        url: item.url,
        source: item.source,
        sentimentScore,
        corroborationCount: 1,
        kind: meta.kind,
        badgeLabel: item.badge?.trim() || meta.badgeLabel,
        priorityRank: meta.priorityRank + Math.abs(sentimentScore) * 5,
      });
    }
  }

  for (const item of news ?? []) {
    if (!item || !(item.publishedAt > 0)) continue;
    const combinedText = `${item.title ?? ''} ${item.titleVi ?? ''}`.trim();
    if (!combinedText) continue;

    const itemTickers =
      item.tickers && item.tickers.length > 0
        ? item.tickers.map((t) => t.trim().toUpperCase())
        : extractVnTickers(combinedText);
    if (!itemTickers.includes(normSym)) continue;

    const ictDate = toIctDateString(item.publishedAt);
    const barDate = snapIctDateToBarDate(ictDate, sortedBars);
    if (!barDate) continue;

    const sentimentScore =
      typeof item.sentimentScore === 'number' && Number.isFinite(item.sentimentScore)
        ? clamp(item.sentimentScore, -1, 1)
        : scoreHeadlineSentiment(combinedText);
    const corroborationCount = Math.max(1, Math.round(item.corroborationCount ?? 1));
    const displayTitle =
      translateVi && item.titleVi && item.titleVi.trim().length > 0
        ? item.titleVi.trim()
        : item.title.trim();
    const meta = classifyPinKindAndBadge('news', sentimentScore);

    pushCandidate(barDate, {
      eventDateIct: ictDate,
      publishedAt: item.publishedAt,
      title: displayTitle,
      url: item.url,
      source: item.source,
      sentimentScore,
      corroborationCount,
      kind: meta.kind,
      badgeLabel: meta.badgeLabel,
      priorityRank: meta.priorityRank + corroborationCount * 15 + Math.abs(sentimentScore) * 5,
    });
  }

  const pinsAsc: SymbolChartEventPin[] = [];
  for (const bar of sortedBars) {
    const cands = grouped.get(bar.date);
    if (!cands || cands.length === 0) continue;
    const sortedCands = [...cands].sort(
      (a, b) => b.priorityRank - a.priorityRank || b.publishedAt - a.publishedAt,
    );
    const lead = sortedCands[0]!;
    pinsAsc.push({
      barDate: bar.date,
      eventDateIct: lead.eventDateIct,
      symbol: normSym,
      kind: lead.kind,
      badgeLabel: lead.badgeLabel,
      leadTitle: lead.title,
      leadUrl: lead.url,
      leadSource: lead.source,
      sentimentScore: round2(lead.sentimentScore),
      corroborationCount: lead.corroborationCount,
      eventCount: cands.length,
    });
  }

  return pinsAsc.slice(-MAX_CHART_EVENT_PINS);
}
