/**
 * Centralized Macroeconomic Benchmarks & Calibration Centers (Vietnam & US).
 *
 * Keeping all policy targets, equilibrium centers, and smooth-scoring inflection
 * thresholds in one place prevents magic-number drift across `vietnam.ts`, `us.ts`,
 * and `compass.ts`. Revisit periodically as SBV / Fed structural regimes evolve.
 * Last calibrated: December 2026 (USD/VND interbank ~26,075, VCB sell ~26,280,
 * SBV OMO/refi ~4.5%, VN overnight interbank ~5.3%, Quốc hội CPI ceiling 4.5%).
 */

/** Quốc hội full-year / YTD average CPI target ceiling (%). */
export const VN_CPI_TARGET_PCT = 4.5;

export const VN_MACRO_CALIBRATION = {
  /** Quốc hội / IMF structural real GDP growth benchmark (%). */
  gdpBenchmarkPct: 6.8,
  /** S&P Global Manufacturing PMI expansion threshold (pts). */
  pmiExpansionPts: 50.0,
  /** World Bank manufacturing value-added growth benchmark (%). */
  manufacturingBenchmarkPct: 8.0,
  /** Monthly merchandise trade surplus benchmark ($B). */
  monthlyTradeSurplusBenchmarkB: 1.5,
  /** ASEAN structural export openness benchmark (% of GDP). */
  exportsGdpBenchmarkPct: 75.0,

  /** CPI empirical Z-score center & scale (%). */
  cpiZCenterPct: 3.9,
  cpiZScalePct: 0.75,

  /** USD/VND reference & stress calibration (late-2026 SBV ±5% band regime). */
  usdVndBenchmark: 25_850,
  usdVndGoodMax: 25_950,
  usdVndWatchMax: 26_350,
  usdVndPressureWarn: 25_950,
  usdVndCompassAvoidWarn: 26_000,
  usdVndZCenter: 25_850,
  usdVndZScale: 450,
  usdVndScoreCenter: 26_150,
  usdVndScoreScale: 500,
  usdVndCompassCenter: 26_150,
  usdVndCompassScale: 450,

  /** VND overnight interbank & SBV policy rate calibration (%). */
  interbankEquilibriumPct: 4.5,
  interbankZCenterPct: 5.2,
  interbankZScalePct: 2.2,
  interbankScoreCenterPct: 6.2,
  interbankScoreScalePct: 2.2,
  interbankCompassCenterPct: 5.2,
  interbankCompassScalePct: 2.0,
  sbvPolicyRefPct: 4.5,

  /** External & structural balance sheet benchmarks. */
  cabSafeSurplusPct: 2.0,
  fdiBenchmarkPct: 3.5,
  creditGdpSensitivePct: 130.0,
  unemploymentCeilingPct: 2.5,
  erpAttractivePct: 2.5,
} as const;

export const US_MACRO_BENCHMARKS = {
  gdpTrendPct: 2.1,
  retailSalesPct: 3.5,
  indproPct: 1.5,
  newOrderPct: 2.0,
  corePceTargetPct: 2.0,
  cpiTargetPct: 2.0,
  ppiBenchmarkPct: 2.5,
  fwdInflationAnchorPct: 2.25,
  fedNeutralRatePct: 3.25,
  nairuPct: 4.2,
  curveRecessionPct: 0.0,
  sp500ErpBenchmarkPct: 1.0,
} as const;
