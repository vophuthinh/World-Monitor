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
  /** Monthly Index of Industrial Production (IIP) YoY expansion benchmark (%). */
  iipBenchmarkPct: 8.0,
  iipWarnBelowPct: 3.5,
  /** Monthly merchandise trade surplus benchmark ($B). */
  monthlyTradeSurplusBenchmarkB: 1.5,
  /** Monthly international visitor arrivals healthy benchmark (million arrivals). */
  visitorsMonthlyBenchmarkMillion: 1.5,
  /** ASEAN structural export openness benchmark (% of GDP). */
  exportsGdpBenchmarkPct: 75.0,

  /** CPI empirical Z-score center & scale (%). */
  cpiZCenterPct: 3.9,
  cpiZScalePct: 0.75,

  /**
   * One centre per variable: the neutral level used by the score, the z-score, the compass and the
   * displayed benchmark alike. Status is "good" on the healthy side of the centre, "warn" past the warn
   * level, and every warning flag fires exactly when the status is "warn".
   */
  /** USD/VND (late-2026 SBV ±5% band regime). */
  usdVndCenter: 26_150,
  usdVndScale: 500,
  usdVndWarnAbove: 26_350,

  /** VND overnight interbank rate (%). */
  interbankCenterPct: 5.2,
  interbankScalePct: 2.2,
  interbankWarnAtPct: 6.5,
  sbvPolicyRefPct: 4.5,

  /** Real GDP growth (%): neutral between the 5.5% warn floor and the 6.8% target. */
  gdpScoreCenterPct: 6.0,
  gdpWarnBelowPct: 5.5,

  /** VN-Index equity risk premium vs VN 10Y (%). */
  erpCenterPct: 1.8,
  erpScalePct: 2.0,
  erpWarnBelowPct: 1.0,

  /** External & structural balance sheet benchmarks. */
  cabSafeSurplusPct: 2.0,
  fdiBenchmarkPct: 3.5,
  /** Monthly realized/disbursed FDI healthy pace ($B/month). */
  disbursedFdiMonthlyBenchmarkB: 1.8,
  disbursedFdiWarnBelowB: 1.0,
  /** 12–13M commercial bank deposit rate equilibrium & tightening thresholds (%). */
  depositRate12mCenterPct: 5.6,
  depositRate12mScalePct: 1.4,
  depositRate12mWarnAtPct: 7.2,
  /** Banking system YoY deposit growth equilibrium & funding squeeze floor (%). */
  systemDepositGrowthCenterPct: 11.5,
  systemDepositGrowthScalePct: 4.0,
  systemDepositGrowthWarnBelowPct: 6.5,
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
