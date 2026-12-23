import type {
  InvestmentCompassReport,
  InvestmentStance,
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  SbvBandPosture,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from './types';
import { evaluateInvestmentCompass } from './macro-health';
import { VN_CPI_TARGET_PCT } from './macro/calibration';
import { normalCdf } from './macro/core';
import { buildVietnamMacroBridgeForecard } from './macro/vietnam-bridge-nowcast';

export type WhatIfCorridorId = 'none' | 'hormuz' | 'east_sea' | 'red_sea' | 'malacca';

export interface WhatIfStressInputs {
  brentPriceUsd: number;
  corridorId: WhatIfCorridorId;
  corridorDropPct: number;
  usdVndShiftPct: number;
  rateDeltaBps: number;
  evnNorthDrought: boolean;
}

export interface WhatIfPreset {
  id: string;
  label: string;
  summary: string;
  apply: (defaults: WhatIfStressInputs) => WhatIfStressInputs;
}

export interface WhatIfSectorImpactGroup {
  sectorLabel: string;
  rationale: string;
  tickers: string[];
}

export interface WhatIfStressResult {
  isStressed: boolean;
  brentBaselineUsd: number;
  brentStressedUsd: number;
  ron95BaselineVnd: number;
  ron95StressedVnd: number;
  ron95DeltaVnd: number;
  usdVndBaseline: number;
  usdVndStressed: number;
  sbvCeilingVnd?: number;
  sbvBandUtilizationBaselinePct?: number;
  sbvBandUtilizationStressedPct?: number;
  sbvStressedPosture?: SbvBandPosture;
  cpiBaselinePct?: number;
  cpiStressedPct?: number;
  cpiDeltaPp: number;
  cpiProbAboveTargetBaselinePct?: number;
  cpiProbAboveTargetStressedPct?: number;
  gdpBaselinePct?: number;
  gdpStressedPct?: number;
  gdpDeltaPp: number;
  exportMomentumBaselinePct?: number;
  exportMomentumStressedPct?: number;
  compassScoreBaseline?: number;
  compassScoreStressed?: number;
  compassScoreDelta?: number;
  compassStanceBaseline?: InvestmentStance;
  compassStanceStressed?: InvestmentStance;
  compassStanceLabelStressed?: string;
  beneficiaries: WhatIfSectorImpactGroup[];
  vulnerable: WhatIfSectorImpactGroup[];
}

export interface WhatIfSimulationContext {
  now?: number;
  markets: MarketSnapshot;
  portWatch?: PortWatchSnapshot | null;
  vietnamEnv?: VietnamEnvSnapshot | null;
  news?: readonly NewsItem[];
  signalIntel?: WorkstationSignalSnapshot | null;
  predictions?: readonly PredictionItem[];
  precomputedBaselineCompass?: InvestmentCompassReport | null;
}

const CORRIDOR_META: Record<
  WhatIfCorridorId,
  {
    label: string;
    freightCpiWeightPp: number;
    vnPortDragFactor: number;
    fuelFreightVndPer50Pct: number;
  }
> = {
  none: { label: 'Bình thường', freightCpiWeightPp: 0, vnPortDragFactor: 0, fuelFreightVndPer50Pct: 0 },
  hormuz: {
    label: 'Eo biển Hormuz (Dầu & LNG)',
    freightCpiWeightPp: 0.28,
    vnPortDragFactor: 0.22,
    fuelFreightVndPer50Pct: 680,
  },
  east_sea: {
    label: 'Biển Đông (Huyết mạch XNK VN)',
    freightCpiWeightPp: 0.32,
    vnPortDragFactor: 0.52,
    fuelFreightVndPer50Pct: 520,
  },
  red_sea: {
    label: 'Biển Đỏ / Suez (Tuyến Âu - Mỹ)',
    freightCpiWeightPp: 0.22,
    vnPortDragFactor: 0.30,
    fuelFreightVndPer50Pct: 380,
  },
  malacca: {
    label: 'Eo biển Malacca (Trung chuyển Á - Âu)',
    freightCpiWeightPp: 0.30,
    vnPortDragFactor: 0.45,
    fuelFreightVndPer50Pct: 580,
  },
};

export const WHAT_IF_CORRIDOR_OPTIONS: ReadonlyArray<{ id: WhatIfCorridorId; label: string }> = [
  { id: 'none', label: 'Không gián đoạn' },
  { id: 'hormuz', label: 'Eo biển Hormuz' },
  { id: 'east_sea', label: 'Biển Đông' },
  { id: 'red_sea', label: 'Biển Đỏ / Suez' },
  { id: 'malacca', label: 'Eo biển Malacca' },
];

export const WHAT_IF_PRESETS: readonly WhatIfPreset[] = [
  {
    id: 'baseline',
    label: 'Thực tế hiện tại',
    summary: 'Không áp cú sốc ngoại sinh',
    apply: (d) => ({ ...d }),
  },
  {
    id: 'hormuz_oil_shock',
    label: 'Phong tỏa Hormuz · Brent $108',
    summary: 'Dầu Brent lên $108/thùng, Hormuz nghẽn 55%, USD/VND +1.5%, lãi suất +25bps',
    apply: () => ({
      brentPriceUsd: 108,
      corridorId: 'hormuz',
      corridorDropPct: 55,
      usdVndShiftPct: 1.5,
      rateDeltaBps: 25,
      evnNorthDrought: false,
    }),
  },
  {
    id: 'fx_rate_squeeze',
    label: 'Áp lực Tỷ giá & Lãi suất (+75bps)',
    summary: 'USD/VND +2.4% áp sát trần NHNN +5%, lãi suất liên ngân hàng/Fed +75bps',
    apply: (d) => ({
      ...d,
      usdVndShiftPct: 2.4,
      rateDeltaBps: 75,
    }),
  },
  {
    id: 'east_sea_disruption',
    label: 'Gián đoạn Biển Đông (-45% tàu)',
    summary: 'Lưu lượng hàng hải Biển Đông sụt 45%, cước vận tải leo thang, USD/VND +1.2%',
    apply: (d) => ({
      ...d,
      brentPriceUsd: Math.max(d.brentPriceUsd, 86),
      corridorId: 'east_sea',
      corridorDropPct: 45,
      usdVndShiftPct: 1.2,
      rateDeltaBps: 25,
    }),
  },
  {
    id: 'el_nino_drought',
    label: 'Khô hạn Thủy điện Miền Bắc',
    summary: 'Hồ thủy điện EVN về sát mực nước chết (<20%), huy động nhiệt điện than/khí giá cao',
    apply: (d) => ({
      ...d,
      brentPriceUsd: Math.max(d.brentPriceUsd, 85),
      evnNorthDrought: true,
    }),
  },
  {
    id: 'soft_landing_easing',
    label: 'Hạ cánh mềm · Cắt giảm lãi suất',
    summary: 'Dầu hạ nhiệt về $66, tỷ giá dịu -1.0%, lãi suất giảm -50bps hỗ trợ định giá',
    apply: () => ({
      brentPriceUsd: 66,
      corridorId: 'none',
      corridorDropPct: 0,
      usdVndShiftPct: -1.0,
      rateDeltaBps: -50,
      evnNorthDrought: false,
    }),
  },
];

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function round2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Number(v.toFixed(2));
  return Object.is(r, -0) ? 0 : r;
}

