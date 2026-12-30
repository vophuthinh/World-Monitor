import type {
  FredMacroMetric,
  LeadingCompassSignal,
  MarketQuote,
  MarketSnapshot,
  PredictionItem,
  VietnamMacroPulseFieldKey,
  VnGoldQuote,
} from '../types';
import {
  VN_MACRO_CALIBRATION,
  computeFedNetLiquidity,
  computeVietnamEquityRiskPremium,
  computeVn30MarketBreadth,
  extractPolymarketMacroInsight,
  resolveNyFedSpreadAndProb,
  smoothFactorScore,
  weightedMean,
} from './core';

export interface WeightedFactorInput {
  score: number;
  weight: number;
}

export interface TrendSignalEvaluation {
  signal: LeadingCompassSignal;
  aboveMa200: boolean;
  pctVsMa200: number;
}

export function buildTrendSignal(
  quote: MarketQuote | undefined,
  id: string,
  label: string,
): TrendSignalEvaluation | null {
  if (!quote || quote.ma200 === undefined || quote.ma200 <= 0) return null;

  const pctVsMa200 = Number((((quote.price - quote.ma200) / quote.ma200) * 100).toFixed(1));
  const aboveMa200 = quote.price >= quote.ma200;
  const aboveMa50 = quote.ma50 !== undefined ? quote.price >= quote.ma50 : aboveMa200;
  const rsiText = quote.rsi14 !== undefined ? ` · RSI ${quote.rsi14.toFixed(0)}` : '';

  let badge = 'TRÊN MA200 · XU HƯỚNG TĂNG';
  let tone: LeadingCompassSignal['tone'] = 'bullish';

  if (!aboveMa200) {
    badge = quote.rsi14 !== undefined && quote.rsi14 <= 32 ? 'DƯỚI MA200 · QUÁ BÁN' : 'DƯỚI MA200 · XU HƯỚNG GIẢM';
    tone = 'bearish';
  } else if (!aboveMa50) {
    badge = 'DƯỚI MA50 · TRÊN MA200';
    tone = 'neutral';
  } else if (quote.rsi14 !== undefined && quote.rsi14 >= 74) {
    badge = 'TRÊN MA200 · QUÁ MUA';
    tone = 'neutral';
  }

  return {
    aboveMa200,
    pctVsMa200,
    signal: {
      id,
      label,
      category: 'market_trend',
      valueDisplay: `${Math.round(quote.price).toLocaleString('en-US')}`,
      subtext: `MA200: ${Math.round(quote.ma200).toLocaleString('en-US')} (${pctVsMa200 >= 0 ? '+' : ''}${pctVsMa200}%)${rsiText}`,
      signalBadge: badge,
      tone,
    },
  };
}

export interface CollectedCompassSignals {
  f1Liquidity: WeightedFactorInput[];
  f2CreditRecession: WeightedFactorInput[];
  f3ValuationErp: WeightedFactorInput[];
  f4TrendBreadth: WeightedFactorInput[];
  f5FxVolatility: WeightedFactorInput[];
  signals: LeadingCompassSignal[];
  netLiq: ReturnType<typeof computeFedNetLiquidity>;
  recessionProb12m?: number;
  vnErp: ReturnType<typeof computeVietnamEquityRiskPremium>;
  usErp: ReturnType<typeof computeVietnamEquityRiskPremium>;
  vnUsYieldSpreadBps?: number;
  polyMacro: ReturnType<typeof extractPolymarketMacroInsight>;
  breadth: ReturnType<typeof computeVn30MarketBreadth>;
  vixTermRatio?: number;
  capitulationSignal: boolean;
  capitulationLabel?: string;
  vniTrend: TrendSignalEvaluation | null;
  spxTrend: TrendSignalEvaluation | null;
  m2?: FredMacroMetric;
  hySpread?: FredMacroMetric;
  realYield?: FredMacroMetric;
  sahm?: FredMacroMetric;
  vixSpot?: FredMacroMetric;
  corePce?: FredMacroMetric;
  fwdInfl?: FredMacroMetric;
  gold?: MarketQuote;
  vni?: MarketQuote;
  usdVnd?: MarketQuote;
  sjcGold?: VnGoldQuote;
}

