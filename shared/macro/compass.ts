import type {
  CompassFactorPillar,
  InvestmentCompassReport,
  InvestmentStance,
  MarketSnapshot,
  PredictionItem,
} from '../types';
import {
  NEUTRAL_SCORE,
  VN_CPI_TARGET_PCT,
  VN_MACRO_CALIBRATION,
  buildSectorRotation,
  clampScore,
  isFreshGoldComparison,
  scoreLevel,
  shrunkPillarScore,
} from './core';
import { collectCompassFactorSignals } from './compass-signals';
import { evaluateMacroHealth, usableMacroInputs, type MacroHealthEvaluationPair } from './inputs';
import { computeDynamicPortfolioAllocation } from './allocation';

export { computeDynamicPortfolioAllocation } from './allocation';
export { collectExpiredMacroNotices, evaluateMacroHealth, type MacroHealthEvaluationPair } from './inputs';

export function evaluateInvestmentCompass(
  markets: MarketSnapshot,
  predictions?: readonly PredictionItem[],
  now = Date.now(),
  precomputedHealth?: MacroHealthEvaluationPair,
): InvestmentCompassReport | null {
  markets = usableMacroInputs(markets, now);
  const pulse = markets.vnMacroPulse;

  const collected = collectCompassFactorSignals(markets, predictions);
  if (!collected) return null;

  const {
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
  } = collected;

  // Compute the 5 Orthogonal Continuous Factor Pillars with Bayesian shrinkage (0..100 each)
  // A pillar with no data uses the neutral score as prior and must never read as bullish.
  const liquidityScore = shrunkPillarScore(f1Liquidity, NEUTRAL_SCORE);
  const creditScore = shrunkPillarScore(f2CreditRecession, NEUTRAL_SCORE);
  const valuationScore = shrunkPillarScore(f3ValuationErp, NEUTRAL_SCORE);
  const trendScore = shrunkPillarScore(f4TrendBreadth, NEUTRAL_SCORE);
  const fxVolScore = shrunkPillarScore(f5FxVolatility, NEUTRAL_SCORE);
  const hasMacroCoreData =
    f1Liquidity.length > 0 && f2CreditRecession.length > 0 && f3ValuationErp.length > 0;

  const factorPillars: CompassFactorPillar[] = [
    {
      id: 'liquidity',
      label: 'Thanh khoản Fed & M2',
      weightPct: 25,
      score: liquidityScore,
      hasData: f1Liquidity.length > 0,
      inputCount: f1Liquidity.length,
    },
    {
      id: 'credit_recession',
      label: 'Tín dụng & Suy thoái',
      weightPct: 20,
      score: creditScore,
      hasData: f2CreditRecession.length > 0,
      inputCount: f2CreditRecession.length,
    },
    {
      id: 'valuation_erp',
      label: 'Định giá Đắt/Rẻ (ERP)',
      weightPct: 20,
      score: valuationScore,
      hasData: f3ValuationErp.length > 0,
      inputCount: f3ValuationErp.length,
    },
    {
      id: 'trend_breadth',
      label: 'Xu hướng MA & Độ rộng',
      weightPct: 20,
      score: trendScore,
      hasData: f4TrendBreadth.length > 0,
      inputCount: f4TrendBreadth.length,
    },
    {
      id: 'fx_volatility',
      label: 'Biến động VIX & Tỷ giá',
      weightPct: 15,
      score: fxVolScore,
      hasData: f5FxVolatility.length > 0,
      inputCount: f5FxVolatility.length,
    },
  ];

  const macroCoreScore = clampScore(
    (liquidityScore * 0.25 + creditScore * 0.2 + valuationScore * 0.2) / 0.65,
  );
  const rawComposite = clampScore(
    liquidityScore * 0.25 +
      creditScore * 0.2 +
      valuationScore * 0.2 +
      trendScore * 0.2 +
      fxVolScore * 0.15,
  );

  let dualConfirmation: InvestmentCompassReport['dualConfirmation'];
  let dualConfirmationLabel: string | undefined;
  const hasTrendFilter = Boolean(vniTrend || spxTrend);
  const trendBullish =
    (!vniTrend || vniTrend.aboveMa200) && (!spxTrend || spxTrend.aboveMa200);

  // The blended state below drives the single simulated allocation; each market is also reported on
  // its own macro health and its own index, so US data never speaks for Vietnam.
  const health = precomputedHealth ?? evaluateMacroHealth(markets, predictions, now);
  const marketConfirmations: NonNullable<InvestmentCompassReport['marketConfirmations']> = [];
  for (const [market, report, trend, index] of [
    ['VN', health.vn, vniTrend, 'VN-Index'],
    ['US', health.us, spxTrend, 'S&P 500'],
  ] as const) {
    if (!report || !trend) continue;
    const macroText = report.compositeScore >= 56 ? 'vĩ mô thuận' : 'vĩ mô yếu';
    marketConfirmations.push({
      market,
      macroScore: report.compositeScore,
      trendAboveMa200: trend.aboveMa200,
      label: `${market === 'VN' ? 'VN' : 'Mỹ'}: ${macroText} (${report.compositeScore}/100) · ${index} ${trend.aboveMa200 ? 'trên' : 'dưới'} MA200 (${trend.pctVsMa200 >= 0 ? '+' : ''}${trend.pctVsMa200}%)`,
    });
  }

  if (hasTrendFilter && hasMacroCoreData) {
    const macroBullish = macroCoreScore >= 56;
    if (macroBullish && trendBullish) {
      dualConfirmation = 'confirmed_bull';
      dualConfirmationLabel = 'XÁC NHẬN KÉP TỔNG HỢP: NỀN VĨ MÔ THUẬN + GIÁ TRÊN MA200';
    } else if (macroBullish && !trendBullish) {
      dualConfirmation = 'macro_bull_trend_weak';
      dualConfirmationLabel = 'PHÂN KỲ TỔNG HỢP: NỀN VĨ MÔ ỔN NHƯNG CÓ CHỈ SỐ DƯỚI MA200';
    } else if (!macroBullish && trendBullish) {
      dualConfirmation = 'macro_weak_trend_bull';
      dualConfirmationLabel = 'PHÂN KỲ TỔNG HỢP: GIÁ TRÊN MA200 NHƯNG NỀN VĨ MÔ SUY YẾU';
    } else {
      dualConfirmation = 'confirmed_bear';
      dualConfirmationLabel = 'CẢNH BÁO KÉP TỔNG HỢP: NỀN VĨ MÔ SUY YẾU + CHỈ SỐ DƯỚI MA200';
    }
  }

  // Distance to the 200-day average drives a 0..1 weakness over a ±2% band
  const trends = [vniTrend, spxTrend].filter((t): t is NonNullable<typeof t> => t !== null);
  const trendWeakness = trends.length
    ? Math.max(...trends.map((t) => Math.max(0, Math.min(1, (2 - t.pctVsMa200) / 4))))
    : 0;
  // A weak trend caps the score: down to 68 with one index broken, 64 with both, phased in smoothly.
  const bothIndicesBroken = trends.length === 2 && trends.every((t) => t.pctVsMa200 <= -2);
  const scoreCap = bothIndicesBroken ? 64 : 68;
  const riskAppetiteScore = Math.round(rawComposite - trendWeakness * Math.max(0, rawComposite - scoreCap));

  // Determine active Macro Quadrant for Sector Rotation
  const activeQuad = health.vn?.quadrant ?? health.us?.quadrant;
  const sectorRotation = activeQuad ? buildSectorRotation(activeQuad) : undefined;

  let stance: InvestmentStance = 'selective_growth';
  const level = scoreLevel(riskAppetiteScore);
  const stanceLabel = `MỨC ĐIỂM: ${level === 'high' ? 'CAO' : level === 'medium' ? 'VỪA' : 'THẤP'}`;

  if (
    (sahm && sahm.value >= 0.5) ||
    (hySpread && hySpread.value >= 5.0) ||
    riskAppetiteScore < 42
  ) {
    stance = 'defensive_recession';
  } else if (riskAppetiteScore < 55 || dualConfirmation === 'confirmed_bear') {
    stance = 'cautious';
  } else if (
    riskAppetiteScore >= 74 &&
    (!realYield || realYield.value < 2.2) &&
    dualConfirmation !== 'macro_bull_trend_weak'
  ) {
    stance = 'risk_on';
  } else if (dualConfirmation === 'macro_bull_trend_weak') {
    stance = 'selective_growth';
  }

  const signed = (value: number, digits: number) => `${value >= 0 ? '+' : ''}${value.toFixed(digits)}%`;
  const facts = [
    vniTrend && `VN-Index ${signed(vniTrend.pctVsMa200, 1)} so MA200`,
    spxTrend && `S&P 500 ${signed(spxTrend.pctVsMa200, 1)} so MA200`,
    vni?.peRatio && `P/E VN-Index ${vni.peRatio.toFixed(1)}x${vnErp ? ` (ERP ${signed(vnErp.erpPct, 2)} so TPCP 10 năm)` : ''}`,
    pulse?.interbankRatePct !== undefined && `Lãi qua đêm VND ${pulse.interbankRatePct.toFixed(2)}%`,
    realYield && `Lãi thực Mỹ 10 năm ${realYield.value.toFixed(2)}%`,
    hySpread && `Chênh lệch HY ${hySpread.value.toFixed(2)}%`,
    sahm && `Sahm ${sahm.value.toFixed(2)}`,
    vixSpot && `VIX ${vixSpot.value.toFixed(1)} (FRED ${vixSpot.date.slice(8, 10)}/${vixSpot.date.slice(5, 7)})`,
  ].filter(Boolean);
  const summary = facts.length > 0 ? facts.join(' · ') : 'Chưa đủ số liệu thị trường để tóm tắt.';

  const highInflationPressure =
    (pulse?.ytdAvgCpiPct !== undefined
      ? pulse.ytdAvgCpiPct >= VN_CPI_TARGET_PCT
      : pulse?.monthlyCpiPct !== undefined && pulse.monthlyCpiPct >= 4.7) ||
    (corePce !== undefined && corePce.value >= 2.8) ||
    (fwdInfl !== undefined && fwdInfl.value >= 2.5);
  const liquidityExpanding =
    m2 !== undefined &&
    m2.value >= 2.0 &&
    netLiq?.delta4wBillions !== undefined &&
    netLiq.delta4wBillions > -50;

  const allocations = computeDynamicPortfolioAllocation({
    stance,
    riskAppetiteScore,
    vnErpPct: vnErp?.erpPct,
    dualConfirmation,
    capitulationSignal,
    highInflationPressure,
    liquidityExpanding,
    riskOnBlocked: realYield !== undefined && realYield.value >= 2.2,
    macroStrength: Math.max(0, Math.min(1, (macroCoreScore - 50) / 12)),
    trendWeakness,
  });

  const favoredAssets: string[] = [...(sectorRotation?.leadingSectors.slice(0, 2) ?? [])];
  const watchAssets: string[] = [];
  const avoidAssets: string[] = [];

  if (stance === 'defensive_recession' || stance === 'cautious') {
    favoredAssets.unshift('Tiền gửi kỳ hạn / Trái phiếu lãi suất thực dương (nhóm ít biến động)');
    watchAssets.push('Nhóm cổ phiếu vốn hóa lớn VN30 định giá P/E thấp khi lấy lại đường MA200');
    avoidAssets.push('Vị thế đòn bẩy cao ở nhóm cổ phiếu đã gãy xu hướng MA200');
  } else {
    favoredAssets.push(
      `Nhóm doanh nghiệp P/E thấp, nợ vay thấp, dòng tiền cổ tức ổn định${
        vni?.peRatio && vni.peRatio <= 12.2 ? ` (P/E thị trường hiện ${vni.peRatio.toFixed(1)}x)` : ''
      }`,
    );
    watchAssets.push(
      `Tài sản số vốn hóa lớn (nhạy với Thanh khoản ròng Fed ${
        netLiq ? `$${(netLiq.netLiquidityBillions / 1000).toFixed(2)}T` : ''
      } & M2 ${m2 ? `+${m2.value.toFixed(1)}%` : 'mở rộng'})`,
    );
    watchAssets.push('Vàng nhẫn 9999 (kênh nhạy với lạm phát & biến động tỷ giá)');

    if (vniTrend && !vniTrend.aboveMa200) {
      avoidAssets.push('Rủi ro biến động cao khi VN-Index chưa vượt lại đường trung bình dài hạn MA200');
    }
    for (const lag of sectorRotation?.laggingSectors.slice(0, 1) ?? []) {
      avoidAssets.push(lag);
    }
    if (
      sjcGold &&
      isFreshGoldComparison(sjcGold, gold, usdVnd, now) &&
      sjcGold.premiumVsWorldMillionVnd &&
      sjcGold.premiumVsWorldMillionVnd >= 15
    ) {
      avoidAssets.push(
        `Vàng miếng SJC đang chênh lệch rộng so với giá thế giới quy đổi (+${sjcGold.premiumVsWorldMillionVnd.toFixed(1)} tr/lượng)`,
      );
    } else if (usdVnd && usdVnd.price >= VN_MACRO_CALIBRATION.usdVndCompassAvoidWarn) {
      avoidAssets.push(
        `Nhóm nhạy cảm chi phí vốn ngoại tệ khi tỷ giá USD/VND (${Math.round(usdVnd.price).toLocaleString('en-US')}₫) neo cao`,
      );
    }
  }

  return {
    riskAppetiteScore,
    stance,
    stanceLabel,
    summary,
    ...(netLiq
      ? {
          netLiquidityBillions: netLiq.netLiquidityBillions,
          ...(netLiq.delta4wBillions !== undefined
            ? { netLiquidityDelta4wBillions: netLiq.delta4wBillions }
            : {}),
        }
      : {}),
    ...(recessionProb12m !== undefined ? { recessionProb12m } : {}),
    ...(vni?.peRatio !== undefined ? { vnIndexPe: vni.peRatio } : {}),
    ...(vnErp ? { vnErpPct: vnErp.erpPct } : {}),
    ...(usErp ? { usErpPct: usErp.erpPct } : {}),
    ...(vnUsYieldSpreadBps !== undefined ? { vnUsYieldSpreadBps } : {}),
    ...(polyMacro ? { polymarketFedSummary: `${polyMacro.fedActionLabel} (${polyMacro.fedContractTitle})` } : {}),
    ...(breadth
      ? {
          vnBreadthMa50Pct: breadth.aboveMa50Pct,
          vnBreadthMa200Pct: breadth.aboveMa200Pct,
        }
      : {}),
    ...(vixTermRatio !== undefined ? { vixTermRatio } : {}),
    ...(capitulationSignal ? { capitulationSignal, capitulationLabel } : {}),
    ...(dualConfirmation ? { dualConfirmation, dualConfirmationLabel } : {}),
    factorPillars,
    ...(marketConfirmations.length > 0 ? { marketConfirmations } : {}),
    ...(sectorRotation ? { sectorRotation } : {}),
    allocations,
    favoredAssets,
    watchAssets,
    avoidAssets,
    signals,
  };
}