function round1(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Number(v.toFixed(1));
  return Object.is(r, -0) ? 0 : r;
}

function resolveBaselineBrent(markets: MarketSnapshot, fallback = 75): number {
  const brent = markets.quotes.find((q) => q.symbol === 'Brent Crude');
  if (brent && Number.isFinite(brent.price) && brent.price > 15) return Math.round(brent.price);
  const wti = markets.quotes.find((q) => q.symbol === 'WTI Crude');
  if (wti && Number.isFinite(wti.price) && wti.price > 15) return Math.round(wti.price + 3.5);
  return fallback;
}

function resolveBaselineRon95(markets: MarketSnapshot, fallback = 20_600): number {
  const ron95 =
    markets.vnFuel?.find((f) => /^RON95/i.test(f.code) || /RON\s*95/i.test(f.name)) ??
    markets.vnFuel?.[0];
  if (ron95 && Number.isFinite(ron95.zone1Vnd) && ron95.zone1Vnd > 10_000) {
    return Math.round(ron95.zone1Vnd);
  }
  return fallback;
}

function resolveBaselineUsdVnd(markets: MarketSnapshot, fallback = 26_150): number {
  const vcb = markets.vnMacroPulse?.vcbSellUsdVnd ?? markets.vnSbvFxBand?.effectiveRateVnd;
  if (typeof vcb === 'number' && Number.isFinite(vcb) && vcb > 18_000) return Math.round(vcb);
  const quote = markets.quotes.find((q) => q.symbol === 'USD/VND')?.price;
  if (typeof quote === 'number' && Number.isFinite(quote) && quote > 18_000) return Math.round(quote);
  return fallback;
}