export function collectCompassFactorSignals(
  markets: MarketSnapshot,
  predictions?: readonly PredictionItem[],
): CollectedCompassSignals | null {
  const fredById = new Map((markets.fred ?? []).map((m) => [m.id, m]));
  const quoteBySym = new Map(markets.quotes.map((q) => [q.symbol, q]));
  const pulse = markets.vnMacroPulse;

  const m2 = fredById.get('M2SL');
  const walcl = fredById.get('WALCL');
  const wtregen = fredById.get('WTREGEN');
  const rrp = fredById.get('RRPONTSYD');
  const nfci = fredById.get('NFCI');
  const stlfsi = fredById.get('STLFSI4');
  const hySpread = fredById.get('BAMLH0A0HYM2');
  const realYield = fredById.get('DFII10');
  const us10y = fredById.get('DGS10');
  const sahm = fredById.get('SAHMREALTIME');
  const icsa = fredById.get('ICSA');
  const permit = fredById.get('PERMIT');
  const sloos = fredById.get('DRTSCILM');
  const curve = fredById.get('T10Y2Y');
  const vixSpot = fredById.get('VIXCLS');
  const corePce = fredById.get('PCEPILFE');
  const fwdInfl = fredById.get('T5YIFR') ?? fredById.get('T10YIE');

  const copper = quoteBySym.get('Copper');
  const gold = quoteBySym.get('Gold');
  const sox = quoteBySym.get('SOX Semi');
  const spx = quoteBySym.get('S&P 500');
  const vix = quoteBySym.get('VIX');
  const vix3m = quoteBySym.get('VIX 3M');
  const vni = quoteBySym.get('VN-Index');
  const usdVnd = quoteBySym.get('USD/VND');
  const audJpy = quoteBySym.get('AUD/JPY');
  const sjcGold = markets.vnGold?.find((g) => g.code === 'SJC');

  const isFreshVnPulseField = (key: VietnamMacroPulseFieldKey): boolean =>
    pulse?.[key] !== undefined &&
    Boolean(pulse.fieldMeta?.[key]?.period) &&
    pulse.fieldMeta?.[key]?.retained !== true;
  const hasVnDomesticLiquidity =
    isFreshVnPulseField('depositRate12mPct') ||
    isFreshVnPulseField('systemDepositGrowthPct') ||
    isFreshVnPulseField('interbankRatePct');
  const nyFedCompass = resolveNyFedSpreadAndProb(fredById);

  if (
    !m2 &&
    !nfci &&
    !hySpread &&
    !realYield &&
    !copper &&
    !sox &&
    !walcl &&
    !vni &&
    !markets.hoseMicrostructure &&
    !hasVnDomesticLiquidity &&
    nyFedCompass.prob12m === undefined &&
    !curve
  ) {
    return null;
  }

  const f1Liquidity: WeightedFactorInput[] = [];
  const f2CreditRecession: WeightedFactorInput[] = [];
  const f3ValuationErp: WeightedFactorInput[] = [];
  const f4TrendBreadth: WeightedFactorInput[] = [];
  const f5FxVolatility: WeightedFactorInput[] = [];
  const signals: LeadingCompassSignal[] = [];

  // 0. Institutional Fed Net Liquidity: (WALCL - TGA) - RRP
  const netLiq = computeFedNetLiquidity({
    walclMillions: walcl?.value,
    wtregenMillions: wtregen?.value,
    rrpBillions: rrp?.value,
    walclDelta4wMillions: walcl?.delta4w,
    wtregenDelta4wMillions: wtregen?.delta4w,
    rrpDelta4wBillions: rrp?.delta4w,
  });

  if (netLiq) {
    const delta4w = netLiq.delta4wBillions;
    if (delta4w !== undefined) {
      f1Liquidity.push({
        score: smoothFactorScore(delta4w, 0, 75, false),
        weight: 0.28,
      });
    }
    const trillions = (netLiq.netLiquidityBillions / 1000).toFixed(2);
    signals.push({
      id: 'fed-net-liq',
      label: 'Thanh khoản Ròng Fed',
      category: 'liquidity',
      valueDisplay: `$${trillions}T`,
      subtext:
        delta4w !== undefined
          ? `4T: ${delta4w >= 0 ? '+' : ''}${delta4w.toFixed(0)}B$ (WALCL−TGA−RRP)`
          : 'Chưa đủ dữ liệu đồng bộ để tính biến động 4 tuần',
      signalBadge:
        delta4w === undefined
          ? 'CHƯA ĐỦ DỮ LIỆU'
          : delta4w >= 30
            ? 'BƠM RÒNG MẠNH'
            : delta4w <= -60
              ? 'HÚT RÒNG'
              : 'ĐI NGANG',
      tone:
        delta4w === undefined
          ? 'neutral'
          : delta4w >= 30
            ? 'bullish'
            : delta4w <= -60
              ? 'bearish'
              : 'neutral',
    });
  }

  // 1. M2 Money Supply YoY
  if (m2) {
    const val = m2.value;
    f1Liquidity.push({ score: smoothFactorScore(val, 1.0, 2.8, false), weight: 0.36 });
    signals.push({
      id: 'm2',
      label: 'Cung tiền M2 (YoY)',
      category: 'liquidity',
      valueDisplay: `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`,
      subtext: val > 0 ? 'Bơm thanh khoản vào hệ thống' : val < 0 ? 'Thanh khoản thu hẹp' : 'Thanh khoản không đổi',
      signalBadge: val >= 3.5 ? 'CUNG TIỀN TĂNG MẠNH' : val > 0 ? 'CUNG TIỀN TĂNG NHẸ' : val < 0 ? 'CUNG TIỀN THU HẸP' : 'CUNG TIỀN ĐI NGANG',
      tone: val >= 3.5 ? 'bullish' : val >= 0 ? 'neutral' : 'bearish',
    });
  }

  // 2. Chicago Fed NFCI + St. Louis Fed Financial Stress (STLFSI4)
  if (nfci) {
    const val = nfci.value;
    f1Liquidity.push({ score: smoothFactorScore(val, 0.0, 0.32, true), weight: 0.3 });
    if (stlfsi) {
      f1Liquidity.push({ score: smoothFactorScore(stlfsi.value, 0.0, 0.65, true), weight: 0.14 });
    }

    signals.push({
      id: 'nfci',
      label: 'Điều kiện Tài chính (NFCI)',
      category: 'liquidity',
      valueDisplay: val.toFixed(2),
      subtext:
        stlfsi !== undefined
          ? `Stress STLFSI4: ${stlfsi.value >= 0 ? '+' : ''}${stlfsi.value.toFixed(2)} (<0 êm ả)`
          : walcl !== undefined && walcl.unit === '%'
            ? `Bảng CĐKT Fed: ${walcl.value >= 0 ? '+' : ''}${walcl.value.toFixed(1)}% YoY`
            : '< 0 là vốn dồi dào, dễ vay',
      signalBadge:
        val < 0 && (!stlfsi || stlfsi.value < 0.35) ? 'ĐIỀU KIỆN TÀI CHÍNH NỚI LỎNG' : 'ĐIỀU KIỆN TÀI CHÍNH THẮT CHẶT',
      tone: val <= -0.15 && (!stlfsi || stlfsi.value < 0.25) ? 'bullish' : val <= 0.05 ? 'neutral' : 'bearish',
    });
  }

  // Polymarket Real-Money FOMC Expectations
  const polyMacro = extractPolymarketMacroInsight(predictions);
  if (polyMacro) {
    const polyScore =
      polyMacro.bias === 'dovish_cut'
        ? 65 + Math.min(25, (polyMacro.fedProbPct - 45) * 0.5)
        : polyMacro.bias === 'hawkish_hike'
          ? 42 - Math.min(24, (polyMacro.fedProbPct - 45) * 0.45)
          : 55;
    f1Liquidity.push({ score: polyScore, weight: 0.18 });

    signals.push({
      id: 'polymarket-fed',
      label: 'Kỳ vọng lãi suất Fed (Polymarket)',
      category: 'liquidity',
      valueDisplay: polyMacro.fedActionLabel,
      subtext: `Khối lượng giao dịch: ${(polyMacro.fedVolumeUsd / 1_000_000).toFixed(1)} triệu USD`,
      signalBadge:
        polyMacro.bias === 'dovish_cut'
          ? 'KỲ VỌNG GIẢM LÃI SUẤT'
          : polyMacro.bias === 'hawkish_hike'
            ? 'KỲ VỌNG TĂNG LÃI SUẤT'
            : 'KỲ VỌNG GIỮ NGUYÊN LÃI SUẤT',
      tone:
        polyMacro.bias === 'dovish_cut'
          ? 'bullish'
          : polyMacro.bias === 'hawkish_hike'
            ? 'bearish'
            : 'neutral',
    });
  }

  // 3. High-Yield Credit Spread + Bank Lending SLOOS
  if (hySpread) {
    const val = hySpread.value;
    f2CreditRecession.push({ score: smoothFactorScore(val, 4.5, 0.75, true), weight: 0.38 });
    if (sloos) {
      f2CreditRecession.push({ score: smoothFactorScore(sloos.value, 15.0, 15.0, true), weight: 0.15 });
    }

    signals.push({
      id: 'hy-spread',
      label: 'Chênh lệch Tín dụng HY',
      category: 'credit_rates',
      valueDisplay: `${val.toFixed(2)}%`,
      subtext:
        sloos !== undefined
          ? `NH siết vay DN (SLOOS): ${sloos.value >= 0 ? '+' : ''}${sloos.value.toFixed(1)}%`
          : 'Đo rủi ro vỡ nợ trái phiếu DN',
      signalBadge: val < 4.0 ? 'CHÊNH LỆCH THẤP' : val < 4.8 ? 'CẦN THEO DÕI' : 'CHÊNH LỆCH CAO',
      tone: val < 4.0 ? 'bullish' : val < 4.8 ? 'neutral' : 'bearish',
    });
  }

  if (hySpread?.delta4w !== undefined) {
    f2CreditRecession.push({ score: smoothFactorScore(hySpread.delta4w, 0, 0.5, true), weight: 0.15 });
  }
  if (vixSpot?.delta4w !== undefined) {
    f5FxVolatility.push({ score: smoothFactorScore(vixSpot.delta4w, 0, 6, true), weight: 0.15 });
  }

  // 4. 10Y Real TIPS Yield
  if (realYield) {
    const val = realYield.value;
    f3ValuationErp.push({ score: smoothFactorScore(val, 2.35, 0.95, true), weight: 0.22 });

    signals.push({
      id: 'real-yield',
      label: 'Lãi suất Thực 10Y (TIPS)',
      category: 'credit_rates',
      valueDisplay: `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`,
      subtext: val >= 2.3 ? 'Kìm P/E đắt & ngành nợ vay cao' : 'Hỗ trợ Vàng & Cổ phiếu Tech',
      signalBadge: val >= 2.3 ? 'LÃI SUẤT THỰC CAO' : val <= 1.5 ? 'LÃI SUẤT THỰC THẤP' : 'TRUNG TÍNH',
      tone: val >= 2.4 ? 'bearish' : val <= 1.5 ? 'bullish' : 'neutral',
    });
  }

  // 5. Dr. Copper / Gold Ratio against its 50-day average
  if (copper?.ma50 && gold?.ma50 && gold.price > 0) {
    const ratio = (copper.price * 1000) / gold.price;
    const vsAvgPct = (ratio / ((copper.ma50 * 1000) / gold.ma50) - 1) * 100;

    f4TrendBreadth.push({ score: smoothFactorScore(vsAvgPct, 0, 5, false), weight: 0.05 });

    signals.push({
      id: 'copper-gold',
      label: 'Tỷ lệ Đồng / Vàng',
      category: 'cycle_tech',
      valueDisplay: `${ratio.toFixed(2)}x`,
      subtext: `So TB 50 phiên: ${vsAvgPct >= 0 ? '+' : ''}${vsAvgPct.toFixed(1)}%`,
      signalBadge: vsAvgPct >= 2 ? 'TỶ LỆ TĂNG' : vsAvgPct <= -2 ? 'TỶ LỆ GIẢM' : 'ĐI NGANG',
      tone: vsAvgPct >= 2 ? 'bullish' : vsAvgPct <= -2 ? 'bearish' : 'neutral',
    });
  }

  // 6. PHLX Semiconductor Index (^SOX)
  if (sox && (sox.changePercent24h != null || (sox.ma200 !== undefined && sox.ma200 > 0))) {
    const change = sox.changePercent24h;
    const up = change != null && change >= 0;
    const hasMa200 = sox.ma200 !== undefined && sox.ma200 > 0;
    const aboveSoxMa200 = hasMa200 ? sox.price >= sox.ma200! : up;
    const soxPctMa200 = hasMa200 ? ((sox.price - sox.ma200!) / sox.ma200!) * 100 : change! * 2;
    const changeText = change == null ? 'không rõ' : `${up ? '+' : ''}${change.toFixed(hasMa200 ? 1 : 2)}%`;

    f4TrendBreadth.push({
      score: smoothFactorScore(soxPctMa200, 0, 8.0, false),
      weight: 0.18,
    });

    signals.push({
      id: 'sox',
      label: 'Chỉ số bán dẫn SOX',
      category: 'cycle_tech',
      valueDisplay: `${Math.round(sox.price).toLocaleString('en-US')}`,
      subtext: hasMa200
        ? `MA200: ${Math.round(sox.ma200!).toLocaleString('en-US')} · 24h ${changeText}`
        : `24h: ${changeText} · Dẫn dắt CNTT & ĐTử`,
      signalBadge: hasMa200
        ? aboveSoxMa200 ? 'TRÊN MA200' : 'DƯỚI MA200'
        : aboveSoxMa200 ? 'TĂNG TRONG 24H' : 'GIẢM TRONG 24H',
      tone: aboveSoxMa200 ? 'bullish' : hasMa200 ? 'bearish' : 'neutral',
    });
  }

  // 7. NY Fed 12-Month Recession Probability
  const recessionProb12m = nyFedCompass.prob12m;
  const nyFedSpreadUsed = nyFedCompass.spreadPct;
  if (recessionProb12m !== undefined && nyFedSpreadUsed !== undefined) {
    f2CreditRecession.push({
      score: smoothFactorScore(recessionProb12m, 32.0, 14.0, true),
      weight: 0.22,
    });

    signals.push({
      id: 'nyfed-prob',
      label: 'Xác suất Suy thoái NY Fed',
      category: 'recession_watch',
      valueDisplay: `${recessionProb12m.toFixed(1)}%`,
      subtext: `Spread 10Y–3M${nyFedCompass.isMonthlyAverage ? ' (BQ tháng)' : ''}: ${nyFedSpreadUsed >= 0 ? '+' : ''}${nyFedSpreadUsed.toFixed(2)}%`,
      signalBadge:
        recessionProb12m >= 45
          ? 'RỦI RO SUY THOÁI CAO'
          : recessionProb12m >= 30
            ? 'THEO DÕI CHẶT'
            : 'RỦI RO THẤP',
      tone: recessionProb12m >= 45 ? 'bearish' : recessionProb12m >= 30 ? 'neutral' : 'bullish',
    });
  }

  // 8. Sahm Rule + Weekly Jobless Claims
  if (sahm) {
    const val = sahm.value;
    f2CreditRecession.push({ score: smoothFactorScore(val, 0.42, 0.2, true), weight: 0.22 });

    const claimsK = icsa ? Math.round(icsa.value / 1000) : null;
    if (claimsK !== null) {
      f2CreditRecession.push({ score: smoothFactorScore(claimsK, 255, 32, true), weight: 0.14 });
    }

    signals.push({
      id: 'sahm-claims',
      label: 'Quy tắc Suy thoái Sahm',
      category: 'recession_watch',
      valueDisplay: `${val.toFixed(2)} / 0.50`,
      subtext: claimsK !== null ? `Trợ cấp thất nghiệp tuần: ${claimsK}k đơn` : 'Báo động đỏ khi ≥ 0.50',
      signalBadge: val >= 0.5 ? 'BÁO ĐỘNG SUY THOÁI' : val >= 0.35 ? 'CẢNH GIÁC' : 'CHƯA SUY THOÁI',
      tone: val >= 0.5 ? 'bearish' : val >= 0.35 ? 'neutral' : 'bullish',
    });
  }

  if (curve) {
    f2CreditRecession.push({ score: smoothFactorScore(curve.value, 0.05, 0.35, false), weight: 0.1 });
  }

  // 9. Building Permits YoY
  if (permit) {
    const val = permit.value;
    f3ValuationErp.push({ score: smoothFactorScore(val, -1.0, 7.0, false), weight: 0.15 });

    signals.push({
      id: 'permits',
      label: 'Giấy phép Xây dựng (YoY)',
      category: 'recession_watch',
      valueDisplay: `${val >= 0 ? '+' : ''}${val.toFixed(1)}%`,
      subtext: 'Đi trước chu kỳ Bất động sản 6–9 tháng',
      signalBadge: val > 0 ? 'TĂNG SO CÙNG KỲ' : val < 0 ? 'GIẢM SO CÙNG KỲ' : 'ĐI NGANG SO CÙNG KỲ',
      tone: val >= 1 ? 'bullish' : val >= -4 ? 'neutral' : 'bearish',
    });
  }

  // 10. VN-Index Valuation P/E & Live Equity Risk Premium
  const vnErp = pulse?.vn10yYieldPct !== undefined && pulse.vn10yYieldPct > 0
    ? computeVietnamEquityRiskPremium(vni?.peRatio, pulse.vn10yYieldPct)
    : null;
  if (vni?.peRatio && vnErp) {
    const pe = vni.peRatio;
    f3ValuationErp.push({ score: smoothFactorScore(vnErp.erpPct, VN_MACRO_CALIBRATION.erpCenterPct, VN_MACRO_CALIBRATION.erpScalePct, false), weight: 0.4 });

    signals.push({
      id: 'vn-pe-erp',
      label: 'Định giá VN-Index (ERP)',
      category: 'valuation_breadth',
      valueDisplay: `${pe.toFixed(2)}x`,
      subtext: `ERP ${vnErp.erpPct >= 0 ? '+' : ''}${vnErp.erpPct.toFixed(2)}% vs TP10Y (${vnErp.bondYieldUsed}%)`,
      signalBadge:
        pe <= 12.0
          ? 'P/E THẤP SO LỊCH SỬ'
          : pe <= 15.2
            ? 'P/E TRUNG BÌNH'
            : 'P/E CAO',
      tone: pe <= 12.5 ? 'bullish' : pe <= 15.8 ? 'neutral' : 'bearish',
    });
  }

  // 10b. S&P 500 Valuation & US ERP
  const usErp =
    pulse?.sp500PeRatio !== undefined && us10y !== undefined
      ? computeVietnamEquityRiskPremium(pulse.sp500PeRatio, us10y.value)
      : null;
  if (pulse?.sp500PeRatio && usErp && us10y) {
    f3ValuationErp.push({ score: smoothFactorScore(usErp.erpPct, 0.8, 1.8, false), weight: 0.2 });

    signals.push({
      id: 'us-pe-erp',
      label: 'Định giá S&P 500 (ERP Mỹ)',
      category: 'valuation_breadth',
      valueDisplay: `${pulse.sp500PeRatio.toFixed(1)}x`,
      subtext: `ERP ${usErp.erpPct >= 0 ? '+' : ''}${usErp.erpPct.toFixed(2)}% vs US10Y (${us10y.value.toFixed(2)}%)`,
      signalBadge:
        usErp.erpPct >= 1.2
          ? 'ERP CAO'
          : usErp.erpPct >= 0
            ? 'ERP THẤP'
            : 'ERP ÂM',
      tone: usErp.erpPct >= 1.2 ? 'bullish' : usErp.erpPct >= 0 ? 'neutral' : 'bearish',
    });
  }

  // 11. Internal VN30 Market Breadth (% > MA50 / MA200)
  const breadth = computeVn30MarketBreadth(markets.vn30);
  if (breadth) {
    f4TrendBreadth.push({
      score: smoothFactorScore(breadth.aboveMa200Pct, 48, 26, false),
      weight: 0.22,
    });

    signals.push({
      id: 'vn30-breadth',
      label: 'Độ rộng Nội tại VN30',
      category: 'valuation_breadth',
      valueDisplay: `${breadth.aboveMa50Pct}% >MA50`,
      subtext: `${breadth.sampleCount} mã · Trên MA200: ${breadth.aboveMa200Pct}%${breadth.medianRsi14 !== undefined ? ` · RSI trung vị ${breadth.medianRsi14}` : ''
        }`,
      signalBadge:
        breadth.aboveMa200Pct >= 60
          ? 'ĐỘ RỘNG TÍCH CỰC'
          : breadth.aboveMa50Pct <= 25
            ? 'QUÁ BÁN DIỆN RỘNG'
            : 'PHÂN HÓA',
      tone:
        breadth.aboveMa200Pct >= 60
          ? 'bullish'
          : breadth.aboveMa50Pct <= 25
            ? 'bearish'
            : 'neutral',
    });
  }

  // 12. Volatility Term Structure (VIX / VIX3M) & Spot VIX
  let vixTermRatio: number | undefined;
  let capitulationSignal = false;
  let capitulationLabel: string | undefined;

  if (vixSpot) {
    f5FxVolatility.push({ score: smoothFactorScore(vixSpot.value, 20.0, 6.5, true), weight: 0.35 });
  }

  // Align CBOE VIX / VIX3M observation day to US Eastern session (-5h) and guard non-finite timestamps
  const sessionDay = (t: number | undefined) =>
    t !== undefined && Number.isFinite(t) && t > 0
      ? new Date(t - 5 * 3_600_000).toISOString().slice(0, 10)
      : undefined;
  const vixDay = sessionDay(vix?.observedAt);
  if (vix && vix3m && vix3m.price > 0 && vixDay !== undefined && vixDay === sessionDay(vix3m.observedAt)) {
    vixTermRatio = vix.price / vix3m.price;
    const hasRecessionData = recessionProb12m !== undefined || sahm !== undefined;
    const macroNotRecession =
      hasRecessionData &&
      (recessionProb12m === undefined || recessionProb12m < 35) &&
      (sahm === undefined || sahm.value < 0.45);
    const equityOversold = spx?.rsi14 !== undefined && spx.rsi14 <= 32;

    if (vixTermRatio >= 1.0 && macroNotRecession && equityOversold) {
      capitulationSignal = true;
      capitulationLabel = `VIX/VIX3M ${vixTermRatio.toFixed(3)}x · RSI-14 S&P 500: ${spx!.rsi14!.toFixed(0)}`;
    }

    f5FxVolatility.push({
      score: smoothFactorScore(vixTermRatio, 0.94, 0.08, true),
      weight: 0.08,
    });

    signals.push({
      id: 'vix-term',
      label: 'Cấu trúc Kỳ hạn VIX',
      category: 'valuation_breadth',
      valueDisplay: `${vixTermRatio.toFixed(3)}x`,
      subtext: `VIX ${vix.price.toFixed(2)} / VIX3M ${vix3m.price.toFixed(2)}`,
      signalBadge:
        vixTermRatio >= 1.0
          ? 'BACKWARDATION · BẤT ỔN'
          : vixTermRatio <= 0.91
            ? 'ÊM Ả'
            : 'BÌNH THƯỜNG',
      tone:
        vixTermRatio <= 0.91
          ? 'bullish'
          : capitulationSignal
            ? 'neutral'
            : vixTermRatio >= 1.0
              ? 'bearish'
              : 'neutral',
    });
  }

  // 13. Global Carry Trade Unwind Canary (AUD/JPY) + VN–US Interest Rate Differential
  if (audJpy && audJpy.price > 0 && audJpy.changePercent24h != null) {
    const chg = audJpy.changePercent24h;
    f5FxVolatility.push({ score: smoothFactorScore(chg, -0.3, 1.2, false), weight: 0.25 });

    signals.push({
      id: 'aud-jpy',
      label: 'Carry Trade Yên (AUD/JPY)',
      category: 'credit_rates',
      valueDisplay: audJpy.price.toFixed(2),
      subtext: `24h: ${chg >= 0 ? '+' : ''}${chg.toFixed(2)}% · Đo dòng vốn vay Yên`,
      signalBadge:
        chg <= -1.4 ? 'RỦI RO RÚT VỐN VAY YÊN' : chg <= -0.6 ? 'YÊN TĂNG GIÁ' : 'VỐN VAY YÊN ỔN ĐỊNH',
      tone: chg <= -1.4 ? 'bearish' : chg >= -0.3 ? 'bullish' : 'neutral',
    });
  }

  let vnUsYieldSpreadBps: number | undefined;
  if (pulse?.vn10yYieldPct !== undefined && us10y !== undefined) {
    vnUsYieldSpreadBps = Math.round((pulse.vn10yYieldPct - us10y.value) * 100);
    f5FxVolatility.push({
      score: smoothFactorScore(vnUsYieldSpreadBps, -30, 90, false),
      weight: 0.2,
    });
    if (pulse.interbankRatePct !== undefined) {
      f5FxVolatility.push({
        score: smoothFactorScore(
          pulse.interbankRatePct,
          VN_MACRO_CALIBRATION.interbankCenterPct,
          VN_MACRO_CALIBRATION.interbankScalePct,
          true,
        ),
        weight: 0.15,
      });
    }

    signals.push({
      id: 'vn-us-yield',
      label: 'Chênh Lãi suất VN–Mỹ & LNH',
      category: 'credit_rates',
      valueDisplay: `${vnUsYieldSpreadBps >= 0 ? '+' : ''}${vnUsYieldSpreadBps} bps`,
      subtext: `VN10Y ${pulse.vn10yYieldPct.toFixed(2)}%${pulse.interbankRatePct !== undefined ? ` · LNH qua đêm ${pulse.interbankRatePct.toFixed(2)}%` : ''
        }`,
      signalBadge:
        vnUsYieldSpreadBps <= -100 || (pulse.interbankRatePct !== undefined && pulse.interbankRatePct >= VN_MACRO_CALIBRATION.interbankWarnAtPct)
          ? 'ÁP LỰC TỶ GIÁ'
          : vnUsYieldSpreadBps >= 0
            ? 'CHÊNH LỆCH LÃI SUẤT DƯƠNG'
            : 'CHÊNH LỆCH HẸP',
      tone:
        vnUsYieldSpreadBps <= -100 || (pulse.interbankRatePct !== undefined && pulse.interbankRatePct >= VN_MACRO_CALIBRATION.interbankWarnAtPct)
          ? 'bearish'
          : vnUsYieldSpreadBps >= 0
            ? 'bullish'
            : 'neutral',
    });
  } else if (usdVnd) {
    f5FxVolatility.push({
      score: smoothFactorScore(
        usdVnd.price,
        VN_MACRO_CALIBRATION.usdVndCenter,
        VN_MACRO_CALIBRATION.usdVndScale,
        true,
      ),
      weight: 0.2,
    });
  }

  // 14. Dual Confirmation Market Trend Filters (VN-Index & S&P 500 vs MA200 + RSI-14)
  const vniTrend = buildTrendSignal(vni, 'vni-ma200', 'Xu hướng VN-Index');
  const spxTrend = buildTrendSignal(spx, 'spx-ma200', 'Xu hướng S&P 500');

  if (vniTrend) {
    f4TrendBreadth.push({
      score: smoothFactorScore(vniTrend.pctVsMa200, 0, 5.5, false),
      weight: 0.26,
    });
    signals.push(vniTrend.signal);
  }
  if (spxTrend) {
    f4TrendBreadth.push({
      score: smoothFactorScore(spxTrend.pctVsMa200, 0, 5.5, false),
      weight: 0.22,
    });
    signals.push(spxTrend.signal);
  }

  // 15. Vietnam HOSE Foreign Net Flow & Full-Exchange Advance/Decline Breadth (vnstock / SSI iBoard)
  const hose = markets.hoseMicrostructure;
  if (hose && !hose.retained) {
    const totalStocks = hose.advances + hose.declines + hose.unchanged;
    const advPct = totalStocks > 0 ? Math.round((hose.advances / totalStocks) * 100) : 50;
    const fNet = hose.foreignNetBillionVnd;

    f4TrendBreadth.push({
      score: smoothFactorScore(advPct, 48, 16, false),
      weight: 0.14,
    });
    f5FxVolatility.push({
      score: smoothFactorScore(fNet, -150, 450, false),
      weight: 0.12,
    });

    signals.push({
      id: 'hose-foreign-flow',
      label: 'Khối ngoại & Độ rộng HOSE',
      category: 'valuation_breadth',
      valueDisplay: `${fNet >= 0 ? '+' : ''}${fNet.toFixed(0)} tỷ ₫`,
      subtext: `Khớp lệnh ${(hose.matchedValueBillionVnd / 1000).toFixed(1)}k tỷ · Tăng ${hose.advances} / Giảm ${hose.declines}`,
      signalBadge:
        fNet >= 200 && advPct >= 52
          ? 'KHỐI NGOẠI MUA RÒNG · ĐỘ RỘNG TÍCH CỰC'
          : fNet <= -400
            ? 'KHỐI NGOẠI BÁN RÒNG'
            : advPct >= 55
              ? 'DÒNG TIỀN NỘI DẪN DẮT'
              : 'DÒNG TIỀN PHÂN HÓA',
      tone:
        fNet >= 150 && advPct >= 50
          ? 'bullish'
          : fNet <= -400 && advPct < 45
            ? 'bearish'
            : 'neutral',
    });
  }

  // 16. Global Stablecoin Net Mint/Burn Supply (DefiLlama 30D Fiat Inflow)
  const stables = markets.cryptoDerivatives?.stablecoinSupply;
  if (stables && !markets.cryptoDerivatives?.retained && stables.change30dBillionUsd !== undefined) {
    const chg30 = stables.change30dBillionUsd;
    f1Liquidity.push({
      score: smoothFactorScore(chg30, 0.5, 4.5, false),
      weight: 0.14,
    });

    signals.push({
      id: 'stablecoin-liquidity',
      label: 'Thanh khoản Stablecoin (30N)',
      category: 'liquidity',
      valueDisplay: `${chg30 >= 0 ? '+' : ''}${chg30.toFixed(2)}B$`,
      subtext: `Tổng cung $${stables.totalSupplyBillionUsd.toFixed(1)}B${stables.change7dBillionUsd !== undefined ? ` · 7N ${stables.change7dBillionUsd >= 0 ? '+' : ''}${stables.change7dBillionUsd.toFixed(2)}B$` : ''}`,
      signalBadge:
        chg30 >= 2.5
          ? 'NGUỒN CUNG TĂNG'
          : chg30 <= -1.5
            ? 'NGUỒN CUNG GIẢM'
            : 'NGUỒN CUNG ỔN ĐỊNH',
      tone: chg30 >= 2.0 ? 'bullish' : chg30 <= -1.5 ? 'bearish' : 'neutral',
    });
  }

  // 17. Vietnam Domestic Banking Liquidity (12–13M JSB Deposit Rate, System Deposit Growth, Overnight Interbank)
  if (hasVnDomesticLiquidity && pulse) {
    const freshDep12m = isFreshVnPulseField('depositRate12mPct') ? pulse.depositRate12mPct : undefined;
    const freshDepGrowth = isFreshVnPulseField('systemDepositGrowthPct') ? pulse.systemDepositGrowthPct : undefined;
    const freshInterbank = isFreshVnPulseField('interbankRatePct') ? pulse.interbankRatePct : undefined;

    const vnLiqParts: WeightedFactorInput[] = [];
    if (freshDep12m !== undefined) {
      vnLiqParts.push({
        score: smoothFactorScore(
          freshDep12m,
          VN_MACRO_CALIBRATION.depositRate12mCenterPct,
          VN_MACRO_CALIBRATION.depositRate12mScalePct,
          true,
        ),
        weight: 0.45,
      });
    }
    if (freshDepGrowth !== undefined) {
      vnLiqParts.push({
        score: smoothFactorScore(
          freshDepGrowth,
          VN_MACRO_CALIBRATION.systemDepositGrowthCenterPct,
          VN_MACRO_CALIBRATION.systemDepositGrowthScalePct,
          false,
        ),
        weight: 0.35,
      });
    }
    if (freshInterbank !== undefined) {
      vnLiqParts.push({
        score: smoothFactorScore(
          freshInterbank,
          VN_MACRO_CALIBRATION.interbankCenterPct,
          VN_MACRO_CALIBRATION.interbankScalePct,
          true,
        ),
        weight: 0.2,
      });
    }

    if (vnLiqParts.length > 0) {
      const vnLiqScore = weightedMean(vnLiqParts);
      f1Liquidity.push({ score: vnLiqScore, weight: 0.14 });

      const valueDisplay =
        freshDep12m !== undefined
          ? `${freshDep12m.toFixed(2)}% (12T)`
          : freshDepGrowth !== undefined
            ? `${freshDepGrowth >= 0 ? '+' : ''}${freshDepGrowth.toFixed(1)}% YoY`
            : `LNH ${freshInterbank!.toFixed(2)}%`;
      const subParts: string[] = [];
      if (freshDep12m !== undefined && freshDepGrowth !== undefined) {
        subParts.push(`Tiền gửi ${freshDepGrowth >= 0 ? '+' : ''}${freshDepGrowth.toFixed(1)}%`);
      } else if (freshDep12m !== undefined) {
        subParts.push('Huy động 12–13T NHTM lớn');
      } else if (freshDepGrowth !== undefined) {
        subParts.push('Tăng trưởng tiền gửi hệ thống');
      }
      if (freshInterbank !== undefined && (freshDep12m !== undefined || freshDepGrowth !== undefined)) {
        subParts.push(`LNH ${freshInterbank.toFixed(2)}%`);
      } else if (freshInterbank !== undefined) {
        subParts.push('Liên ngân hàng VND qua đêm');
      }

      signals.push({
        id: 'vn-domestic-liquidity',
        label: 'Thanh khoản Nội địa VN',
        category: 'liquidity',
        valueDisplay,
        subtext: subParts.join(' · '),
        signalBadge:
          vnLiqScore >= 60
            ? 'THANH KHOẢN DỒI DÀO'
            : vnLiqScore <= 44
              ? 'THANH KHOẢN CĂNG THẲNG'
              : 'THANH KHOẢN CÂN BẰNG',
        tone: vnLiqScore >= 60 ? 'bullish' : vnLiqScore <= 44 ? 'bearish' : 'neutral',
      });
    }
  }

  return {
    f1Liquidity,
    f2CreditRecession,
    f3ValuationErp,
    f4TrendBreadth,
    f5FxVolatility,
    signals,
    netLiq,
    recessionProb12m,
    vnErp,
    usErp,
    vnUsYieldSpreadBps,
    polyMacro,
    breadth,
    vixTermRatio,
    capitulationSignal,
    capitulationLabel,
    vniTrend,
    spxTrend,
    m2,
    hySpread,
    realYield,
    sahm,
    vixSpot,
    corePce,
    fwdInfl,
    gold,
    vni,
    usdVnd,
    sjcGold,
  };
}
