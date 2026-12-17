import type {
  CloudflareRadarSnapshot,
  ForecastDomainAccuracy,
  ForecastVerificationSummary,
  GeoPointFeature,
  MarketSnapshot,
  NewsItem,
  PortWatchChokepointStat,
  PortWatchSnapshot,
  PredictionItem,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from './types';

export const LAST_VISIT_CHECKPOINT_KEY = 'wm-last-visit-checkpoint-v1';
export const CHECKPOINT_ROTATE_INTERVAL_MS = 15 * 60_000;

export interface LastVisitCheckpoint {
  savedAt: number;
  vnIndex?: number;
  usdVnd?: number;
  compassScore?: number;
  vnMacroScore?: number;
  spillingDams: string[];
  kevCount: number;
  topStoryIds: string[];
}

export type DeltaBriefingCategory =
  | 'macro_regime'
  | 'prediction_shift'
  | 'hydro_hazard'
  | 'maritime_portwatch'
  | 'cyber_kev'
  | 'emerging_news';

export type DeltaBriefingTone = 'critical' | 'warn' | 'positive' | 'info';

export interface DeltaBriefingItem {
  id: string;
  category: DeltaBriefingCategory;
  tone: DeltaBriefingTone;
  origin: 'since_last_visit' | '24h';
  badge: string;
  text: string;
  url?: string;
  cveId?: string;
  priority: number;
}

export interface ExtractCheckpointInput {
  now?: number;
  vnIndex?: number;
  usdVnd?: number;
  compassScore?: number;
  vnMacroScore?: number;
  markets?: MarketSnapshot | null;
  vietnamEnv?: VietnamEnvSnapshot | null;
  techCyber?: TechCyberSnapshot | null;
  signalIntel?: WorkstationSignalSnapshot | null;
  news?: readonly NewsItem[];
}

export interface BuildDeltaBriefingInput extends ExtractCheckpointInput {
  checkpoint?: LastVisitCheckpoint | null;
  portWatch?: PortWatchSnapshot | null;
  predictions?: readonly PredictionItem[];
  translateVi?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(1));
  return Object.is(r, -0) ? 0 : r;
}

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(2));
  return Object.is(r, -0) ? 0 : r;
}

function formatSigned(val: number, decimals = 0): string {
  const fixed = Math.abs(val).toFixed(decimals);
  return val >= 0 ? `+${fixed}` : `-${fixed}`;
}

export function extractSpillingDamNames(vietnamEnv?: VietnamEnvSnapshot | null): string[] {
  if (!vietnamEnv?.reservoirs?.length) return [];
  const names = new Set<string>();
  for (const dam of vietnamEnv.reservoirs) {
    if (dam.isSpilling || (dam.spillwayDischargeM3s ?? 0) > 0) {
      const clean = dam.name.trim();
      if (clean) names.add(clean);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'vi'));
}

export function countSnapshotKevs(
  techCyber?: TechCyberSnapshot | null,
  signalIntel?: WorkstationSignalSnapshot | null,
): number {
  if (techCyber?.items && techCyber.items.length > 0) {
    const keys = new Set<string>();
    for (const item of techCyber.items) {
      if (
        item.inCisaKev === true ||
        item.id.startsWith('cisa-kev:') ||
        /cisa\s*kev/i.test(item.source)
      ) {
        keys.add(item.cveId?.trim().toUpperCase() || item.id);
      }
    }
    if (keys.size > 0) return keys.size;
  }
  return signalIntel?.delta24h.activeKevCount ?? 0;
}

export function extractCurrentVisitCheckpoint(input: ExtractCheckpointInput): LastVisitCheckpoint {
  const now = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now();
  const vnIndex =
    input.vnIndex ?? input.markets?.quotes.find((q) => q.symbol === 'VN-INDEX')?.price;
  const usdVnd =
    input.usdVnd ??
    input.markets?.vnMacroPulse?.vcbSellUsdVnd ??
    input.markets?.quotes.find((q) => q.symbol === 'USD/VND')?.price;

  const spillingDams = extractSpillingDamNames(input.vietnamEnv);
  const kevCount = countSnapshotKevs(input.techCyber, input.signalIntel);
  const topStoryIds = (input.news ?? [])
    .slice()
    .sort(
      (a, b) =>
        (b.corroborationCount ?? 1) - (a.corroborationCount ?? 1) ||
        b.publishedAt - a.publishedAt,
    )
    .slice(0, 12)
    .map((n) => n.id);

  return {
    savedAt: now,
    ...(typeof vnIndex === 'number' && Number.isFinite(vnIndex) ? { vnIndex } : {}),
    ...(typeof usdVnd === 'number' && Number.isFinite(usdVnd) ? { usdVnd } : {}),
    ...(typeof input.compassScore === 'number' && Number.isFinite(input.compassScore)
      ? { compassScore: Math.round(input.compassScore) }
      : {}),
    ...(typeof input.vnMacroScore === 'number' && Number.isFinite(input.vnMacroScore)
      ? { vnMacroScore: Math.round(input.vnMacroScore) }
      : {}),
    spillingDams,
    kevCount,
    topStoryIds,
  };
}

export function hasCheckpointMeaningfulData(cp: LastVisitCheckpoint): boolean {
  return (
    cp.vnIndex !== undefined ||
    cp.usdVnd !== undefined ||
    cp.compassScore !== undefined ||
    cp.vnMacroScore !== undefined ||
    cp.spillingDams.length > 0 ||
    cp.kevCount > 0 ||
    cp.topStoryIds.length > 0
  );
}

export function readLastVisitCheckpoint(
  storage?: Pick<Storage, 'getItem'> | null,
): LastVisitCheckpoint | null {
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!target) return null;
  try {
    const raw = target.getItem(LAST_VISIT_CHECKPOINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastVisitCheckpoint>;
    if (!parsed || typeof parsed.savedAt !== 'number' || !Number.isFinite(parsed.savedAt)) {
      return null;
    }
    return {
      savedAt: parsed.savedAt,
      ...(typeof parsed.vnIndex === 'number' && Number.isFinite(parsed.vnIndex)
        ? { vnIndex: parsed.vnIndex }
        : {}),
      ...(typeof parsed.usdVnd === 'number' && Number.isFinite(parsed.usdVnd)
        ? { usdVnd: parsed.usdVnd }
        : {}),
      ...(typeof parsed.compassScore === 'number' && Number.isFinite(parsed.compassScore)
        ? { compassScore: parsed.compassScore }
        : {}),
      ...(typeof parsed.vnMacroScore === 'number' && Number.isFinite(parsed.vnMacroScore)
        ? { vnMacroScore: parsed.vnMacroScore }
        : {}),
      spillingDams: Array.isArray(parsed.spillingDams)
        ? parsed.spillingDams.filter((x): x is string => typeof x === 'string')
        : [],
      kevCount:
        typeof parsed.kevCount === 'number' && Number.isFinite(parsed.kevCount)
          ? Math.max(0, Math.round(parsed.kevCount))
          : 0,
      topStoryIds: Array.isArray(parsed.topStoryIds)
        ? parsed.topStoryIds.filter((x): x is string => typeof x === 'string')
        : [],
    };
  } catch {
    return null;
  }
}