/** Baselines with no market figure behind them, so the UI can say the number is a placeholder. */
export function findDefaultedBaselines(markets: MarketSnapshot): string[] {
  return [
    ...(Number.isNaN(resolveBaselineBrent(markets, Number.NaN)) ? ['Brent'] : []),
    ...(Number.isNaN(resolveBaselineRon95(markets, Number.NaN)) ? ['RON95'] : []),
    ...(Number.isNaN(resolveBaselineUsdVnd(markets, Number.NaN)) ? ['USD/VND'] : []),
  ];
}

export function buildDefaultWhatIfInputs(markets: MarketSnapshot): WhatIfStressInputs {
  return {
    brentPriceUsd: resolveBaselineBrent(markets),
    corridorId: 'none',
    corridorDropPct: 0,
    usdVndShiftPct: 0,
    rateDeltaBps: 0,
    evnNorthDrought: false,
  };
}

function classifySbvBandPosture(utilizationPct: number): SbvBandPosture {
  if (utilizationPct >= 97) return 'at_ceiling';
  if (utilizationPct >= 85) return 'intervention_zone';
  if (utilizationPct >= 60) return 'watch';
  return 'comfortable';
}

function selectImpactedSectorsAndTickers(params: {
  brentPctChange: number;
  corridorId: WhatIfCorridorId;
  corridorDropPct: number;
  usdVndShiftPct: number;
  rateDeltaBps: number;
  evnNorthDrought: boolean;
  sbvUtilStressedPct?: number;
}): {
  beneficiaries: WhatIfSectorImpactGroup[];
  vulnerable: WhatIfSectorImpactGroup[];
} {
  const beneficiaries: WhatIfSectorImpactGroup[] = [];
  const vulnerable: WhatIfSectorImpactGroup[] = [];

  if (params.brentPctChange >= 12) {
    beneficiaries.push({
      sectorLabel: 'Dầu khí Thượng & Trung nguồn',
      rationale: `Dầu Brent +${params.brentPctChange.toFixed(0)}% kéo biên crack-spread, giá thuê giàn & cước vận tải dầu khí`,
      tickers: ['GAS', 'PVS', 'PVD', 'BSR', 'PVT', 'PLX'],
    });
    vulnerable.push({
      sectorLabel: 'Hàng không, Vận tải & Nhựa - Hóa chất đầu vào dầu',
      rationale: 'Chi phí Jet A-1, nhiên liệu diesel & hạt nhựa đầu vào đội giá mạnh',
      tickers: ['HVN', 'VJC', 'BMP', 'NTP', 'AAA'],
    });
  } else if (params.brentPctChange <= -10) {
    beneficiaries.push({
      sectorLabel: 'Hàng không, Tiêu dùng & Vật liệu nhựa',
      rationale: 'Hạ nhiệt chi phí nhiên liệu & vận tải giúp mở rộng biên lợi nhuận gộp',
      tickers: ['HVN', 'VJC', 'MWG', 'BMP', 'PNJ'],
    });
    vulnerable.push({
      sectorLabel: 'Dầu khí Thượng nguồn',
      rationale: 'Giá dầu thô hạ nhiệt thu hẹp kỳ vọng biên khai thác ngắn hạn',
      tickers: ['PVD', 'BSR', 'OIL'],
    });
  }

  if (params.corridorId !== 'none' && params.corridorDropPct >= 20) {
    if (params.corridorId === 'red_sea' || params.corridorId === 'hormuz') {
      beneficiaries.push({
        sectorLabel: 'Vận tải Biển & Tàu Dầu (Cước neo cao)',
        rationale: 'Vòng tránh tuyến dài ngày siết cung vỏ tàu, đẩy giá cước spot container & tanker',
        tickers: ['HAH', 'PVT', 'VOS', 'GMD', 'VSC'],
      });
    } else {
      vulnerable.push({
        sectorLabel: 'Cảng biển & Chuỗi Xuất khẩu Thủy sản - Dệt may',
        rationale: 'Tắc nghẽn tuyến Biển Đông/Malacca làm chậm vòng quay container và đội phí bảo hiểm tàu',
        tickers: ['VHC', 'ANV', 'TNG', 'MSH', 'GIL', 'GMD'],
      });
    }
  }

  if (params.usdVndShiftPct >= 1.2 || (params.sbvUtilStressedPct !== undefined && params.sbvUtilStressedPct >= 85)) {
    beneficiaries.push({
      sectorLabel: 'Xuất khẩu Thu USD Ròng (CNTT & Thủy sản)',
      rationale: 'Doanh thu ngoại tệ USD quy đổi VND hưởng lợi trực tiếp khi tỷ giá tăng',
      tickers: ['FPT', 'CMG', 'VHC', 'FMC', 'MPC'],
    });
    vulnerable.push({
      sectorLabel: 'Doanh nghiệp Nợ vay USD cao & Nhập khẩu nguyên liệu',
      rationale: 'Lỗ chênh lệch tỷ giá đánh giá lại cuối kỳ và áp lực NHNN hút tín phiếu',
      tickers: ['HVN', 'POW', 'PGV', 'HPG', 'HSG'],
    });
  }

  if (params.evnNorthDrought) {
    beneficiaries.push({
      sectorLabel: 'Nhiệt điện Khí & Than (Huy động bù công suất nền)',
      rationale: 'Thủy điện miền Bắc thiếu nước buộc A0/NSMO tăng huy động nhiệt điện khí & than',
      tickers: ['POW', 'NT2', 'QTP', 'PPC', 'PVG'],
    });
    vulnerable.push({
      sectorLabel: 'Thủy điện Thượng nguồn & Khu công nghiệp Miền Bắc',
      rationale: 'Sản lượng phát thủy điện sụt giảm và rủi ro tiết giảm phụ tải giờ cao điểm',
      tickers: ['REE', 'PC1', 'HDG', 'VSH', 'KBC'],
    });
  }

  if (params.rateDeltaBps >= 50) {
    beneficiaries.push({
      sectorLabel: 'Bảo hiểm & Doanh nghiệp Tiền mặt Ròng lớn',
      rationale: 'Lợi suất trái phiếu và tiền gửi kỳ hạn tăng nâng thu nhập tài chính thuần',
      tickers: ['BVH', 'BMI', 'MIG', 'SAB', 'VNM'],
    });
    vulnerable.push({
      sectorLabel: 'Chứng khoán & Bất động sản Đòn bẩy cao',
      rationale: 'Chi phí vốn margin và lãi vay trái phiếu/tín dụng tăng thu hẹp hệ số định giá P/E',
      tickers: ['SSI', 'VND', 'VCI', 'NVL', 'DIG', 'DXG'],
    });
  } else if (params.rateDeltaBps <= -35 && params.usdVndShiftPct <= 0) {
    beneficiaries.push({
      sectorLabel: 'Ngân hàng, Chứng khoán & Công nghệ Tăng trưởng',
      rationale: 'Mặt bằng lãi suất và tỷ giá hạ nhiệt kích hoạt dòng tiền nội & mở rộng P/E',
      tickers: ['VCB', 'TCB', 'MBB', 'SSI', 'FPT', 'HPG'],
    });
  }

  if (beneficiaries.length === 0) {
    beneficiaries.push({
      sectorLabel: 'Đầu ngành Nội địa & Hạ tầng Số (Trạng thái cơ sở)',
      rationale: 'Môi trường vĩ mô ổn định, ưu tiên cổ phiếu tăng trưởng lợi nhuận cốt lõi và cổ tức tiền mặt',
      tickers: ['FPT', 'VCB', 'ACB', 'HPG', 'GMD'],
    });
  }
  if (vulnerable.length === 0) {
    vulnerable.push({
      sectorLabel: 'Nhóm Đòn bẩy Tài chính Cao (Theo dõi quản trị rủi ro)',
      rationale: 'Theo dõi sát kỳ đáo hạn trái phiếu và biên độ tỷ giá trung tâm NHNN',
      tickers: ['NVL', 'DXG', 'HVN'],
    });
  }

  return {
    beneficiaries: beneficiaries.slice(0, 3),
    vulnerable: vulnerable.slice(0, 3),
  };
}

export function runWhatIfMacroStressSimulation(
  inputs: WhatIfStressInputs,
  ctx: WhatIfSimulationContext,
): WhatIfStressResult {
  const now = ctx.now ?? Date.now();
  const baseMarkets = ctx.markets;
  const brentBaselineUsd = resolveBaselineBrent(baseMarkets);
  const ron95BaselineVnd = resolveBaselineRon95(baseMarkets);
  const usdVndBaseline = resolveBaselineUsdVnd(baseMarkets);

  const brentStressedUsd = clamp(Math.round(inputs.brentPriceUsd), 40, 180);
  const corridorDropPct = inputs.corridorId === 'none' ? 0 : clamp(inputs.corridorDropPct, 0, 90);
  const usdVndShiftPct = clamp(inputs.usdVndShiftPct, -5, 8);
  const rateDeltaBps = clamp(inputs.rateDeltaBps, -200, 300);
  const evnNorthDrought = Boolean(inputs.evnNorthDrought);

  const isStressed =
    Math.abs(brentStressedUsd - brentBaselineUsd) >= 1 ||
    corridorDropPct > 0 ||
    Math.abs(usdVndShiftPct) >= 0.05 ||
    Math.abs(rateDeltaBps) >= 5 ||
    evnNorthDrought;

  const brentPctChange = ((brentStressedUsd - brentBaselineUsd) / Math.max(20, brentBaselineUsd)) * 100;
  const usdVndStressed = Math.round(usdVndBaseline * (1 + usdVndShiftPct / 100));
  const corridorSpec = CORRIDOR_META[inputs.corridorId] ?? CORRIDOR_META.none;

  // Vietnam MOIT-MOF retail RON95 base price pass-through (~58% CIF oil + FX share + freight insurance surcharge)
  const rawRon95Delta =
    isStressed
      ? Math.round(
          ron95BaselineVnd * (0.58 * (brentPctChange / 100) + 0.58 * (usdVndShiftPct / 100)) +
            (corridorDropPct / 50) * corridorSpec.fuelFreightVndPer50Pct,
        )
      : 0;
  const ron95StressedVnd = Math.max(12_000, ron95BaselineVnd + rawRon95Delta);

  // SBV +/-5% band utilization
  const sbvBand = baseMarkets.vnSbvFxBand;
  const sbvCeilingVnd = sbvBand?.ceilingVnd;
  let sbvBandUtilizationBaselinePct = sbvBand?.upperBandUtilizationPct;
  let sbvBandUtilizationStressedPct: number | undefined;
  let sbvStressedPosture: SbvBandPosture | undefined;
  if (sbvBand && sbvBand.ceilingVnd > sbvBand.centralRateVnd) {
    const halfBand = sbvBand.ceilingVnd - sbvBand.centralRateVnd;
    if (sbvBandUtilizationBaselinePct === undefined) {
      sbvBandUtilizationBaselinePct = round1(
        clamp(((usdVndBaseline - sbvBand.centralRateVnd) / halfBand) * 100, -100, 120),
      );
    }
    sbvBandUtilizationStressedPct = round1(
      clamp(((usdVndStressed - sbvBand.centralRateVnd) / halfBand) * 100, -100, 120),
    );
    sbvStressedPosture = classifySbvBandPosture(sbvBandUtilizationStressedPct);
  }

  // Baseline Forecard & Investment Compass
  const baselineForecard = buildVietnamMacroBridgeForecard({
    now,
    markets: baseMarkets,
    portWatch: ctx.portWatch,
    vietnamEnv: ctx.vietnamEnv,
    news: ctx.news,
    signalIntel: ctx.signalIntel,
    predictions: ctx.predictions,
  });
  const baselineCompass =
    ctx.precomputedBaselineCompass !== undefined
      ? ctx.precomputedBaselineCompass
      : evaluateInvestmentCompass(baseMarkets, ctx.predictions, now);

  if (!isStressed) {
    const groups = selectImpactedSectorsAndTickers({
      brentPctChange: 0,
      corridorId: 'none',
      corridorDropPct: 0,
      usdVndShiftPct: 0,
      rateDeltaBps: 0,
      evnNorthDrought: false,
      sbvUtilStressedPct: sbvBandUtilizationBaselinePct,
    });
    return {
      isStressed: false,
      brentBaselineUsd,
      brentStressedUsd,
      ron95BaselineVnd,
      ron95StressedVnd,
      ron95DeltaVnd: 0,
      usdVndBaseline,
      usdVndStressed,
      ...(sbvCeilingVnd !== undefined ? { sbvCeilingVnd } : {}),
      ...(sbvBandUtilizationBaselinePct !== undefined ? { sbvBandUtilizationBaselinePct } : {}),
      ...(sbvBandUtilizationBaselinePct !== undefined
        ? { sbvBandUtilizationStressedPct: sbvBandUtilizationBaselinePct }
        : {}),
      ...(sbvBand?.posture ? { sbvStressedPosture: sbvBand.posture } : {}),
      cpiBaselinePct: baselineForecard.cpiEnsemble.mean,
      cpiStressedPct: baselineForecard.cpiEnsemble.mean,
      cpiDeltaPp: 0,
      cpiProbAboveTargetBaselinePct: baselineForecard.cpiEnsemble.probAboveTargetPct,
      cpiProbAboveTargetStressedPct: baselineForecard.cpiEnsemble.probAboveTargetPct,
      gdpBaselinePct: baselineForecard.gdpEnsemble.mean,
      gdpStressedPct: baselineForecard.gdpEnsemble.mean,
      gdpDeltaPp: 0,
      exportMomentumBaselinePct: baselineForecard.exportNowcast?.momentumPct,
      exportMomentumStressedPct: baselineForecard.exportNowcast?.momentumPct,
      compassScoreBaseline: baselineCompass?.riskAppetiteScore,
      compassScoreStressed: baselineCompass?.riskAppetiteScore,
      compassScoreDelta: baselineCompass ? 0 : undefined,
      compassStanceBaseline: baselineCompass?.stance,
      compassStanceStressed: baselineCompass?.stance,
      compassStanceLabelStressed: baselineCompass?.stanceLabel,
      ...groups,
    };
  }

  // Build perturbed MarketSnapshot, PortWatchSnapshot, and VietnamEnvSnapshot
  const ratePctDelta = rateDeltaBps / 100;
  const stressedQuotes = baseMarkets.quotes.map((q) => {
    if (q.symbol === 'Brent Crude' || q.symbol === 'WTI Crude') {
      const nextPrice = q.symbol === 'Brent Crude' ? brentStressedUsd : Math.max(35, brentStressedUsd - 3.5);
      return {
        ...q,
        price: nextPrice,
        changePercent24h: round2((q.changePercent24h ?? 0) + brentPctChange),
      };
    }
    if (q.symbol === 'USD/VND') {
      return {
        ...q,
        price: usdVndStressed,
        changePercent24h: round2((q.changePercent24h ?? 0) + usdVndShiftPct),
      };
    }
    return q;
  });

  const existingFuels = baseMarkets.vnFuel ?? [];
  const stressedFuels =
    existingFuels.length > 0
      ? existingFuels.map((f) => ({
          ...f,
          zone1Vnd: Math.max(10_000, f.zone1Vnd + rawRon95Delta),
          changeVnd: (f.changeVnd ?? 0) + rawRon95Delta,
        }))
      : [
          {
            code: 'RON95-III',
            name: 'Xăng RON 95-III',
            zone1Vnd: ron95StressedVnd,
            changeVnd: rawRon95Delta,
            unit: 'đ/lít' as const,
            source: 'Petrolimex (What-If)',
            updatedAt: now,
          },
        ];

  const basePulse = baseMarkets.vnMacroPulse;
  const stressedPulse = basePulse
    ? {
        ...basePulse,
        vcbSellUsdVnd: usdVndStressed,
        ...(basePulse.interbankRatePct !== undefined
          ? { interbankRatePct: clamp(round2(basePulse.interbankRatePct + ratePctDelta), 0.2, 20) }
          : {}),
        ...(basePulse.vn10yYieldPct !== undefined
          ? { vn10yYieldPct: clamp(round2(basePulse.vn10yYieldPct + ratePctDelta * 0.65), 0.5, 16) }
          : {}),
      }
    : undefined;

  const stressedFred = baseMarkets.fred?.map((m) => {
    if (m.id === 'DGS10' || m.id === 'SOFR' || m.id === 'DFF') {
      return { ...m, value: round2(m.value + ratePctDelta) };
    }
    if (m.id === 'T10Y3M') {
      // Short-end tightening flattens/inverts 10Y-3M
      return { ...m, value: round2(m.value - ratePctDelta * 0.35) };
    }
    if (m.id === 'BAMLH0A0HYM2') {
      const creditStress =
        Math.max(0, ratePctDelta) * 0.45 + (corridorDropPct / 100) * 0.65 + Math.max(0, brentPctChange / 100) * 0.4;
      return { ...m, value: round2(Math.max(2.2, m.value + creditStress)) };
    }
    return m;
  });

  const stressedMarkets: MarketSnapshot = {
    ...baseMarkets,
    quotes: stressedQuotes,
    vnFuel: stressedFuels,
    ...(stressedPulse ? { vnMacroPulse: stressedPulse } : {}),
    ...(stressedFred ? { fred: stressedFred } : {}),
  };

  const portDragPct = (corridorDropPct / 100) * corridorSpec.vnPortDragFactor * 35;
  const stressedPortWatch: PortWatchSnapshot | null | undefined = ctx.portWatch
    ? {
        ...ctx.portWatch,
        vnTradeNowcast: ctx.portWatch.vnTradeNowcast
          ? {
              ...ctx.portWatch.vnTradeNowcast,
              tradeDeltaPct: round2((ctx.portWatch.vnTradeNowcast.tradeDeltaPct ?? 0) - portDragPct),
            }
          : null,
      }
    : ctx.portWatch;

  const stressedEnv: VietnamEnvSnapshot | null | undefined = evnNorthDrought
    ? {
        locations: ctx.vietnamEnv?.locations ?? [],
        maxSeaGustKmh: ctx.vietnamEnv?.maxSeaGustKmh ?? 20,
        updatedAt: now,
        ...ctx.vietnamEnv,
        reservoirsRetained: false,
        reservoirs:
          (ctx.vietnamEnv?.reservoirs?.length ?? 0) > 0
            ? ctx.vietnamEnv!.reservoirs!.map((r) => ({ ...r, usefulStoragePct: 18, isSpilling: false }))
            : [
                {
                  id: 'hoa-binh',
                  name: 'Hòa Bình',
                  region: 'Tây Bắc Bộ',
                  observedLabel: 'What-If',
                  usefulStoragePct: 18,
                  isSpilling: false,
                },
              ],
      }
    : ctx.vietnamEnv;

  const stressedForecard = buildVietnamMacroBridgeForecard({
    now,
    markets: stressedMarkets,
    portWatch: stressedPortWatch,
    vietnamEnv: stressedEnv,
    news: ctx.news,
    signalIntel: ctx.signalIntel,
    predictions: ctx.predictions,
  });

  // Second-round supply-chain & shipping freight shock beyond single-period bridge clamp
  const extraCorridorCpiPp = (corridorDropPct / 100) * corridorSpec.freightCpiWeightPp;
  const extraOilSecondRoundCpiPp =
    Math.abs(brentPctChange) > 15
      ? clamp(((brentPctChange - Math.sign(brentPctChange) * 15) / 100) * 0.65, -0.35, 0.85)
      : 0;
  const extraCorridorGdpDragPp =
    -((corridorDropPct / 100) * corridorSpec.vnPortDragFactor * 0.65) -
    (brentPctChange > 20 ? ((brentPctChange - 20) / 100) * 0.35 : 0);

  const cpiBase = baselineForecard.cpiEnsemble.mean;
  const cpiRawStressed = stressedForecard.cpiEnsemble.mean;
  const cpiStressedPct =
    cpiRawStressed !== undefined
      ? round2(cpiRawStressed + extraCorridorCpiPp + extraOilSecondRoundCpiPp)
      : undefined;
  const cpiDeltaPp =
    cpiBase !== undefined && cpiStressedPct !== undefined ? round2(cpiStressedPct - cpiBase) : 0;

  let cpiProbAboveTargetStressedPct = stressedForecard.cpiEnsemble.probAboveTargetPct;
  if (cpiStressedPct !== undefined) {
    const sigma = Math.max(0.32, (stressedForecard.cpiEnsemble.holdoutMae ?? 0.28) * 1.25);
    const z = (cpiStressedPct - VN_CPI_TARGET_PCT) / sigma;
    cpiProbAboveTargetStressedPct = round1(clamp(normalCdf(z) * 100, 0.5, 99.5));
  }

  const gdpBase = baselineForecard.gdpEnsemble.mean;
  const gdpRawStressed = stressedForecard.gdpEnsemble.mean;
  const gdpStressedPct =
    gdpRawStressed !== undefined ? round2(gdpRawStressed + extraCorridorGdpDragPp) : undefined;
  const gdpDeltaPp =
    gdpBase !== undefined && gdpStressedPct !== undefined ? round2(gdpStressedPct - gdpBase) : 0;

  const stressedCompass = evaluateInvestmentCompass(stressedMarkets, ctx.predictions, now);

  const groups = selectImpactedSectorsAndTickers({
    brentPctChange,
    corridorId: inputs.corridorId,
    corridorDropPct,
    usdVndShiftPct,
    rateDeltaBps,
    evnNorthDrought,
    sbvUtilStressedPct: sbvBandUtilizationStressedPct,
  });

  return {
    isStressed: true,
    brentBaselineUsd,
    brentStressedUsd,
    ron95BaselineVnd,
    ron95StressedVnd,
    ron95DeltaVnd: ron95StressedVnd - ron95BaselineVnd,
    usdVndBaseline,
    usdVndStressed,
    ...(sbvCeilingVnd !== undefined ? { sbvCeilingVnd } : {}),
    ...(sbvBandUtilizationBaselinePct !== undefined ? { sbvBandUtilizationBaselinePct } : {}),
    ...(sbvBandUtilizationStressedPct !== undefined ? { sbvBandUtilizationStressedPct } : {}),
    ...(sbvStressedPosture ? { sbvStressedPosture } : {}),
    cpiBaselinePct: cpiBase,
    cpiStressedPct,
    cpiDeltaPp,
    cpiProbAboveTargetBaselinePct: baselineForecard.cpiEnsemble.probAboveTargetPct,
    cpiProbAboveTargetStressedPct,
    gdpBaselinePct: gdpBase,
    gdpStressedPct,
    gdpDeltaPp,
    exportMomentumBaselinePct: baselineForecard.exportNowcast?.momentumPct,
    exportMomentumStressedPct: stressedForecard.exportNowcast?.momentumPct,
    compassScoreBaseline: baselineCompass?.riskAppetiteScore,
    compassScoreStressed: stressedCompass?.riskAppetiteScore,
    compassScoreDelta:
      baselineCompass && stressedCompass
        ? stressedCompass.riskAppetiteScore - baselineCompass.riskAppetiteScore
        : undefined,
    compassStanceBaseline: baselineCompass?.stance,
    compassStanceStressed: stressedCompass?.stance,
    compassStanceLabelStressed: stressedCompass?.stanceLabel,
    ...groups,
  };
}