export function writeLastVisitCheckpoint(
  checkpoint: LastVisitCheckpoint,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!target) return;
  try {
    target.setItem(LAST_VISIT_CHECKPOINT_KEY, JSON.stringify(checkpoint));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function resolveCheckpointSession(
  stored: LastVisitCheckpoint | null,
  current: LastVisitCheckpoint,
  now: number,
): {
  comparisonBaseline: LastVisitCheckpoint | null;
  nextStored: LastVisitCheckpoint;
  shouldPersist: boolean;
} {
  if (!stored) {
    return {
      comparisonBaseline: null,
      nextStored: current,
      shouldPersist: hasCheckpointMeaningfulData(current),
    };
  }
  if (now - stored.savedAt >= CHECKPOINT_ROTATE_INTERVAL_MS) {
    return {
      comparisonBaseline: stored,
      nextStored: current,
      shouldPersist: hasCheckpointMeaningfulData(current),
    };
  }
  return {
    comparisonBaseline: stored,
    nextStored: stored,
    shouldPersist: false,
  };
}

export function buildDeltaBriefingItems(input: BuildDeltaBriefingInput): DeltaBriefingItem[] {
  const translateVi = input.translateVi ?? true;
  const current = extractCurrentVisitCheckpoint(input);
  const cp = input.checkpoint ?? null;
  const sig = input.signalIntel ?? null;
  const items: DeltaBriefingItem[] = [];

  // 1. Compass & VN Macro / Market shifts
  if (
    cp?.compassScore !== undefined &&
    current.compassScore !== undefined &&
    Math.abs(current.compassScore - cp.compassScore) >= 2
  ) {
    const diff = current.compassScore - cp.compassScore;
    items.push({
      id: 'delta:compass-visit',
      category: 'macro_regime',
      tone: diff <= -6 ? 'warn' : diff >= 6 ? 'positive' : 'info',
      origin: 'since_last_visit',
      badge: `LA BÀN ${formatSigned(diff)} đ`,
      text: `La bàn Rủi ro dịch chuyển ${cp.compassScore} → ${current.compassScore} (${formatSigned(diff)} đ từ lần mở trước)`,
      priority: 92 + Math.min(8, Math.abs(diff)),
    });
  } else if (
    !cp &&
    typeof sig?.delta24h.compassScoreDelta === 'number' &&
    Math.abs(sig.delta24h.compassScoreDelta) >= 2
  ) {
    const diff = round1(sig.delta24h.compassScoreDelta);
    items.push({
      id: 'delta:compass-24h',
      category: 'macro_regime',
      tone: diff <= -6 ? 'warn' : diff >= 6 ? 'positive' : 'info',
      origin: '24h',
      badge: `LA BÀN 24H ${formatSigned(diff, diff % 1 === 0 ? 0 : 1)} đ`,
      text: `La bàn Rủi ro biến động ${formatSigned(diff, diff % 1 === 0 ? 0 : 1)} đ trong 24h${
        current.compassScore !== undefined ? ` (hiện ${current.compassScore}/100)` : ''
      }`,
      priority: 88 + Math.min(8, Math.abs(diff)),
    });
  }

  if (
    cp?.vnIndex !== undefined &&
    current.vnIndex !== undefined &&
    cp.vnIndex > 0 &&
    Math.abs(((current.vnIndex - cp.vnIndex) / cp.vnIndex) * 100) >= 0.5
  ) {
    const pct = round2(((current.vnIndex - cp.vnIndex) / cp.vnIndex) * 100);
    items.push({
      id: 'delta:vnindex-visit',
      category: 'macro_regime',
      tone: pct <= -1.2 ? 'warn' : pct >= 1.0 ? 'positive' : 'info',
      origin: 'since_last_visit',
      badge: `VN-INDEX ${formatSigned(pct, 2)}%`,
      text: `VN-Index biến động ${cp.vnIndex.toFixed(1)} → ${current.vnIndex.toFixed(1)} (${formatSigned(pct, 2)}% từ lần mở trước)`,
      priority: 78 + Math.min(10, Math.abs(pct) * 3),
    });
  } else if (
    !cp &&
    typeof sig?.delta24h.vnIndexChangePct === 'number' &&
    Math.abs(sig.delta24h.vnIndexChangePct) >= 0.8
  ) {
    const pct = sig.delta24h.vnIndexChangePct;
    items.push({
      id: 'delta:vnindex-24h',
      category: 'macro_regime',
      tone: pct <= -1.2 ? 'warn' : pct >= 1.0 ? 'positive' : 'info',
      origin: '24h',
      badge: `VN-INDEX 24H ${formatSigned(pct, 2)}%`,
      text: `VN-Index dịch chuyển ${formatSigned(pct, 2)}% trong 24h${
        current.vnIndex !== undefined ? ` (${current.vnIndex.toFixed(1)} điểm)` : ''
      }`,
      priority: 74,
    });
  }

  // 2. EVN Hydropower Newly Spilling Dams
  const visitNewDams = cp
    ? current.spillingDams.filter((d) => !cp.spillingDams.includes(d))
    : [];
  const ledgerNewDams = !cp ? (sig?.delta24h.newlySpillingDams ?? []) : [];
  const newlySpilling = [...new Set([...visitNewDams, ...ledgerNewDams])];

  if (newlySpilling.length > 0) {
    items.push({
      id: 'delta:dams-new',
      category: 'hydro_hazard',
      tone: 'critical',
      origin: visitNewDams.length > 0 ? 'since_last_visit' : '24h',
      badge: `EVN XẢ TRÀN +${newlySpilling.length}`,
      text: `Hồ thủy điện EVN mới mở cửa xả tràn: ${newlySpilling.slice(0, 3).join(', ')}`,
      priority: 97,
    });
  } else if (!cp && (current.spillingDams.length > 0 || (sig?.delta24h.spillingDamCount ?? 0) > 0)) {
    const count = Math.max(current.spillingDams.length, sig?.delta24h.spillingDamCount ?? 0);
    items.push({
      id: 'delta:dams-active',
      category: 'hydro_hazard',
      tone: 'warn',
      origin: '24h',
      badge: `EVN ${count} HỒ XẢ`,
      text: `${count} hồ thủy điện EVN đang vận hành xả tràn${
        current.spillingDams.length > 0 ? ` (${current.spillingDams.slice(0, 3).join(', ')})` : ''
      }`,
      priority: 82,
    });
  }

  // 3. Prediction Market Shifts (|delta24hPct ?? delta6hPct| >= 5)
  const rawShifts = sig?.predictionShifts ?? [];
  const significantShifts = rawShifts
    .map((s) => ({
      shift: s,
      delta: s.delta24hPct ?? s.delta6hPct ?? 0,
      windowLabel: s.delta24hPct !== undefined ? '24h' : '6h',
    }))
    .filter((entry) => Math.abs(entry.delta) >= 5)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  for (const { shift, delta, windowLabel } of significantShifts.slice(0, 2)) {
    const label = translateVi ? shift.titleVi || shift.title : shift.title;
    const venueLabel =
      shift.source === 'kalshi'
        ? 'Kalshi'
        : shift.source === 'polymarket'
          ? 'Polymarket'
          : shift.source === 'metaculus'
            ? 'Metaculus'
            : 'Manifold';
    items.push({
      id: `delta:pred:${shift.id}`,
      category: 'prediction_shift',
      tone: Math.abs(delta) >= 12 ? 'warn' : 'info',
      origin: '24h',
      badge: `${venueLabel.toUpperCase()} ${formatSigned(Math.round(delta))}%`,
      text: `${label} (${shift.currentProbPct}%, ${formatSigned(Math.round(delta))}% / ${windowLabel})`,
      ...(shift.url ? { url: shift.url } : {}),
      priority: 86 + Math.min(10, Math.abs(delta) * 0.4),
    });
  }

  if (significantShifts.length === 0 && input.predictions?.length) {
    const fallbackPred = input.predictions
      .filter((p) => typeof p.change24hPct === 'number' && Math.abs(p.change24hPct) >= 5)
      .sort((a, b) => Math.abs(b.change24hPct ?? 0) - Math.abs(a.change24hPct ?? 0))[0];
    if (fallbackPred && fallbackPred.change24hPct !== undefined) {
      const d = Math.round(fallbackPred.change24hPct);
      const label = translateVi ? fallbackPred.titleVi || fallbackPred.title : fallbackPred.title;
      items.push({
        id: `delta:poly-fallback:${fallbackPred.id}`,
        category: 'prediction_shift',
        tone: Math.abs(d) >= 12 ? 'warn' : 'info',
        origin: '24h',
        badge: `POLYMARKET ${formatSigned(d)}%`,
        text: `${label} (${fallbackPred.yesPercent}%, ${formatSigned(d)}% / 24h)`,
        url: fallbackPred.url,
        priority: 84,
      });
    }
  }

  // 4. IMF PortWatch Transit / Trade Anomalies
  const activeDisruption = input.portWatch?.disruptions.find(
    (d) => d.alertLevel === 'RED' || d.alertLevel === 'ORANGE',
  );
  const pwTradeDelta =
    sig?.delta24h.portWatchTradeDeltaPct ?? input.portWatch?.vnTradeNowcast?.tradeDeltaPct;
  if (activeDisruption) {
    items.push({
      id: `delta:pw-disruption:${activeDisruption.id}`,
      category: 'maritime_portwatch',
      tone: activeDisruption.alertLevel === 'RED' ? 'critical' : 'warn',
      origin: '24h',
      badge: `PORTWATCH ${activeDisruption.alertLevel}`,
      text: `Cảnh báo gián đoạn hàng hải IMF PortWatch: ${activeDisruption.eventName} (${activeDisruption.affectedPorts} cảng)`,
      priority: 90,
    });
  } else if (!cp && typeof pwTradeDelta === 'number' && Math.abs(pwTradeDelta) >= 6) {
    items.push({
      id: 'delta:pw-trade-24h',
      category: 'maritime_portwatch',
      tone: pwTradeDelta < 0 ? 'warn' : 'positive',
      origin: '24h',
      badge: `CẢNG VN ${formatSigned(pwTradeDelta, 1)}%`,
      text: `Sản lượng thông qua 10 cảng biển Việt Nam (IMF PortWatch) biến động ${formatSigned(pwTradeDelta, 1)}%`,
      priority: 79,
    });
  }

  // 5. Active / New CISA KEV Exploits
  const topKevItem = input.techCyber?.items.find(
    (i) => i.inCisaKev === true || i.id.startsWith('cisa-kev:'),
  );
  if (cp && current.kevCount > cp.kevCount) {
    const added = current.kevCount - cp.kevCount;
    items.push({
      id: 'delta:kev-visit',
      category: 'cyber_kev',
      tone: 'critical',
      origin: 'since_last_visit',
      badge: `CISA KEV +${added}`,
      text: `Phát hiện +${added} lỗ hổng CISA KEV đang bị khai thác thực tế từ lần mở trước${
        topKevItem?.cveId ? ` (${topKevItem.cveId})` : ''
      }`,
      ...(topKevItem?.url ? { url: topKevItem.url } : {}),
      ...(topKevItem?.cveId ? { cveId: topKevItem.cveId } : {}),
      priority: 93,
    });
  } else if (!cp && current.kevCount > 0) {
    items.push({
      id: 'delta:kev-24h',
      category: 'cyber_kev',
      tone: 'warn',
      origin: '24h',
      badge: `CISA KEV (${current.kevCount})`,
      text: `${current.kevCount} lỗ hổng CISA KEV đang hoạt động trên luồng an ninh mạng${
        topKevItem?.cveId ? ` · dẫn đầu ${topKevItem.cveId}` : ''
      }`,
      ...(topKevItem?.url ? { url: topKevItem.url } : {}),
      ...(topKevItem?.cveId ? { cveId: topKevItem.cveId } : {}),
      priority: 77,
    });
  }

  // 6. Emerging Multi-Outlet News Shocks
  const priorIds = new Set(cp?.topStoryIds ?? []);
  const emergingStories = (input.news ?? [])
    .filter((n) => {
      if (cp && priorIds.has(n.id)) return false;
      if (n.lifecycle === 'emerging') return true;
      return Boolean(cp && (n.corroborationCount ?? 1) >= 3);
    })
    .sort(
      (a, b) =>
        (b.corroborationCount ?? 1) * Math.max(1, b.velocityPerHour ?? 1) -
          (a.corroborationCount ?? 1) * Math.max(1, a.velocityPerHour ?? 1) ||
        b.publishedAt - a.publishedAt,
    );

  for (const story of emergingStories.slice(0, 2)) {
    const headline = translateVi ? story.titleVi || story.title : story.title;
    const outlets = story.corroborationCount ?? 1;
    const isVisitNew = Boolean(cp && !priorIds.has(story.id));
    items.push({
      id: `delta:news:${story.id}`,
      category: 'emerging_news',
      tone: outlets >= 5 ? 'critical' : 'warn',
      origin: isVisitNew ? 'since_last_visit' : '24h',
      badge: `MỚI NỔ · ${outlets} NGUỒN`,
      text: headline,
      url: story.url,
      priority: 91 + Math.min(6, outlets),
    });
  }

  return items.sort((a, b) => b.priority - a.priority).slice(0, 6);
}

// ============================================================================
// 72h Corridor & Physical Hazard Escalation Forecard
// ============================================================================

export type CorridorForecardId =
  | 'east-sea'
  | 'malacca'
  | 'taiwan'
  | 'hormuz'
  | 'red-sea'
  | 'vn-hydro-air';

export type CorridorTrajectory =
  | 'escalating'
  | 'elevated_watch'
  | 'de_escalating'
  | 'nominal';

export interface CorridorEvidenceNews {
  id: string;
  title: string;
  url: string;
  source: string;
  corroborationCount: number;
  velocityPerHour?: number;
  lifecycle?: NewsItem['lifecycle'];
}

export interface CorridorEscalationEntry {
  id: CorridorForecardId;
  nameVi: string;
  disruptionProb72hPct: number;
  bandLowPct: number;
  bandHighPct: number;
  trajectory: CorridorTrajectory;
  trajectoryLabelVi: string;
  driversVi: string[];
  vietnamImpactVi: string;
  affectedTickers: string[];
  evidenceNews: CorridorEvidenceNews[];
  transitDeltaPct?: number;
  capeRerouteDeltaPct?: number;
}

export interface CorridorEscalationForecard {
  generatedAt: number;
  horizonLabel: '72 giờ';
  corridors: CorridorEscalationEntry[];
  verification?: ForecastDomainAccuracy;
}

export interface BuildCorridorEscalationInput {
  now?: number;
  news?: readonly NewsItem[];
  portWatch?: PortWatchSnapshot | null;
  predictions?: readonly PredictionItem[];
  signalIntel?: WorkstationSignalSnapshot | null;
  geopolitics?: readonly GeoPointFeature[];
  earthquakes?: readonly GeoPointFeature[];
  natural?: readonly GeoPointFeature[];
  gpsOutages?: readonly GeoPointFeature[];
  vietnamEnv?: VietnamEnvSnapshot | null;
  cloudflareRadar?: CloudflareRadarSnapshot | null;
  forecastVerification?: ForecastVerificationSummary | null;
  translateVi?: boolean;
}

interface CorridorTheaterSpec {
  id: CorridorForecardId;
  nameVi: string;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
  newsRegex: RegExp;
  polyRegex: RegExp;
  disruptionCountries: ReadonlySet<string>;
  tickers: readonly string[];
  defaultVietnamImpactVi: string;
}

const CORRIDOR_SPECS: readonly CorridorTheaterSpec[] = [
  {
    id: 'east-sea',
    nameVi: 'Biển Đông · Luzon – Hoàng Sa – Trường Sa',
    minLat: 4,
    maxLat: 23,
    minLon: 105,
    maxLon: 123,
    newsRegex:
      /\b(biển đông|hoàng sa|trường sa|south china sea|spratly|paracel|scarborough|bãi cỏ mây|second thomas|luzon strait|eo biển luzon|vịnh bắc bộ|hải cảnh)\b/iu,
    polyRegex: /\b(south china sea|biển đông|spratly|paracel|scarborough|philippines.*china)\b/i,
    disruptionCountries: new Set(['VN', 'PH', 'CN', 'HK']),
    tickers: ['GMD', 'HAH', 'VSC', 'GAS', 'PVD'],
    defaultVietnamImpactVi:
      'Trục hàng hải xuất nhập khẩu số 1 Việt Nam, thềm lục địa dầu khí & cáp quang biển qua Luzon → rủi ro chậm lịch tàu Cái Mép – Hải Phòng, đội phí bảo hiểm tàu biển.',
  },
  {
    id: 'malacca',
    nameVi: 'Eo biển Malacca – Singapore',
    minLat: -1.5,
    maxLat: 7.5,
    minLon: 96,
    maxLon: 106.5,
    newsRegex:
      /\b(malacca|eo biển malacca|singapore strait|eo biển singapore|port klang|tanjung pelepas)\b/iu,
    polyRegex: /\b(malacca|singapore strait)\b/i,
    disruptionCountries: new Set(['SG', 'MY', 'ID']),
    tickers: ['PLX', 'BSR', 'GMD', 'HAH', 'VSC'],
    defaultVietnamImpactVi:
      'Cửa ngõ 25% hàng hải toàn cầu & nguồn xăng dầu thành phẩm nhập khẩu ASEAN về Việt Nam → nghẽn luồng đẩy tăng chi phí nhiên liệu đầu vào và cước feeder nội Á.',
  },
  {
    id: 'taiwan',
    nameVi: 'Eo biển Đài Loan',
    minLat: 20.5,
    maxLat: 27.5,
    minLon: 116,
    maxLon: 123.5,
    newsRegex:
      /\b(taiwan strait|eo biển đài loan|(?:china|pla|trung quốc)\b.*\b(?:taiwan|đài loan|blockad|phong tỏa|tập trận|quarantin)|tsmc.*(?:disrupt|halt|quake|typhoon))\b/iu,
    polyRegex:
      /\b(taiwan\s+strait|(?:china|pla)\b.*\b(?:taiwan|invad|blockad|quarantin)|(?:invad|blockad|quarantin|attack|strike)\b.*\b(?:taiwan|tsmc))\b/i,
    disruptionCountries: new Set(['TW']),
    tickers: ['GMD', 'HAH', 'VSC', 'HVN', 'VJC'],
    defaultVietnamImpactVi:
      'Tuyến tàu mẹ Đông Bắc Á & nguồn linh kiện bán dẫn cho chuỗi FDI miền Bắc Việt Nam → gián đoạn làm chậm linh kiện điện tử và buộc đổi đường bay Bắc Á.',
  },
  {
    id: 'hormuz',
    nameVi: 'Eo biển Hormuz – Vịnh Ba Tư',
    minLat: 22,
    maxLat: 31,
    minLon: 50,
    maxLon: 62,
    newsRegex:
      /\b(hormuz|eo biển hormuz|persian gulf|vịnh ba tư|iran\b.*\b(?:strait|blockad|tanker|attack|strike|missile|closure|phong tỏa|tấn công))\b/iu,
    polyRegex: /\b(hormuz|iran\b.*\b(?:strait|blockad|close|attack|israel|us\b))\b/i,
    disruptionCountries: new Set(['IR', 'AE', 'OM', 'QA', 'KW', 'SA', 'BH']),
    tickers: ['GAS', 'PVD', 'BSR', 'PLX'],
    defaultVietnamImpactVi:
      'Yết hầu 20% dầu mỏ & LNG thế giới → cú sốc giá Brent/LPG truyền dẫn trực tiếp sang biên lọc dầu BSR, giá khí GAS, giá bán lẻ xăng Petrolimex và CPI giao thông VN.',
  },
  {
    id: 'red-sea',
    nameVi: 'Biển Đỏ – Bab el-Mandeb – Suez',
    minLat: 10,
    maxLat: 32,
    minLon: 31,
    maxLon: 48,
    newsRegex:
      /\b(red sea|biển đỏ|bab el-mandeb|suez|kênh đào suez|houthi|vịnh aden|gulf of aden|mũi hảo vọng|cape of good hope)\b/iu,
    polyRegex: /\b(red sea|houthi|suez|bab el-mandeb|yemen)\b/i,
    disruptionCountries: new Set(['YE', 'EG', 'DJ', 'SA', 'ER']),
    tickers: ['HAH', 'GMD', 'VSC', 'PLX'],
    defaultVietnamImpactVi:
      'Tuyến xuất khẩu chủ lực Việt Nam – Châu Âu (dệt may, da giày, thủy sản, gỗ) → tàu vòng Mũi Hảo Vọng cộng thêm 10–14 ngày hải trình, neo cao giá cước container đường dài.',
  },
  {
    id: 'vn-hydro-air',
    nameVi: 'Thủy văn Hồ chứa EVN & Hàng không Nội địa VN',
    minLat: 8,
    maxLat: 23.6,
    minLon: 102,
    maxLon: 110.5,
    newsRegex:
      /\b(xả lũ|xả tràn|hồ thủy điện|hồ hòa bình|hồ sơn la|hồ tuyên quang|thác bà|trị an|bản vẽ|lũ sông hồng|ngập lụt|sân bay nội bài|tân sơn nhất|hoãn chuyến|sương mù.*sân bay)\b/iu,
    polyRegex: /\b(vietnam.*(?:flood|typhoon|grid|blackout))\b/i,
    disruptionCountries: new Set(['VN']),
    tickers: ['POW', 'REE', 'HVN', 'VJC'],
    defaultVietnamImpactVi:
      'Điều tiết xả lũ hồ chứa EVN dịch chuyển sản lượng phát điện (thủy điện REE vs nhiệt điện khí POW) & rủi ro ngập hạ du; thời tiết xấu IFR/LIFR gây trễ chuyến trục Nội Bài – Tân Sơn Nhất – Đà Nẵng (HVN, VJC).',
  },
];

const ESCALATION_WORDS_RE =
  /\b(attack|strike|missile|blockade|close|closure|disrupt|halt|typhoon|super typhoon|storm|jamming|hijack|cable cut|tấn công|phong tỏa|đóng cửa|bão|sóng cao|xả lũ|xả tràn|đứt cáp|va chạm|tập trận)\b/iu;
const DEESCALATION_WORDS_RE =
  /\b(ceasefire|truce|reopen|returns? to normal|resume|de-escalat|peace deal|ngừng bắn|mở lại|khôi phục|hạ nhiệt|bình thường trở lại)\b/iu;

export const TRAJECTORY_LABELS_VI: Record<CorridorTrajectory, string> = {
  escalating: 'ĐANG LEO THANG',
  elevated_watch: 'CẢNH GIÁC CAO',
  de_escalating: 'HẠ NHIỆT',
  nominal: 'ỔN ĐỊNH',
};

function pointInSpec(pt: { lat: number; lon: number }, spec: CorridorTheaterSpec, pad = 0): boolean {
  return (
    pt.lat >= spec.minLat - pad &&
    pt.lat <= spec.maxLat + pad &&
    pt.lon >= spec.minLon - pad &&
    pt.lon <= spec.maxLon + pad
  );
}

function isRealActiveGpsOutage(item: GeoPointFeature): boolean {
  if (
    item.category === 'bgp_watch' ||
    item.meta?.status === 'NOMINAL' ||
    item.severity === 'info'
  ) {
    return false;
  }
  return true;
}

function isActiveCyclone(f: GeoPointFeature): boolean {
  if (
    f.source === 'JMA Typhoon' ||
    f.source === 'JTWC' ||
    f.source === 'HKO' ||
    f.source === 'NOAA National Hurricane Center'
  ) {
    return true;
  }
  return (
    f.category === 'severeStorms' &&
    /\b(bão|typhoon|cyclone|hurricane|tropical storm)\b/i.test(`${f.title} ${f.subtitle ?? ''}`)
  );
}

/** PortWatch chokepoints that make up each corridor, for both the score and reading its outcome back later. */
export const CORRIDOR_PORTWATCH_IDS: Readonly<Record<string, readonly string[]>> = {
  malacca: ['chokepoint5'],
  taiwan: ['chokepoint11'],
  hormuz: ['chokepoint6'],
  'east-sea': ['chokepoint14', 'chokepoint27', 'chokepoint25'],
  'red-sea': ['chokepoint4', 'chokepoint1'],
};

function resolvePortWatchForTheater(
  id: CorridorForecardId,
  portWatch?: PortWatchSnapshot | null,
): { transitDeltaPct?: number; capeRerouteDeltaPct?: number } {
  if (!portWatch?.chokepoints?.length) return {};
  const byId = new Map<string, PortWatchChokepointStat>(
    portWatch.chokepoints.map((c) => [c.portId, c]),
  );

  const computeWeightedDelta = (stats: PortWatchChokepointStat[]): number | undefined => {
    const withBase = stats.filter(
      (s) =>
        typeof s.baseline30dTotal === 'number' &&
        s.baseline30dTotal > 0 &&
        typeof s.transitDeltaPct === 'number',
    );
    if (withBase.length > 0) {
      const avg7 = withBase.reduce((s, c) => s + c.avg7dTotal, 0);
      const base30 = withBase.reduce((s, c) => s + (c.baseline30dTotal ?? 0), 0);
      if (base30 > 0) return round1(((avg7 - base30) / base30) * 100);
    }
    const direct = stats.find((s) => typeof s.transitDeltaPct === 'number');
    return direct?.transitDeltaPct;
  };

  if (id === 'malacca') {
    const cp = byId.get('chokepoint5');
    return cp ? { transitDeltaPct: computeWeightedDelta([cp]) } : {};
  }
  if (id === 'taiwan') {
    const cp = byId.get('chokepoint11');
    return cp ? { transitDeltaPct: computeWeightedDelta([cp]) } : {};
  }
  if (id === 'hormuz') {
    const cp = byId.get('chokepoint6');
    return cp ? { transitDeltaPct: computeWeightedDelta([cp]) } : {};
  }
  if (id === 'east-sea') {
    const cps = (['chokepoint14', 'chokepoint27', 'chokepoint25'] as const)
      .map((k) => byId.get(k))
      .filter((x): x is PortWatchChokepointStat => Boolean(x));
    return cps.length > 0 ? { transitDeltaPct: computeWeightedDelta(cps) } : {};
  }
  if (id === 'red-sea') {
    const bab = byId.get('chokepoint4');
    const suez = byId.get('chokepoint1');
    const transitDeltaPct =
      bab?.transitDeltaPct !== undefined && suez?.transitDeltaPct !== undefined
        ? Math.min(bab.transitDeltaPct, suez.transitDeltaPct)
        : bab?.transitDeltaPct ?? suez?.transitDeltaPct;
    const cape = byId.get('chokepoint7');
    return {
      ...(transitDeltaPct !== undefined ? { transitDeltaPct } : {}),
      ...(cape?.transitDeltaPct !== undefined ? { capeRerouteDeltaPct: cape.transitDeltaPct } : {}),
    };
  }
  return {};
}

export function buildCorridorEscalationForecard(
  input: BuildCorridorEscalationInput,
): CorridorEscalationForecard {
  const now = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now();
  const translateVi = input.translateVi ?? true;
  const news = input.news ?? [];
  const geopolitics = input.geopolitics ?? [];
  const earthquakes = input.earthquakes ?? [];
  const natural = input.natural ?? [];
  const gpsOutages = (input.gpsOutages ?? []).filter(isRealActiveGpsOutage);

  const corridors: CorridorEscalationEntry[] = CORRIDOR_SPECS.map((spec) => {
    let rawScore = spec.id === 'vn-hydro-air' ? 6 : 8;
    let deEscalationPoints = 0;
    let hasMomentumTrigger = false;
    let sensorDomainCount = 0;
    const driversVi: string[] = [];

    // 1. News velocity & corroboration
    const matchedNews = news
      .filter((item) => {
        const text = `${item.title} ${item.titleVi ?? ''} ${item.matchedLocation ?? ''}`;
        if (spec.newsRegex.test(text)) return true;
        if (
          typeof item.matchedLat === 'number' &&
          typeof item.matchedLon === 'number' &&
          spec.id !== 'vn-hydro-air' &&
          pointInSpec({ lat: item.matchedLat, lon: item.matchedLon }, spec)
        ) {
          return ESCALATION_WORDS_RE.test(text);
        }
        return false;
      })
      .sort(
        (a, b) =>
          (b.corroborationCount ?? 1) * Math.max(1, b.velocityPerHour ?? 1) -
            (a.corroborationCount ?? 1) * Math.max(1, a.velocityPerHour ?? 1) ||
          b.publishedAt - a.publishedAt,
      );

    if (matchedNews.length > 0) {
      sensorDomainCount += 1;
      let newsBoost = 0;
      let deEscStories = 0;
      for (const story of matchedNews.slice(0, 4)) {
        const text = `${story.title} ${story.titleVi ?? ''}`;
        const outlets = story.corroborationCount ?? 1;
        const vel = story.velocityPerHour ?? 0;
        if (DEESCALATION_WORDS_RE.test(text) && !ESCALATION_WORDS_RE.test(text)) {
          deEscStories += 1;
          deEscalationPoints += 4 + Math.min(4, outlets);
          continue;
        }
        const lifecycleBonus =
          story.lifecycle === 'emerging'
            ? 9
            : story.lifecycle === 'accelerating'
              ? 6
              : 2;
        if (story.lifecycle === 'emerging' || story.lifecycle === 'accelerating') {
          hasMomentumTrigger = true;
        }
        const velocityBonus = vel >= 6 ? 5 : vel >= 2.5 ? 3 : 0;
        const outletBonus = Math.min(8, Math.max(0, outlets - 1) * 2);
        newsBoost += lifecycleBonus + velocityBonus + outletBonus;
      }
      const cappedNewsBoost = Math.min(26, newsBoost);
      rawScore += cappedNewsBoost - Math.min(8, deEscStories * 4);
      if (cappedNewsBoost >= 6) {
        const top = matchedNews[0]!;
        driversVi.push(
          `Xung lượng tin tức: ${matchedNews.length} cụm bài (cao nhất ${top.corroborationCount ?? 1} nguồn${
            top.velocityPerHour ? ` · ${round1(top.velocityPerHour)}/h` : ''
          })`,
        );
      }
    }

    // 2. IMF PortWatch transit drops, Cape rerouting & active RED/ORANGE disruptions
    const pw = resolvePortWatchForTheater(spec.id, input.portWatch);
    let pwBoost = 0;
    if (typeof pw.transitDeltaPct === 'number') {
      if (pw.transitDeltaPct < -5) {
        const drop = clamp(Math.round(Math.abs(pw.transitDeltaPct) * 0.75), 4, 22);
        pwBoost += drop;
        driversVi.push(`IMF PortWatch lưu lượng tàu ${formatSigned(pw.transitDeltaPct, 1)}% so với nền 30N`);
      } else if (pw.transitDeltaPct > 6) {
        deEscalationPoints += 4;
      }
    }
    if (spec.id === 'red-sea' && typeof pw.capeRerouteDeltaPct === 'number' && pw.capeRerouteDeltaPct > 10) {
      const reroute = clamp(Math.round(pw.capeRerouteDeltaPct * 0.35), 3, 10);
      pwBoost += reroute;
      driversVi.push(`Tàu vòng Mũi Hảo Vọng ${formatSigned(pw.capeRerouteDeltaPct, 1)}%`);
    }
    const matchingDisruptions = (input.portWatch?.disruptions ?? []).filter((d) => {
      if (d.alertLevel !== 'RED' && d.alertLevel !== 'ORANGE') return false;
      if (d.country && spec.disruptionCountries.has(d.country.toUpperCase())) return true;
      return spec.newsRegex.test(d.eventName);
    });
    for (const dis of matchingDisruptions.slice(0, 2)) {
      pwBoost += dis.alertLevel === 'RED' ? 14 : 8;
      if (dis.alertLevel === 'RED') hasMomentumTrigger = true;
      driversVi.push(`PortWatch ${dis.alertLevel}: ${dis.eventName}`);
    }
    if (pwBoost > 0) {
      sensorDomainCount += 1;
      rawScore += Math.min(28, pwBoost);
    }

    // 3. GDELT conflict density & Polymarket/Kalshi corridor contracts
    let conflictCount = 0;
    let highConflictCount = 0;
    for (const g of geopolitics) {
      if (pointInSpec(g, spec, 1.0)) {
        conflictCount += 1;
        if (g.severity === 'critical' || g.severity === 'high') highConflictCount += 1;
      }
    }
    if (conflictCount > 0) {
      sensorDomainCount += 1;
      const gdeltBoost = Math.min(18, conflictCount * 4 + highConflictCount * 5);
      rawScore += gdeltBoost;
      driversVi.push(`GDELT ghi nhận ${conflictCount} điểm xung đột (${highConflictCount} mức cao)`);
    }

    let bestPoly: PredictionItem | undefined;
    for (const p of input.predictions ?? []) {
      if (spec.polyRegex.test(`${p.title} ${p.outcomeLabel ?? ''}`)) {
        if (!bestPoly || p.volumeUsd > bestPoly.volumeUsd) {
          bestPoly = p;
        }
      }
    }
    const matchingShift = (input.signalIntel?.predictionShifts ?? []).find((s) =>
      spec.polyRegex.test(s.title),
    );
    if (bestPoly || matchingShift) {
      sensorDomainCount += 1;
      if (bestPoly) {
        const inverted = /\b(?:returns?\s+to\s+normal|reopen|ceasefire|peace\s+deal)\b/i.test(
          bestPoly.title,
        );
        const riskPct = inverted ? 100 - bestPoly.yesPercent : bestPoly.yesPercent;
        const levelBoost = riskPct >= 60 ? 22 : riskPct >= 35 ? 14 : riskPct >= 18 ? 7 : 0;
        rawScore += levelBoost;
        const shiftDelta =
          matchingShift?.delta24hPct ??
          matchingShift?.delta6hPct ??
          (inverted && bestPoly.change24hPct !== undefined
            ? -bestPoly.change24hPct
            : bestPoly.change24hPct);
        if (typeof shiftDelta === 'number') {
          if (shiftDelta >= 6) {
            rawScore += Math.min(10, Math.round(shiftDelta * 0.7));
            hasMomentumTrigger = true;
          } else if (shiftDelta <= -6) {
            rawScore -= Math.min(6, Math.round(Math.abs(shiftDelta) * 0.5));
            deEscalationPoints += 6;
          }
        }
        driversVi.push(
          `Sàn dự báo định giá ${riskPct}% rủi ro${
            typeof shiftDelta === 'number' && Math.abs(shiftDelta) >= 3
              ? ` (${formatSigned(Math.round(shiftDelta))}% / 24h)`
              : ''
          }`,
        );
      } else if (matchingShift) {
        const delta = matchingShift.delta24hPct ?? matchingShift.delta6hPct ?? 0;
        rawScore += matchingShift.currentProbPct >= 40 ? 12 : 6;
        if (delta >= 6) {
          rawScore += 7;
          hasMomentumTrigger = true;
        } else if (delta <= -6) {
          deEscalationPoints += 6;
        }
        driversVi.push(
          `Sàn dự báo ${matchingShift.currentProbPct}% (${formatSigned(Math.round(delta))}%)`,
        );
      }
    }

    // 4. Physical Hazards: WPAC typhoons, earthquakes, EVN spilling dams, VN airport METARs, GPS jamming, IODA/Cloudflare
    let hazardBoost = 0;
    let hasActiveCyclone = false;
    for (const nat of natural) {
      if (isActiveCyclone(nat) && pointInSpec(nat, spec, 2.5)) {
        hasActiveCyclone = true;
        hasMomentumTrigger = true;
        hazardBoost += nat.severity === 'critical' ? 24 : 16;
        driversVi.push(`Bão hoạt động (${nat.source}): ${nat.title}`);
        break;
      }
    }

    for (const eq of earthquakes) {
      const mag = eq.magnitude ?? Number(eq.meta?.magnitude ?? 0);
      const tsunami = Boolean(eq.meta?.tsunami);
      if (pointInSpec(eq, spec, 1.5) && (mag >= 5.2 || tsunami)) {
        hazardBoost += tsunami ? 22 : mag >= 6.2 ? 16 : 10;
        if (tsunami || mag >= 6.2) hasMomentumTrigger = true;
        driversVi.push(
          `Động đất USGS M${mag.toFixed(1)}${tsunami ? ' (cảnh báo sóng thần)' : ''}`,
        );
        break;
      }
    }

    const corridorGpsCount = gpsOutages.filter((g) => pointInSpec(g, spec, 1.5)).length;
    if (corridorGpsCount > 0) {
      hazardBoost += Math.min(14, 7 + corridorGpsCount * 3);
      driversVi.push(`Nhiễu GPS/GNSS hoạt động (${corridorGpsCount} vùng ADS-B)`);
    }

    if (spec.id === 'vn-hydro-air') {
      const spilling = (input.vietnamEnv?.reservoirs ?? []).filter(
        (d) => d.isSpilling || (d.spillwayDischargeM3s ?? 0) > 0,
      );
      if (spilling.length > 0) {
        const totalQxt = spilling.reduce((s, d) => s + (d.spillwayDischargeM3s ?? 0), 0);
        const damBoost = Math.min(26, 10 + (spilling.length - 1) * 6 + (totalQxt >= 2000 ? 6 : 0));
        hazardBoost += damBoost;
        if (
          (input.signalIntel?.delta24h.newlySpillingDams.length ?? 0) > 0 ||
          totalQxt >= 1500 ||
          spilling.length >= 2
        ) {
          hasMomentumTrigger = true;
        }
        driversVi.push(
          `${spilling.length} hồ thủy điện EVN xả tràn (${spilling
            .slice(0, 3)
            .map((d) => d.name)
            .join(', ')}${totalQxt > 0 ? ` · tổng Qxt ${Math.round(totalQxt)} m³/s` : ''})`,
        );
      }

      const degradedAirports = (input.vietnamEnv?.airports ?? []).filter(
        (a) => a.flightCategory === 'IFR' || a.flightCategory === 'LIFR',
      );
      if (degradedAirports.length > 0) {
        const lifrCount = degradedAirports.filter((a) => a.flightCategory === 'LIFR').length;
        const ifrCount = degradedAirports.length - lifrCount;
        hazardBoost += Math.min(24, lifrCount * 14 + ifrCount * 8);
        if (lifrCount > 0) hasMomentumTrigger = true;
        driversVi.push(
          `METAR trần mây/tầm nhìn thấp: ${degradedAirports
            .map((a) => `${a.icaoId} (${a.flightCategory})`)
            .join(', ')}`,
        );
      }

      const stormAlerts = input.vietnamEnv?.alerts ?? [];
      if (stormAlerts.length > 0) {
        hazardBoost += Math.min(12, stormAlerts.length * 6);
        driversVi.push(`${stormAlerts.length} cảnh báo khí tượng thủy văn NCHMF`);
      }
    }

    if (spec.id === 'east-sea' || spec.id === 'vn-hydro-air') {
      const cfOutages = (input.cloudflareRadar?.outages ?? []).filter(
        (o) =>
          o.ongoing &&
          o.isVietnamOrAsean &&
          (spec.id === 'east-sea' ? o.cause === 'CABLE_CUT' : true),
      );
      const iodaEvents =
        spec.id === 'vn-hydro-air' ? (input.cloudflareRadar?.iodaVn?.events.length ?? 0) : 0;
      if (cfOutages.length > 0 || iodaEvents > 0) {
        hazardBoost += cfOutages.some((o) => o.cause === 'CABLE_CUT') ? 14 : 9;
        driversVi.push(
          cfOutages.length > 0
            ? `Sự cố hạ tầng mạng/cáp quang (${cfOutages[0]!.causeLabelVi})`
            : `CAIDA IODA VN ghi nhận ${iodaEvents} sự kiện suy giảm kết nối`,
        );
      }
    }

    if (hazardBoost > 0) {
      sensorDomainCount += 1;
      rawScore += Math.min(42, hazardBoost);
    }

    const disruptionProb72hPct = clamp(Math.round(rawScore), 2, 96);
    const halfSpread =
      disruptionProb72hPct < 15
        ? 4
        : sensorDomainCount >= 3
          ? 6
          : sensorDomainCount === 2
            ? 8
            : 10;
    const bandLowPct = clamp(disruptionProb72hPct - halfSpread, 1, disruptionProb72hPct);
    const bandHighPct = clamp(disruptionProb72hPct + halfSpread, disruptionProb72hPct, 99);

    let trajectory: CorridorTrajectory;
    if (deEscalationPoints >= 6 && !hasActiveCyclone && disruptionProb72hPct < 60) {
      trajectory = 'de_escalating';
    } else if (disruptionProb72hPct >= 55 || (disruptionProb72hPct >= 32 && hasMomentumTrigger)) {
      trajectory = 'escalating';
    } else if (disruptionProb72hPct >= 25) {
      trajectory = 'elevated_watch';
    } else {
      trajectory = 'nominal';
    }

    let vietnamImpactVi = spec.defaultVietnamImpactVi;
    if (spec.id === 'east-sea' && hasActiveCyclone) {
      vietnamImpactVi =
        'Bão hoạt động trực tiếp trên Biển Đông gây sóng lớn, buộc tàu container tuyến Cái Mép – Hải Phòng đổi hướng, gián đoạn dịch vụ giàn khoan (PVD, GAS) và tiềm ẩn rủi ro tuyến cáp quang biển.';
    }

    const evidenceNews: CorridorEvidenceNews[] = matchedNews.slice(0, 2).map((n) => ({
      id: n.id,
      title: translateVi ? n.titleVi || n.title : n.title,
      url: n.url,
      source: n.source,
      corroborationCount: n.corroborationCount ?? 1,
      ...(n.velocityPerHour !== undefined ? { velocityPerHour: round1(n.velocityPerHour) } : {}),
      ...(n.lifecycle ? { lifecycle: n.lifecycle } : {}),
    }));

    return {
      id: spec.id,
      nameVi: spec.nameVi,
      disruptionProb72hPct,
      bandLowPct,
      bandHighPct,
      trajectory,
      trajectoryLabelVi: TRAJECTORY_LABELS_VI[trajectory],
      driversVi:
        driversVi.length > 0
          ? driversVi.slice(0, 3)
          : ['Lưu thông hàng hải, thời tiết và luồng tin tức trong ngưỡng bình thường'],
      vietnamImpactVi,
      affectedTickers: [...spec.tickers],
      evidenceNews,
      ...(pw.transitDeltaPct !== undefined ? { transitDeltaPct: pw.transitDeltaPct } : {}),
      ...(pw.capeRerouteDeltaPct !== undefined
        ? { capeRerouteDeltaPct: pw.capeRerouteDeltaPct }
        : {}),
    };
  });

  corridors.sort((a, b) => b.disruptionProb72hPct - a.disruptionProb72hPct);

  const verification = input.forecastVerification?.byDomain?.corridor_72h;

  return {
    generatedAt: now,
    horizonLabel: '72 giờ',
    corridors,
    ...(verification ? { verification } : {}),
  };
}
