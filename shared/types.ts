export type PointLayerId =
  | 'vessels'
  | 'cyberThreats'
  | 'gpsOutages'
  | 'earthquakes'
  | 'natural'
  | 'geopolitics'
  | 'aiDatacenters'
  | 'chokepoints'
  | 'nuclear'
  | 'financeCenters'
  | 'sovereignty'
  | 'weatherStation';

export type SeverityLevel = 'low' | 'medium' | 'high' | 'critical' | 'info';


export type CollectorId =
  | 'maritime-vessels'
  | 'imf-portwatch'
  | 'cyber-threats'
  | 'gps-outages'
  | 'cloudflare-radar'
  | 'earthquakes'
  | 'natural-events'
  | 'geopolitics-gdelt'
  | 'space-weather'
  | 'vietnam-env'
  | 'markets-crypto'
  | 'macro-worldbank'
  | 'polymarket'
  | 'google-trends'
  | 'world-attention'
  | 'rss-news'
  | 'tech-cyber'
  | 'policy-legal'
  | 'hpt-intel'
  | 'tech-events'
  | 'ai-bubble'
  | 'ai-forecasts'
  | 'ai-sitrep';

export interface GeoPointFeature {
  id: string;
  layer: PointLayerId;
  title: string;
  subtitle?: string;
  category: string;
  severity: SeverityLevel;
  lat: number;
  lon: number;
  timestamp: number; // Unix ms (0 for timeless static registries)
  source: string;
  url?: string;
  heading?: number;
  magnitude?: number;
  meta: Record<string, string | number | boolean | null>;
}

export interface SpaceWeatherKpBar {
  timeTag: string;
  kp: number;
}

export interface SpaceWeatherSnapshot {
  kpCurrent: number;
  kpMax24h: number;
  kpHistory24h: SpaceWeatherKpBar[];
  gScale: number;
  rScale: number;
  sScale: number;
  forecastGScale24h?: number;
  forecastRMinorProbPct?: number;
  forecastRMajorProbPct?: number;
  forecastSProbPct?: number;
  solarWindSpeedKms?: number;
  imfBtNt?: number;
  imfBzNt?: number;
  solarFluxF107?: number;
  observedAt: number;
  updatedAt: number;
}

export interface CloudflareRadarOutageItem {
  id: string;
  description: string;
  descriptionVi?: string;
  cause: string;
  causeLabelVi: string;
  outageType: string;
  locations: Array<{ code: string; name: string }>;
  asns: Array<{ asn: number; name: string }>;
  startDate: number;
  endDate: number | null;
  ongoing: boolean;
  linkedUrl?: string;
  isVietnamOrAsean: boolean;
}

export interface CloudflareRadarAnomalyItem {
  uuid: string;
  type: 'LOCATION' | 'ASN' | 'ORIGIN';
  status: string;
  targetLabel: string;
  countryCode?: string;
  asn?: number;
  startDate: number;
  endDate: number | null;
  ongoing: boolean;
  outageId?: string;
  isVietnamOrAsean: boolean;
}

export interface CloudflareRadarBgpHijackItem {
  id: number;
  hijackerAsn: number;
  hijackerOrg: string;
  hijackerCountry: string;
  victimAsns: number[];
  victimOrgs: string[];
  victimCountries: string[];
  prefixes: string[];
  confidenceScore: number;
  rpkiInvalid: boolean;
  detectedAt: number;
  ongoing: boolean;
  isVietnamInvolved: boolean;
}

export interface CloudflareRadarBgpLeakItem {
  id: number;
  leakAsn: number;
  leakOrg: string;
  countries: string[];
  prefixCount: number;
  peerCount: number;
  detectedAt: number;
  ongoing: boolean;
}

export interface CloudflareRadarShareRow {
  label: string;
  labelVi?: string;
  code?: string;
  sharePct: number;
}

export interface CloudflareRadarVnTelemetry {
  humanPct: number;
  botPct: number;
  l3ProtocolPct: {
    tcp: number;
    udp: number;
    icmp: number;
    gre: number;
  };
  l7AttackOrigins: CloudflareRadarShareRow[];
  l7TargetIndustries: CloudflareRadarShareRow[];
  aiCrawlers: CloudflareRadarShareRow[];
  lastUpdated?: number;
}

export interface CloudflareRadarTopDomain {
  rank: number;
  domain: string;
  category?: string;
}

export interface IodaOutageEvent {
  id: string;
  location: string;
  locationName: string;
  datasource: string;
  startTime: number;
  durationSec: number;
  score: number;
}

export interface IodaVietnamTelemetry {
  bgpPrefixes?: number;
  bgpDeltaPct?: number;
  activeSlash24s?: number;
  slash24DeltaPct?: number;
  medianLatencyMs?: number;
  p90LatencyMs?: number;
  packetLossPct?: number;
  googleSearchRatioPct?: number;
  googleTrafficAlert?: boolean;
  events: IodaOutageEvent[];
  updatedAt: number;
  retained?: boolean;
}

export interface CloudflareRadarSnapshot {
  configured: boolean;
  outages: CloudflareRadarOutageItem[];
  anomalies: CloudflareRadarAnomalyItem[];
  bgpHijacks: CloudflareRadarBgpHijackItem[];
  bgpLeaks: CloudflareRadarBgpLeakItem[];
  vnTelemetry: CloudflareRadarVnTelemetry | null;
  vnTopDomains: CloudflareRadarTopDomain[];
  iodaVn?: IodaVietnamTelemetry;
  updatedAt: number;
  retained?: boolean;
}

export interface MarketQuote {
  symbol: string;
  name: string;
  group: 'index' | 'commodity' | 'fx';
  price: number;
  changePercent24h: number | null;
  unit?: string;
  sparkline?: number[];
  ma50?: number;
  ma200?: number;
  rsi14?: number;
  peRatio?: number;
  pbRatio?: number;
  close52wLow?: number;
  close52wHigh?: number;
  volumeVs90dRatio?: number;
  valuationSource?: string;
  valuationRetained?: boolean;
  valuationFetchedAt?: number;
  retained?: boolean;
  observedAt?: number;
  /** Set while an intraday exchange feed is updating the price. */
  liveAt?: number;
  updatedAt: number;
  source: string;
}

export interface VnGoldQuote {
  code: string;
  name: string;
  buyPerLuongMillionVnd: number;
  sellPerLuongMillionVnd: number;
  spreadMillionVnd: number;
  changeBuyPercent: number;
  changeSellPercent: number;
  worldParityPerLuongMillionVnd?: number;
  premiumVsWorldMillionVnd?: number;
  worldParityRetained?: boolean;
  updatedLabel?: string;
  observedAt?: number;
  updatedAt: number;
  source: string;
  retained?: boolean;
}

export interface Vn30StockQuote {
  symbol: string;
  name: string;
  sector: string;
  /** Dividend/split adjusted (same basis as ma50 / ma200). */
  priceThousandVnd: number;
  /** Traded close of the observed session; shown to users when available. */
  closeThousandVnd?: number;
  changePercent: number | null;
  volume: number | null;
  sparkline: number[];
  ma50?: number;
  ma200?: number;
  rsi14?: number;
  observedAt?: number;
  liveAt?: number;
  updatedAt: number;
  retained?: boolean;
}

export type FredMacroSource = 'FRED' | 'NY Fed' | 'US Treasury' | 'BIS';

export type CentralBankCode = 'US' | 'XM' | 'CN' | 'JP' | 'GB';

export interface CentralBankPolicyRate {
  code: CentralBankCode;
  bank: string;
  countryVi: string;
  ratePct: number;
  prevRatePct?: number;
  changeBps?: number;
  date: string;
  source: 'BIS';
  updatedAt: number;
  retained?: boolean;
}

export interface FredMacroMetric {
  id: string;
  label: string;
  subtitle: string;
  value: number;
  change: number;
  delta4w?: number;
  zScore?: number;
  unit: string;
  date: string;
  frequency?: 'monthly';
  pillar?: 'growth' | 'inflation' | 'monetary' | 'market' | 'leading';
  benchmarkLabel?: string;
  benchmarkValue?: number;
  avg3Observations?: number;
  avg12Observations?: number;
  trendSlope?: number;
  alertBadge?: string;
  source?: FredMacroSource;
  fetchedAt?: number;
  retained?: boolean;
  sparkline: number[];
}

export interface VnFuelQuote {
  code: string;
  name: string;
  zone1Vnd: number;
  zone2Vnd?: number;
  changeVnd?: number | null;
  unit: 'đ/lít';
  source: string;
  priceDate?: string;
  updatedAt: number;
  retained?: boolean;
}

export interface MarketOhlcBar {
  /** Trading session date YYYY-MM-DD (UTC/exchange day). */
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface VnStockFundamentals {
  symbol: string;
  companyName: string;
  exchange?: string;
  industry?: string;
  marketCapBillionVnd?: number;
  peRatio?: number;
  pbRatio?: number;
  evEbitda?: number;
  epsVnd?: number;
  bookValueVnd?: number;
  roePct?: number;
  roaPct?: number;
  dividendYieldPct?: number;
  beta5y?: number;
  freeFloatPct?: number;
  volumeVs10dRatio?: number;
  revenue5yGrowthPct?: number;
  netIncome5yGrowthPct?: number;
  scores?: {
    valuation: number;
    growth: number;
    performance: number;
    health: number;
    dividend: number;
  };
}

export interface MarketChartSeries {
  symbol: string;
  name: string;
  unit?: string;
  bars: MarketOhlcBar[];
  fundamentals?: VnStockFundamentals;
  observedAt?: number;
  updatedAt: number;
  retained?: boolean;
}

export interface HoseForeignFlowLeader {
  symbol: string;
  name: string;
  sector?: string;
  netValueBillionVnd: number;
  changePercent: number | null;
}

export interface HoseSectorFlowItem {
  id: string;
  name: string;
  tradedValueBillionVnd: number;
  foreignNetBillionVnd: number;
  changePercentWeighted: number;
  advances: number;
  declines: number;
  stockCount: number;
  /** Turnover-weighted net pressure of the sector. */
  netPressurePct?: number;
}

/** HOSE breadth from adjusted daily closes. */
export interface HoseBreadth {
  asOf: string;
  symbols: number;
  aboveMa20Pct?: number;
  aboveMa50Pct?: number;
  aboveMa200Pct?: number;
  newHigh52w: number;
  newLow52w: number;
}

export type VnStockExchangeId = 'HOSE' | 'HNX' | 'UPCOM';

export type VnDerivativeAlias = 'VN30F1M' | 'VN30F2M' | 'VN30F1Q' | 'VN30F2Q';

export interface VnDerivativeContract {
  alias: VnDerivativeAlias;
  contractCode: string;
  underlyingSymbol: 'VN30';
  lastTradingDate: string;
  daysToExpiry: number;
  matchedPrice?: number;
  refPrice?: number;
  changePct?: number;
  basisPts?: number;
  basisPct?: number;
  openInterest?: number;
  volume?: number;
  foreignBuyContracts?: number;
  foreignSellContracts?: number;
  foreignNetContracts?: number;
}

export interface VnDerivativesSnapshot {
  vn30Spot?: number;
  vn30ChangePct?: number;
  contracts: VnDerivativeContract[];
}

export interface VnExtraExchangeSummary {
  exchange: 'HNX' | 'UPCOM';
  indexValue?: number;
  changePct?: number;
  totalValueBillionVnd?: number;
  advances?: number;
  declines?: number;
  unchanged?: number;
  ceiling?: number;
  floor?: number;
  foreignNetBillionVnd?: number;
}

export interface VnScreenerStock {
  symbol: string;
  name: string;
  exchange?: VnStockExchangeId;
  sector?: string;
  priceThousandVnd: number;
  changePercent: number | null;
  tradedValueBillionVnd: number;
  foreignNetBillionVnd: number;
  activeBuyPct?: number;
  netPressurePct?: number;
  flowScore?: number;
  roePct?: number;
  roaPct?: number;
  ebitMarginPct?: number;
  debtToEquity?: number;
  dividendYieldPct?: number;
  marketCapBillionVnd?: number;
}

export interface HoseMicrostructureSnapshot {
  indexValue: number;
  changePercent: number | null;
  advances: number;
  declines: number;
  unchanged: number;
  ceiling: number;
  floor: number;
  matchedValueBillionVnd: number;
  putThroughValueBillionVnd: number;
  totalValueBillionVnd: number;
  foreignBuyBillionVnd: number;
  foreignSellBillionVnd: number;
  foreignNetBillionVnd: number;
  foreignParticipationPct?: number;
  activeBuyPct?: number;
  topForeignNetBuy: HoseForeignFlowLeader[];
  topForeignNetSell: HoseForeignFlowLeader[];
  sectorFlows: HoseSectorFlowItem[];
  screenerStocks?: VnScreenerStock[];
  derivatives?: VnDerivativesSnapshot;
  extraExchanges?: VnExtraExchangeSummary[];
  breadth?: HoseBreadth;
  observedAt?: number;
  updatedAt: number;
  source: string;
  retained?: boolean;
}

export interface CryptoDerivativesItem {
  symbol: 'BTC' | 'ETH' | 'SOL';
  markPriceUsd: number;
  /** 8-hour perpetual funding rate in percent (e.g. 0.01 = 0.01%). */
  fundingRate8hPct: number;
  /** Annualized 3x/day funding rate in percent. */
  fundingAnnualizedPct: number;
  /** Perpetual mark vs spot index basis in bps. */
  markIndexBasisBps?: number;
  openInterestBillionUsd?: number;
  longShortAccountRatio?: number;
  longAccountPct?: number;
}

export interface StablecoinSupplySnapshot {
  totalSupplyBillionUsd: number;
  change7dBillionUsd?: number;
  change7dPct?: number;
  change30dBillionUsd?: number;
  change30dPct?: number;
  observedAt?: number;
}

export interface CryptoDerivativesSnapshot {
  contracts: CryptoDerivativesItem[];
  stablecoinSupply?: StablecoinSupplySnapshot;
  updatedAt: number;
  retained?: boolean;
}

export interface CryptoQuote {
  id: string;
  symbol: string;
  name: string;
  priceUsd: number;
  changePercent24h: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  updatedAt: number;
  marketDataFetchedAt?: number;
  retained?: boolean;
}

export interface FearGreedSnapshot {
  value: number;
  classification: string;
  updatedAt: number;
  retained?: boolean;
}

export interface MacroCountryIndicator {
  countryCode: string;
  countryName: string;
  regionLabel: string;
  isVietnam?: boolean;
  gdpGrowthPct: number | null;
  gdpPrevPct?: number | null;
  gdpGrowthYear: number | null;
  gdpCurrentUsd: number | null;
  gdpCurrentYear: number | null;
  cpiInflationPct: number | null;
  cpiPrevPct?: number | null;
  cpiYear: number | null;
  manufacturingGrowthPct?: number | null;
  manufacturingYear?: number | null;
  exportsPctGdp?: number | null;
  exportsYear?: number | null;
  fdiPctGdp?: number | null;
  fdiYear?: number | null;
  unemploymentPct?: number | null;
  unemploymentYear?: number | null;
  currentAccountPctGdp?: number | null;
  currentAccountYear?: number | null;
  creditPctGdp?: number | null;
  creditYear?: number | null;
  realInterestRatePct?: number | null;
  realInterestYear?: number | null;
  retained?: boolean;
}

export type EconomicRegime =
  | 'soft_landing'
  | 'overheating'
  | 'early_slowdown'
  | 'stagflation_risk';

export type MacroQuadrant =
  | 'Q1_GOLDILOCKS'
  | 'Q2_REFLATION'
  | 'Q3_STAGFLATION'
  | 'Q4_DEFLATION';

export interface MacroPillarMetric {
  id: string;
  name: string;
  actual: number;
  unit: string;
  benchmarkLabel: string;
  benchmarkValue: number;
  deltaVsBenchmark: number;
  zScore?: number;
  trendSlope?: number;
  trendLabel?: string;
  periodLabel: string;
  sourceLabel?: string;
  retained?: boolean;
  fetchedAt?: number;
  /** false = shown for reference only, not part of the pillar score. */
  scored?: boolean;
  status: 'good' | 'watch' | 'warn';
}

export interface MacroPillarGroup {
  id: 'growth' | 'inflation' | 'monetary';
  title: string;
  score: number;
  metrics: MacroPillarMetric[];
}

export interface ExpiredMacroMetricNotice {
  id: string;
  label: string;
  sourceLabel: string;
  periodLabel?: string;
  lastValueLabel?: string;
  fetchedAt?: number;
}

export interface EconomyHealthReport {
  id: 'VN' | 'US';
  title: string;
  subtitle: string;
  compositeScore: number;
  regime?: EconomicRegime;
  regimeLabel: string;
  regimeSummary: string;
  quadrant?: MacroQuadrant;
  quadrantLabel?: string;
  growthZ?: number;
  inflationZ?: number;
  recessionProb12m?: number;
  pillars: MacroPillarGroup[];
  expiredMetrics?: ExpiredMacroMetricNotice[];
  warningFlags: Array<{
    severity: 'critical' | 'warn' | 'good';
    text: string;
  }>;
}

export type InvestmentStance =
  | 'risk_on'
  | 'selective_growth'
  | 'cautious'
  | 'defensive_recession';

export interface LeadingCompassSignal {
  id: string;
  label: string;
  category:
  | 'liquidity'
  | 'credit_rates'
  | 'cycle_tech'
  | 'recession_watch'
  | 'market_trend'
  | 'valuation_breadth';
  valueDisplay: string;
  subtext: string;
  signalBadge: string;
  tone: 'bullish' | 'neutral' | 'bearish';
}

export interface PortfolioAllocationSlice {
  id: 'equities' | 'cash_bonds' | 'gold' | 'crypto';
  label: string;
  weightPct: number;
  note: string;
  colorHex: string;
}

export type VietnamMacroPulseFieldKey =
  | 'vn10yYieldPct'
  | 'interbankRatePct'
  | 'interbankTermRatePct'
  | 'sbvPolicyRatePct'
  | 'monthlyCpiPct'
  | 'ytdAvgCpiPct'
  | 'ytdCoreCpiPct'
  | 'manufacturingPmi'
  | 'quarterlyGdpPct'
  | 'tradeBalanceBillionUsd'
  | 'ytdTradeBalanceBillionUsd'
  | 'vcbSellUsdVnd'
  | 'sp500PeRatio'
  | 'iipYoyPct'
  | 'disbursedFdiBillionUsd'
  | 'registeredFdiBillionUsd'
  | 'depositRate12mPct'
  | 'systemDepositGrowthPct'
  | 'internationalVisitorsThousand';

export interface MacroFieldMeta {
  source: string;
  period?: string;
  fetchedAt: number;
  retained?: boolean;
}

export interface VietnamLiveMacroPulse {
  vn10yYieldPct?: number;
  /** VND overnight interbank rate. */
  interbankRatePct?: number;
  /** Longer-tenor (e.g. 1W WiChart / TE) interbank figure, shown for reference and never scored. */
  interbankTermRatePct?: number;
  sbvPolicyRatePct?: number;
  monthlyCpiPct?: number;
  monthlyCpiPrevPct?: number;
  ytdAvgCpiPct?: number;
  ytdCoreCpiPct?: number;
  ytdCpiMonths?: number;
  manufacturingPmi?: number;
  manufacturingPmiPrev?: number;
  quarterlyGdpPct?: number;
  quarterlyGdpPrevPct?: number;
  tradeBalanceBillionUsd?: number;
  ytdTradeBalanceBillionUsd?: number;
  vcbSellUsdVnd?: number;
  sp500PeRatio?: number;
  /** Monthly Index of Industrial Production (IIP) YoY growth (%). */
  iipYoyPct?: number;
  /** Monthly realized/disbursed FDI ($B). */
  disbursedFdiBillionUsd?: number;
  /** Monthly total registered FDI ($B). */
  registeredFdiBillionUsd?: number;
  /** 12–13M commercial bank deposit rate across major JSBs (%). */
  depositRate12mPct?: number;
  /** YoY banking system deposit growth (%). */
  systemDepositGrowthPct?: number;
  /** Monthly international visitor arrivals (thousand persons). */
  internationalVisitorsThousand?: number;
  fieldMeta?: Partial<Record<VietnamMacroPulseFieldKey, MacroFieldMeta>>;
  updatedAt: number;
}

export interface CompassFactorPillar {
  id: 'liquidity' | 'credit_recession' | 'valuation_erp' | 'trend_breadth' | 'fx_volatility';
  label: string;
  weightPct: number;
  score: number;
  hasData?: boolean;
  inputCount?: number;
}

export interface SectorRotationRecommendation {
  quadrant: MacroQuadrant;
  phaseTitle: string;
  leadingSectors: string[];
  laggingSectors: string[];
}

export interface InvestmentCompassReport {
  riskAppetiteScore: number;
  stance: InvestmentStance;
  stanceLabel: string;
  summary: string;
  netLiquidityBillions?: number;
  netLiquidityDelta4wBillions?: number;
  recessionProb12m?: number;
  vnIndexPe?: number;
  vnErpPct?: number;
  usErpPct?: number;
  vnUsYieldSpreadBps?: number;
  polymarketFedSummary?: string;
  vnBreadthMa50Pct?: number;
  vnBreadthMa200Pct?: number;
  vixTermRatio?: number;
  capitulationSignal?: boolean;
  capitulationLabel?: string;
  dualConfirmation?: 'confirmed_bull' | 'macro_bull_trend_weak' | 'macro_weak_trend_bull' | 'confirmed_bear';
  dualConfirmationLabel?: string;
  marketConfirmations?: Array<{ market: 'VN' | 'US'; macroScore: number; trendAboveMa200: boolean; label: string }>;
  factorPillars?: CompassFactorPillar[];
  sectorRotation?: SectorRotationRecommendation;
  allocations: PortfolioAllocationSlice[];
  favoredAssets: string[];
  watchAssets: string[];
  avoidAssets: string[];
  signals: LeadingCompassSignal[];
}

export interface DataCrossCheckSide {
  value: number;
  source: string;
  /** ISO date the source computed the figure for, when it says so. */
  asOf?: string;
}

export interface DataCrossCheck {
  id: string;
  label: string;
  primary: DataCrossCheckSide;
  secondary: DataCrossCheckSide;
  diffPct: number;
  mismatch: boolean;
  stale?: boolean;
}

export interface UsCrudeInventoryPulse {
  period: string;
  commercialMbbl: number;
  changeMbbl?: number;
  sprMbbl?: number;
  sprChangeMbbl?: number;
  updatedAt: number;
  retained?: boolean;
}

export type VietnamYieldTenorCode = '1Y' | '2Y' | '3Y' | '5Y' | '7Y' | '10Y' | '15Y' | '20Y';

export interface VietnamYieldCurveTenor {
  tenor: VietnamYieldTenorCode;
  years: number;
  parYieldPct?: number;
  spotYieldPct: number;
}

export interface VietnamYieldCurveSnapshot {
  tenors: VietnamYieldCurveTenor[];
  y2Pct?: number;
  y5Pct?: number;
  y10Pct?: number;
  y15Pct?: number;
  slope10y2yBps?: number;
  vn10yMinusUs10yBps?: number;
  curveShape: 'normal' | 'flat' | 'inverted';
  asOf?: string;
  source: string;
  updatedAt: number;
  retained?: boolean;
}

export type SbvBandPosture = 'comfortable' | 'watch' | 'intervention_zone' | 'at_ceiling';

export interface VietnamSbvFxBandSnapshot {
  centralRateVnd: number;
  ceilingVnd: number;
  floorVnd: number;
  bandPct: 5;
  commercialSellVnd?: number;
  marketUsdVnd?: number;
  effectiveRateVnd?: number;
  distanceToCeilingVnd?: number;
  distanceToCeilingPct?: number;
  upperBandUtilizationPct?: number;
  posture: SbvBandPosture;
  asOf?: string;
  source: string;
  updatedAt: number;
  retained?: boolean;
}

export type VnCorporateActionKind =
  | 'cash_dividend'
  | 'stock_dividend'
  | 'agm'
  | 'issue_listing'
  | 'other';

export interface VnCorporateActionEvent {
  id: string;
  symbol: string;
  kind: VnCorporateActionKind;
  typeLabel: string;
  note: string;
  exRightDate?: string;
  recordDate?: string;
  executionDate?: string;
  disclosureDate?: string;
  cashVndPerShare?: number;
  ratioLabel?: string;
  isUpcoming: boolean;
}

export interface VnInsiderTransactionItem {
  id: string;
  symbol: string;
  date: string;
  action: 'buy' | 'sell' | 'other';
  status: 'registered' | 'completed';
  actorSummary: string;
  title: string;
  volumeShares?: number;
  url?: string;
}

export interface VnQuarterlyFinancialBar {
  periodLabel: string;
  fiscalDate: string;
  reportKind: 'quarter' | 'annual' | 'plan';
  /** Set when the figure was read from the issuer's own audited report rather than a data vendor. */
  sourceUrl?: string;
  /** The AGM target for the same year, kept on the actual so the two share one column. */
  planRevenueBillionVnd?: number;
  planNetProfitBillionVnd?: number;
  revenueBillionVnd?: number;
  netProfitBillionVnd?: number;
  revenueYoyPct?: number;
  netProfitYoyPct?: number;
}

export interface VnMarketCorporateCalendar {
  upcomingEvents: VnCorporateActionEvent[];
  recentEvents: VnCorporateActionEvent[];
  insiderDeals: VnInsiderTransactionItem[];
  updatedAt: number;
  retained?: boolean;
}

export interface VnSymbolCorporateIntel {
  symbol: string;
  events: VnCorporateActionEvent[];
  insiderDeals: VnInsiderTransactionItem[];
  financials: VnQuarterlyFinancialBar[];
  financialMode: 'quarterly' | 'annual_and_plan' | 'none';
  /** A source did not answer: empty lists here do not mean there is nothing. */
  incomplete?: boolean;
  updatedAt: number;
}

export interface MarketSnapshot {
  crossChecks?: DataCrossCheck[];
  quotes: MarketQuote[];
  crypto: CryptoQuote[];
  fearGreed: FearGreedSnapshot | null;
  macro: MacroCountryIndicator[];
  vnGold?: VnGoldQuote[];
  vnFuel?: VnFuelQuote[];
  usCrudeInventory?: UsCrudeInventoryPulse;
  vnYieldCurve?: VietnamYieldCurveSnapshot;
  vnSbvFxBand?: VietnamSbvFxBandSnapshot;
  vnCorporateCalendar?: VnMarketCorporateCalendar;
  vn30?: Vn30StockQuote[];
  hoseMicrostructure?: HoseMicrostructureSnapshot;
  cryptoDerivatives?: CryptoDerivativesSnapshot;
  chartSeries?: MarketChartSeries[];
  fred?: FredMacroMetric[];
  centralBankRates?: CentralBankPolicyRate[];
  confirmedReleaseDates?: Record<string, string>;
  vnMacroPulse?: VietnamLiveMacroPulse;
  expiredMacroNotices?: { vn: ExpiredMacroMetricNotice[]; us: ExpiredMacroMetricNotice[] };
  updatedAt: number;
}

export type AqiBand = 'good' | 'moderate' | 'sensitive' | 'unhealthy' | 'hazardous';

/** Spread of the next-24h forecast across several weather models (Open-Meteo multi-model). */
export interface VietnamEnvEnsemble {
  models: number;
  tempMaxMeanC: number;
  tempMaxMinC: number;
  tempMaxMaxC: number;
  tempMinMeanC: number;
  rainMeanMm: number;
  rainMinMm: number;
  rainMaxMm: number;
  /** Models forecasting at least 1 mm in the window */
  wetModels: number;
  perModel: Array<{ model: string; tempMaxC: number; tempMinC: number; rainMm: number }>;
}

export interface VietnamEnvLocation {
  id: string;
  name: string;
  region: 'mainland' | 'maritime';
  lat: number;
  lon: number;
  tempC: number;
  tempMinC?: number;
  tempMaxC?: number;
  humidityPct?: number;
  precipMm?: number;
  rainProbPct?: number;
  uvIndex?: number;
  windKmh: number;
  windGustKmh: number;
  windDirDeg?: number;
  windDirLabel?: string;
  beaufortScale: number;
  waveHeightM?: number;
  wavePeriodS?: number;
  seaSurfaceTempC?: number;
  oceanCurrentKmh?: number;
  oceanCurrentDirectionDeg?: number;
  swellHeightM?: number;
  hourlyForecast?: Array<{ time: string; rainMm: number | null; windKmh: number | null }>;
  weatherCode: number;
  weatherLabel: string;
  stormWarning: boolean;
  usAqi?: number;
  pm25?: number;
  aqiBand?: AqiBand;
  ensemble?: VietnamEnvEnsemble;
}

export interface VietnamWeatherAlert {
  id: string;
  title: string;
  badge: string;
  severity: 'critical' | 'high' | 'medium';
  source: string;
  publishedAt: number;
  url: string;
  /** First lines of the bulletin body, when fetched from nchmf.gov.vn. */
  summary?: string;
}

export interface VietnamHydropowerReservoir {
  id: string;
  name: string;
  region: string;
  syncedAtLabel?: string;
  observedLabel: string;
  waterLevelM?: number;
  normalLevelM?: number;
  deadLevelM?: number;
  usefulStoragePct?: number;
  inflowM3s?: number;
  totalDischargeM3s?: number;
  spillwayDischargeM3s?: number;
  turbineDischargeM3s?: number;
  deepGatesOpen?: number;
  surfaceGatesOpen?: number;
  isSpilling: boolean;
}

export type MetarFlightCategory = 'VFR' | 'MVFR' | 'IFR' | 'LIFR' | 'UNKNOWN';

export interface VietnamAirportMetar {
  icaoId: string;
  name: string;
  flightCategory: MetarFlightCategory;
  tempC?: number;
  dewpointC?: number;
  windDirDeg?: number;
  windSpeedKt?: number;
  windGustKt?: number;
  visibility?: string;
  altimeterHpa?: number;
  observedAt?: number;
  rawOb: string;
}

export interface VietnamEnvSnapshot {
  locations: VietnamEnvLocation[];
  riverDischarge?: Array<{
    city: string;
    latitude: number;
    longitude: number;
    forecast: Array<{ date: string; dischargeM3s: number }>;
  }>;
  reservoirs?: VietnamHydropowerReservoir[];
  reservoirsRetained?: boolean;
  airports?: VietnamAirportMetar[];
  airportsRetained?: boolean;
  alerts?: VietnamWeatherAlert[];
  maxSeaGustKmh: number;
  maxWaveHeightM?: number;
  worstAqiCity?: string;
  worstAqi?: number;
  updatedAt: number;
}

export interface SpotWeatherHourlyPoint {
  time: string;
  tempC: number | null;
  rainMm: number | null;
  rainProbPct: number | null;
  windKmh: number | null;
}

export interface SpotWeatherResult {
  lat: number;
  lon: number;
  placeHint?: string;
  tempC: number;
  feelsLikeC?: number;
  humidityPct?: number;
  precipMm: number;
  rainProbPct?: number;
  uvIndex?: number;
  cloudCoverPct?: number;
  windKmh: number;
  windGustKmh: number;
  windDirDeg?: number;
  windDirLabel?: string;
  beaufortScale: number;
  weatherCode: number;
  weatherLabel: string;
  stormWarning: boolean;
  waveHeightM?: number;
  wavePeriodS?: number;
  seaSurfaceTempC?: number;
  hourly: SpotWeatherHourlyPoint[];
  observedAt: number;
}

export interface AiSitrepBullet {
  tag: string;
  text: string;
}

export interface AiSitrepForecastOutlook {
  horizon: string;
  domain: string;
  prediction: string;
  confidencePct?: number;
  triggerToWatch?: string;
}

export interface AiSitrepSnapshot {
  format?: 'daily-v2';
  headline: string;
  bullets: AiSitrepBullet[];
  forecastOutlooks?: AiSitrepForecastOutlook[];
  provider: 'groq-lpu' | 'requesty' | 'gemini' | 'deterministic';
  model: string;
  latencyMs: number;
  generatedAt: number;
}

export interface AiAskResponse {
  question: string;
  answer: string;
  provider: 'groq-lpu' | 'requesty' | 'gemini' | 'deterministic';
  model: string;
  latencyMs: number;
  answeredAt: number;
}

export type HptItemCategory =
  | 'exchange_filing' // HNX / UBCKNN / HĐQT / Cổ tức / Cổ đông nội bộ
  | 'bidding_project' // Đấu thầu (MST 0301447426 / MuaSắmCông / Báo Đấu thầu / Ngân hàng / Bộ ngành)
  | 'it_press_partner' // Báo CNTT (ICT/VietNamNet/VnEconomy Số/ATTT) + VINASA/VNISA + IBM/Microsoft/Cisco
  | 'press_social'; // Bing News, Báo Mới, F319/F247/Voz, Pháp lý/Thuế/SHTT

export type HptSentiment = 'positive' | 'negative' | 'neutral';

export interface HptCompanyItem {
  id: string;
  title: string;
  category: HptItemCategory;
  badge: string;
  source: string;
  publishedAt: number;
  dateLabel?: string;
  url: string;
  pdfUrl?: string;
  tbmtCode?: string;
  muasamcongUrl?: string;
  sentiment: HptSentiment;
  aiSummary?: string;
  aiVerified?: boolean;
}

export interface HptFundamentals {
  taxCode: '0301447426';
  peRatio?: number;
  pbRatio?: number;
  marketCapBillionVnd?: number;
  /** Date VNDirect computed market cap and P/B for. */
  valuationAsOf?: string;
  /** Date of the last P/E VNDirect published; peRatio is omitted when it is old. */
  peAsOf?: string;
  freeFloatPct?: number;
  dividendYieldPct?: number;
  ytdChangePct?: number;
  oneYearChangePct?: number;
  ceilingThousandVnd?: number;
  floorThousandVnd?: number;
  refThousandVnd?: number;
  taSignal?: string;
}

export interface HptStockSnapshot {
  symbol: 'HPT';
  exchange: 'UPCoM · HNX';
  companyName: string;
  priceThousandVnd: number;
  changePercent?: number;
  volume?: number;
  priceKind?: 'trade' | 'reference';
  highThousandVnd?: number;
  lowThousandVnd?: number;
  sparkline: number[];
  fundamentals?: HptFundamentals;
  hqLat: number;
  hqLon: number;
  updatedAt: number;
}

export interface HptCtDomainEntry {
  domain: string;
  kind: 'verified_asset' | 'suspicious_lookalike';
  riskScore: number;
  reasons: string[];
  issuer?: string;
  loggedAt?: string;
  dnsActive?: boolean;
  resolvedIp?: string;
}

export interface HptBrandRadarSummary {
  verifiedAssets: HptCtDomainEntry[];
  suspiciousLookalikes: HptCtDomainEntry[];
  scannedCertCount: number;
  updatedAt: number;
  /** Every query failed; these are earlier findings. */
  retained?: boolean;
  /** Some queries failed, so absence of a finding proves nothing. */
  partial?: boolean;
  /** crt.sh queries that answered, out of those sent; the first (`%.hpt.vn`) is the one that must answer. */
  queriesOk?: number;
  queriesTotal?: number;
  primaryOk?: boolean;
}

export interface HptInfostealerHistoryPoint {
  observedAt: number;
  dateKey: string;
  total: number;
  employees: number;
  users: number;
  thirdParties: number;
}

export interface HptInfostealerPosture {
  domain: 'hpt.vn';
  total: number;
  employees: number;
  users: number;
  thirdParties: number;
  deltaTotal: number;
  deltaEmployees: number;
  baselineDateKey?: string;
  exposedUrls: IocInfostealerUrlHit[];
  history: HptInfostealerHistoryPoint[];
  updatedAt: number;
  retained?: boolean;
}

export interface PublicProcurementTenderItem {
  tbmtCode: string;
  title: string;
  procuringEntity?: string;
  location?: string;
  statusLabel: string;
  countdownLabel?: string;
  closingTimeLabel?: string;
  postedDateLabel?: string;
  bidFieldLabel?: string;
  priceDisplay?: string;
  priceVnd?: number;
  muasamcongUrl: string;
  /** 0-100 similarity to packages HPT previously won (keywords, buyer, price, time left). */
  fitScore?: number;
  fitReasons?: string[];
}

export interface MuasamcongSystemStats {
  totalBidPlan?: number;
  totalValueBidPlanVnd?: number;
  totalBid?: number;
  totalValueBidVnd?: number;
  totalValueBidDisplay?: string;
  totalInvestor?: number;
  totalSystemUser?: number;
  totalViolateContractor?: number;
  totalUnreliableContractor?: number;
  onSchedulePct?: number;
}

export interface PublicProcurementSummary {
  muasamcongStats?: MuasamcongSystemStats | null;
  openIctTenders: PublicProcurementTenderItem[];
  muasamcongPortalUrl: string;
  retained?: boolean;
  updatedAt: number;
}

export interface HptCompanyIntelSnapshot {
  stock: HptStockSnapshot | null;
  items: HptCompanyItem[];
  sourceCount: number;
  stockRetained?: boolean;
  itemsRetained?: boolean;
  aiSentimentEnabled: boolean;
  brandRadar?: HptBrandRadarSummary;
  infostealerPosture?: HptInfostealerPosture;
  publicProcurement?: PublicProcurementSummary;
  updatedAt: number;
}

export type PredictionCategory = 'geopolitics' | 'finance' | 'crypto_tech';

export interface PredictionItem {
  id: string;
  title: string;
  titleVi?: string;
  category: PredictionCategory;
  yesPercent: number;
  outcomeLabel?: string;
  volumeUsd: number;
  volume24hUsd?: number;
  change24hPct?: number;
  clobTokenId?: string;
  liquidityUsd: number;
  endDate: string | null;
  url: string;
  updatedAt?: number;
}

export type GoogleTrendGeo = 'VN' | 'GLOBAL';

export interface GoogleTrendItem {
  id: string;
  rank: number;
  query: string;
  approxTraffic: string;
  trafficScore: number;
  geo: GoogleTrendGeo;
  publishedAt: number;
  trendUrl: string;
  pictureUrl?: string;
  topNewsTitle?: string;
  topNewsTitleVi?: string;
  topNewsSource?: string;
  topNewsUrl?: string;
  matchedLat?: number;
  matchedLon?: number;
  matchedLocation?: string;
  corroborationCount?: number;
  corroboratedSources?: string[];
}

export type AiForecastTheme = 'agi' | 'labs' | 'compute' | 'money' | 'other';

/** One AI-related prediction market. `prob` is the leading outcome's price (0..1); multi-outcome events name it in `leader`. */
export interface AiForecastItem {
  id: string;
  source: 'polymarket' | 'manifold' | 'kalshi' | 'metaculus';
  title: string;
  titleVi?: string;
  theme: AiForecastTheme;
  prob: number;
  leader?: string;
  volume24h?: number;
  traders?: number;
  closesAt?: number;
  url: string;
}

export interface AiBriefPost {
  id: string;
  title: string;
  titleVi?: string;
  publishedAt: number;
  url: string;
}

export interface AiForecastsSnapshot {
  markets: AiForecastItem[];
  /** Latest posts of "AI Investment Brief" (Exponential View, Substack RSS). */
  briefs: AiBriefPost[];
  updatedAt: number;
}

export type AiBubbleBand = 'low' | 'moderate' | 'elevated' | 'extreme';

export interface AiBubbleHeadline {
  id: string;
  title: string;
  titleVi?: string;
  source: string;
  topic: string;
  company?: string;
  publishedAt: number;
  url: string;
}

/** Daily reading from aistockbubbleindex.com (terms allow non-commercial reuse with credit and a link). */
export interface AiBubbleSnapshot {
  score: number;
  band: AiBubbleBand;
  /** Change since the prior reading. */
  delta: number;
  /** Date of the reading, YYYY-MM-DD. */
  asOf: string;
  evidenceCount?: number;
  drivers: { name: string; value: number }[];
  headlines: AiBubbleHeadline[];
  updatedAt: number;
}

export interface TechEventItem {
  id: string;
  title: string;
  /** Unix ms, midnight UTC: the sources publish dates only. */
  startsAt: number;
  endsAt: number;
  city?: string;
  online: boolean;
  isVietnam: boolean;
  isChina: boolean;
  isMicrosoft: boolean;
  isNvidia: boolean;
  url: string;
  source: 'dev.events' | 'eventbrite' | 'techmeme';
}

export interface TechEventsSnapshot {
  items: TechEventItem[];
  updatedAt: number;
}

export interface GoogleTrendsSnapshot {
  vn: GoogleTrendItem[];
  global: GoogleTrendItem[];
  updatedAt: number;
}

export type WorldAttentionSource = 'wikipedia-en' | 'wikipedia-vi' | 'gdelt' | 'mastodon' | 'bluesky';

export interface WorldAttentionItem {
  id: string;
  term: string;
  source: WorldAttentionSource;
  /** 0 < score <= 1, relative to the other items of the same source. */
  score: number;
  url: string;
  /** Short volume note for the tooltip, e.g. "329.428 lượt xem". */
  note?: string;
}

/** What people read and talk about online right now: Wikipedia top pages, GDELT most-mentioned people and Mastodon trending. */
export interface WorldAttentionSnapshot {
  items: WorldAttentionItem[];
  updatedAt: number;
}

export type NewsCategory = 'world' | 'finance' | 'vietnam' | 'tech' | 'osint_live';

export type NewsStreamSource =
  | 'rss'
  | 'wikimedia'
  | 'hackernews'
  | 'bluesky'
  | 'reddit';

export type VnSectorId =
  | 'banking'
  | 'securities'
  | 'real_estate'
  | 'industrial_parks'
  | 'steel_materials'
  | 'oil_gas'
  | 'power_utilities'
  | 'ports_logistics'
  | 'tech_telecom'
  | 'retail_consumer'
  | 'export_agri';

export type MacroImpactTag =
  | 'rates'
  | 'fx'
  | 'cpi_fuel'
  | 'trade_tariff'
  | 'cyber_breach'
  | 'policy_reg'
  | 'semi_ai'
  | 'geopolitics';

export type StoryLifecyclePhase =
  | 'emerging'
  | 'accelerating'
  | 'peaking'
  | 'resurgent'
  | 'steady';

export interface NewsItem {
  id: string;
  title: string;
  titleVi?: string;
  source: string;
  category: NewsCategory;
  streamSource?: NewsStreamSource;
  isLiveStream?: boolean;
  publishedAt: number;
  url: string;
  matchedLat?: number;
  matchedLon?: number;
  matchedLocation?: string;
  corroborationCount?: number;
  corroboratedSources?: string[];
  tickers?: string[];
  sectors?: VnSectorId[];
  sentimentScore?: number;
  impactTags?: MacroImpactTag[];
  firstSeenAt?: number;
  lastCorroboratedAt?: number;
  velocityPerHour?: number;
  lifecycle?: StoryLifecyclePhase;
}

export interface NewsStreamStats {
  wikimediaConnected: boolean;
  wikimediaCount: number;
  hnCount: number;
  blueskyCount?: number;
  redditCount: number;
  rssCount: number;
}

export type TechSubCategory =
  | 'ai'
  | 'github_release'
  | 'cyber'
  | 'tech_infra'
  | 'microsoft'
  | 'quantum'
  | 'vn_tech';

export type MicrosoftTechTopic = 'product_news' | 'use_cases' | 'ms_learn';

export type MicrosoftTechPillar =
  | 'ai_copilot'
  | 'azure_cloud'
  | 'security_it'
  | 'data_bizapps'
  | 'dev_oss';

export type MicrosoftSourceOrigin = 'official' | 'community';

export interface MitreTechniqueTag {
  id: string; // e.g. 'T1190'
  name: string; // e.g. 'Exploit Public App'
}

export interface TechCyberItem {
  id: string;
  title: string;
  titleVi?: string;
  /** Trích nội dung bài từ RSS/Atom, ngôn ngữ gốc. */
  excerpt?: string;
  source: string;
  subCategory: TechSubCategory;
  msTopic?: MicrosoftTechTopic;
  msPillar?: MicrosoftTechPillar;
  msOrigin?: MicrosoftSourceOrigin;
  severity?: SeverityLevel;
  cveId?: string;
  cvssScore?: number;
  epssPercent?: number;
  inCisaKev?: boolean;
  kevRansomwareUse?: boolean;
  mitreTtps?: MitreTechniqueTag[];
  publishedAt: number;
  url: string;
  matchedLat?: number;
  matchedLon?: number;
  matchedLocation?: string;
  corroborationCount?: number;
  corroboratedSources?: string[];
}

export interface IocPhishStatsMatch {
  url: string;
  defangedUrl: string;
  ip?: string;
  score?: number;
  date?: string;
  title?: string;
}

export interface IocPackageAdvisory {
  id: string;
  cveId?: string;
  summary: string;
  severity?: string;
}

export interface IocInfostealerUrlHit {
  url: string;
  defangedUrl: string;
  type: 'Employee' | 'User';
  occurrence: number;
}

export interface IocInfostealerDevice {
  computerName?: string;
  operatingSystem?: string;
  stealerFamily?: string;
  dateCompromised?: string;
  ip?: string;
  corporateServices?: number;
  userServices?: number;
  maskedLogins?: string[];
}

export interface IocLookupResult {
  kind: 'ip' | 'cve' | 'domain' | 'package' | 'email' | 'username';
  query: string;
  riskLevel: SeverityLevel;
  // IP / Domain fields (Shodan InternetDB + Geo/ASN + GreyNoise Community + DNS + PhishStats + URLhaus)
  ports?: number[];
  vulns?: string[];
  cpes?: string[];
  hostnames?: string[];
  tags?: string[];
  country?: string;
  city?: string;
  org?: string;
  greynoiseClassification?: 'malicious' | 'benign' | 'unknown';
  greynoiseScannerNoise?: boolean;
  greynoiseRiot?: boolean;
  greynoiseActorName?: string;
  greynoiseLastSeen?: string;
  greynoiseUrl?: string;
  resolvedIps?: string[];
  phishStatsCount?: number;
  phishStatsMatches?: IocPhishStatsMatch[];
  urlhausStatus?: string;
  urlhausUrlCount?: number;
  /** Threat sources that did not answer; the verdict does not cover them. */
  unavailableSources?: string[];
  // Domain RDAP / WHOIS Age + crt.sh Subdomain Pivot (Flowsint-derived keyless OSINT)
  rootDomain?: string;
  domainRegisteredAt?: string;
  domainExpiresAt?: string;
  domainAgeDays?: number;
  newlyRegistered?: boolean;
  registrar?: string;
  dnssecSigned?: boolean;
  tlsFirstSeenAt?: string;
  tlsFirstSeenDays?: number;
  subdomainCount?: number;
  subdomains?: string[];
  // Infostealer Credential Exposure OSINT (HudsonRock Cavalier keyless API: Domain / IP / Email / Username)
  infostealerTotal?: number;
  infostealerEmployees?: number;
  infostealerUsers?: number;
  infostealerThirdParties?: number;
  infostealerUrls?: IocInfostealerUrlHit[];
  infostealerRecordCount?: number;
  corporateServicesCompromised?: number;
  userServicesCompromised?: number;
  infostealerDevices?: IocInfostealerDevice[];
  emailDomain?: string;
  // CVE fields (NIST NVD 2.0 + FIRST.org EPSS + CISA KEV)
  cvssScore?: number;
  cvssSeverity?: string;
  epssPercent?: number;
  epssPercentile?: number;
  vectorString?: string;
  description?: string;
  descriptionVi?: string;
  publishedAt?: string;
  inCisaKev?: boolean;
  kevDateAdded?: string;
  kevRansomwareUse?: string;
  // OSS Package fields (Google OSV.dev + deps.dev)
  packageEcosystem?: string;
  packageName?: string;
  latestVersion?: string;
  vulnCount?: number;
  packageAdvisories?: IocPackageAdvisory[];
  referenceUrl: string;
}

export type InfraStatusLevel = 'operational' | 'degraded' | 'outage';

export interface TechInfraStatus {
  name: string;
  level: InfraStatusLevel;
  description: string;
  url: string;
}

export type GitHubTrendingPeriod = 'daily' | 'weekly';

export interface GitHubTrendingRepo {
  id: string;
  rank: number;
  fullName: string;
  owner: string;
  repoName: string;
  description: string;
  descriptionVi?: string;
  language?: string;
  languageColor?: string;
  totalStars: number;
  forks: number;
  periodStars: number;
  period: GitHubTrendingPeriod;
  url: string;
}

export interface OpenRouterModelItem {
  id: string;
  name: string;
  provider: string;
  contextLength?: number;
  promptUsdPer1M: number;
  completionUsdPer1M: number;
  isOpenWeight: boolean;
  createdAt: number;
  url: string;
}

export interface HfTrendingModelItem {
  id: string;
  likes: number;
  trendingScore: number;
  downloads: number;
  pipelineTag?: string;
  libraryName?: string;
  createdAt: number;
  url: string;
}

export interface VnPhishingAlertItem {
  id: string;
  hostname: string;
  defangedUrl: string;
  ip?: string;
  countryCode?: string;
  isp?: string;
  score?: number;
  title?: string;
  detectedAt: number;
}

export interface TechCyberSnapshot {
  items: TechCyberItem[];
  infraStatus: TechInfraStatus[];
  githubTrending?: {
    daily: GitHubTrendingRepo[];
    weekly: GitHubTrendingRepo[];
  };
  frontierModels?: OpenRouterModelItem[];
  hfTrendingModels?: HfTrendingModelItem[];
  /** When each model list was last fetched live; a carried-over list keeps its old time so it can expire. */
  frontierModelsAt?: number;
  hfTrendingModelsAt?: number;
  vnPhishingAlerts?: VnPhishingAlertItem[];
  activeSourceCount: number;
  updatedAt: number;
}

export type LegalDocType =
  | 'nq_tw_cp'
  | 'nghi_dinh'
  | 'luat_qh'
  | 'quyet_dinh_tt'
  | 'du_thao'
  | 'phan_tich';

export type LegalRelationKind = 'amends' | 'replaces' | 'repeals' | 'guides' | 'consolidates';

export type LegalEffectiveStatus = 'upcoming' | 'recent_active' | 'active';

export interface LegalValidityMatch {
  title: string;
  agency?: string;
  status?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  url: string;
}

export interface PolicyLegalRelation {
  kind: LegalRelationKind;
  label: string;
  targetCode: string;
  clauseRef?: string;
}

export interface PolicyLegalItem {
  id: string;
  title: string;
  docCode?: string;
  docType: LegalDocType;
  typeBadge: string;
  sector: string;
  source: string;
  issuingBody?: string;
  signer?: string;
  issuedDate?: string;
  effectiveDate?: string;
  effectiveStatus?: LegalEffectiveStatus;
  isEffectiveWatch?: boolean;
  commentDeadline?: number;
  commentDeadlineLabel?: string;
  summary?: string;
  legalRelations?: PolicyLegalRelation[];
  publishedAt: number;
  url: string;
  pdfUrl?: string;
  isMost?: boolean;
  pillarResolution?: '57' | '59' | '66' | '68';
  aiSummarized?: boolean;
  highlights: string[];
}

export interface PolicyLegalSnapshot {
  items: PolicyLegalItem[];
  activeSourceCount: number;
  aiSummaryEnabled: boolean;
  updatedAt: number;
}

export interface LegalClauseChangePoint {
  scope: string;
  beforeSummary: string;
  afterSummary: string;
}

export interface LegalComplianceChecklistItem {
  deadlineLabel: string;
  action: string;
  ownerRole: string;
  priority: 'urgent' | 'high' | 'standard';
}

export interface LegalClauseImpactParentDoc {
  code: string;
  relationLabel: string;
  clauseRef?: string;
  matchedTitle?: string;
  url: string;
}

export interface LegalClauseImpactAnalysis {
  id: string;
  docCode?: string;
  title: string;
  effectiveDate?: string;
  daysUntilEffective?: number;
  parentDocs: LegalClauseImpactParentDoc[];
  coreChanges: LegalClauseChangePoint[];
  affectedEntities: string[];
  affectedTickers: string[];
  complianceChecklist: LegalComplianceChecklistItem[];
  provider: 'ai' | 'deterministic';
  model: string;
  generatedAt: number;
}

export type SourceHealthStatus = 'ok' | 'stale' | 'warming' | 'error';

export interface SourceHealth {
  id: CollectorId;
  label: string;
  status: SourceHealthStatus;
  itemCount: number;
  intervalMs: number;
  retainMs: number;
  lastSuccessAt: number | null;
  lastAttemptAt: number | null;
  retainedUntil: number | null;
  consecutiveFailures: number;
  firstFailureAt: number | null;
  lastError: string | null;
}

export interface RegimeHistoryPoint {
  date: string;
  vnMacroScore?: number;
  usMacroScore?: number;
  compassScore: number;
  vnIndexPrice?: number;
  vnIndexPe?: number;
  quadrant?: MacroQuadrant;
  stance: InvestmentStance;
  equitiesWeightPct: number;
  /** Scoring formula revision; rows from different revisions are not comparable. */
  scoringVersion?: number;
  reconstructed?: boolean;
  observedAt?: number;
}

export interface MarketCatalystEvent {
  id: string;
  title: string;
  region: 'VN' | 'US';
  category: 'fomc' | 'derivatives_etf' | 'inflation_gdp';
  dateIso: string;
  dateLabel: string;
  daysUntil: number;
  impactNote: string;
  urgency: 'imminent' | 'soon' | 'scheduled';
  estimated?: boolean;
  scheduleSource?: string;
}

export type StrategicCorridorId = 'hormuz' | 'east-sea' | 'red-sea' | 'taiwan' | 'malacca';

export interface PortWatchChokepointStat {
  portId: string;
  portName: string;
  nameVi: string;
  corridorId?: StrategicCorridorId;
  role: 'corridor' | 'gateway' | 'benchmark';
  latestDate: string;
  latestTotal: number;
  latestTanker: number;
  latestContainer: number;
  latestDryBulk?: number;
  latestCapacityDwt: number;
  avg7dTotal: number;
  baseline30dTotal?: number;
  transitDeltaPct?: number;
}

export interface PortWatchVietnamPortStat {
  portId: string;
  portName: string;
  nameVi: string;
  latestDate: string;
  portCalls7d: number;
  containerCalls7d: number;
  tankerCalls7d: number;
  importTons7d: number;
  exportTons7d: number;
  totalTradeTons7d: number;
  volumeDeltaPct?: number;
}

export interface VietnamPortTradeNowcast {
  asOfDate: string;
  portCount: number;
  portCalls7d: number;
  importTons7d: number;
  exportTons7d: number;
  totalTradeTons7d: number;
  netExportTons7d: number;
  tradeDeltaPct?: number;
}

export interface PortWatchDisruptionItem {
  id: string;
  eventType: string;
  eventName: string;
  alertLevel: 'RED' | 'ORANGE' | 'GREEN' | 'INFO';
  country?: string;
  fromDate: number;
  toDate: number | null;
  severityText?: string;
  affectedPorts: number;
}

export interface PortWatchSnapshot {
  chokepoints: PortWatchChokepointStat[];
  vnPorts: PortWatchVietnamPortStat[];
  vnTradeNowcast: VietnamPortTradeNowcast | null;
  disruptions: PortWatchDisruptionItem[];
  updatedAt: number;
  retained?: boolean;
}

export interface ChokepointMarketImpact {
  id: string;
  name: string;
  lat: number;
  lon: number;
  zoom: number;
  disruptionScore: number;
  status: 'critical' | 'elevated' | 'normal';
  statusLabel: string;
  seaCount: number;
  conflictCount: number;
  dailyTransits?: number;
  dailyTankers?: number;
  dailyContainers?: number;
  dailyCapacityDwt?: number;
  transitDeltaPct?: number;
  portWatchAsOf?: string;
  capeRerouteDeltaPct?: number;
  polymarketNote?: string;
  commodityImpact: string;
  vnStockImpact: string;
}

export type ForecastVerificationDomain =
  | 'vn_gdp'
  | 'vn_cpi'
  | 'vn_exports'
  | 'vn_market_5d'
  | 'corridor_72h'
  | 'cyber_7d'
  | 'prediction_polymarket'
  | 'prediction_kalshi'
  | 'prediction_manifold'
  | 'prediction_metaculus';

export interface SectorSignalPulse {
  sector: VnSectorId;
  mentionCount24h: number;
  mentionZScore: number;
  netSentiment: number;
  topTickers: string[];
  emergingStories: number;
}

export interface PredictionShiftItem {
  id: string;
  source: 'polymarket' | 'kalshi' | 'manifold' | 'metaculus';
  title: string;
  titleVi?: string;
  currentProbPct: number;
  delta6hPct?: number;
  delta24hPct?: number;
  url?: string;
}

export interface WorkstationDelta24h {
  vnIndexChangePct?: number;
  usdVndChangePct?: number;
  compassScoreDelta?: number;
  vnMacroScoreDelta?: number;
  portWatchTradeDeltaPct?: number;
  spillingDamCount: number;
  newlySpillingDams: string[];
  activeKevCount: number;
  emergingStoryCount: number;
}

export interface WorkstationSignalSnapshot {
  updatedAt: number;
  bucketCount: number;
  sectorPulses: SectorSignalPulse[];
  impactTagZScores: Partial<Record<MacroImpactTag, number>>;
  predictionShifts: PredictionShiftItem[];
  delta24h: WorkstationDelta24h;
}

export interface ForecastDomainAccuracy {
  domain: ForecastVerificationDomain;
  kind: 'continuous' | 'probability';
  evaluatedCount: number;
  pendingCount: number;
  modelMae?: number;
  baselineMae?: number;
  beatsBaseline?: boolean;
  brierScore?: number;
  baselineBrier?: number;
  hitRatePct?: number;
  lastEvaluatedAt?: number;
}

export interface ForecastCalibrationBin {
  bucketLabel: string;
  minPct: number;
  maxPct: number;
  count: number;
  avgPredictedPct: number;
  actualHitRatePct: number;
}

export interface ForecastAuditRow {
  id: string;
  domain: ForecastVerificationDomain;
  targetKey: string;
  label: string;
  kind: 'continuous' | 'probability';
  issuedAt: number;
  horizonAt: number;
  resolvedAt?: number;
  predicted: number;
  naiveBaseline: number;
  actual?: number;
  modelError?: number;
  baselineError?: number;
  beatBaseline?: boolean;
}

export interface ForecastVerificationSummary {
  updatedAt: number;
  totalRecorded: number;
  totalEvaluated: number;
  byDomain: Partial<Record<ForecastVerificationDomain, ForecastDomainAccuracy>>;
  calibrationBins?: ForecastCalibrationBin[];
  recentEvaluated?: ForecastAuditRow[];
  upcomingPending?: ForecastAuditRow[];
}

export type VietnamExportNowcastRegime =
  | 'MỞ RỘNG XUẤT KHẨU'
  | 'ỔN ĐỊNH'
  | 'GIẢM TỐC ĐƠN HÀNG'
  | 'GIÁN ĐOẠN HÀNG HẢI';

export interface VietnamExportNowcastPort {
  portId: string;
  nameVi: string;
  exportTons7d: number;
  volumeDeltaPct?: number;
}

export interface VietnamExportNowcast {
  momentumPct: number;
  bandMinPct: number;
  bandMaxPct: number;
  regimeLabel: VietnamExportNowcastRegime;
  topPorts: VietnamExportNowcastPort[];
  asOfDate?: string;
}

export interface VietnamBridgeDriver {
  id: string;
  target: 'cpi' | 'gdp' | 'exports';
  label: string;
  impactPp: number;
  direction: 'up' | 'down' | 'neutral';
  source: string;
}

export interface VietnamCpiEnsemble {
  indicator: 'cpi';
  latestPeriod: string;
  targetPeriod: string;
  latestValue: number;
  bridgedFromLiveMacro: boolean;
  bridgeSource?: string;
  suppressedReason?: string;
  model1_persistence?: number;
  model2_physical_news_bridge?: number;
  model3_financial_rates?: number;
  mean?: number;
  min?: number;
  max?: number;
  probAboveTargetPct?: number;
  targetCeilingPct: number;
  holdoutMae?: number;
  baselineMae?: number;
  evaluationCount?: number;
  beatsBaseline: boolean;
  components: {
    fuelImpulsePp: number;
    fxPassThroughPp: number;
    newsSupplyShockPp: number;
    financialRatesPp: number;
  };
  ledgerAccuracy?: ForecastDomainAccuracy;
}

export interface VietnamGdpEnsemble {
  indicator: 'gdp';
  latestPeriod: string;
  targetPeriod: string;
  latestValue: number;
  bridgedFromLiveMacro: boolean;
  bridgeSource?: string;
  suppressedReason?: string;
  model1_persistence?: number;
  model2_physical_trade_bridge?: number;
  model3_financial_conditions?: number;
  mean?: number;
  min?: number;
  max?: number;
  probAbove65Pct?: number;
  holdoutMae?: number;
  baselineMae?: number;
  evaluationCount?: number;
  beatsBaseline: boolean;
  components: {
    portTradePp: number;
    industryFdiPp: number;
    hydropowerPp: number;
    tariffNewsPp: number;
    financialConditionsPp: number;
  };
  ledgerAccuracy?: ForecastDomainAccuracy;
}

export type VnBacktestPreset =
  | 'breakout_20d'
  | 'rsi_oversold'
  | 'ema20_50_cross'
  | 'volume_catalyst_surge';

export type NewsFlowRegime =
  | 'confirmed_catalyst'
  | 'contrarian_absorption'
  | 'news_exhaustion'
  | 'stealth_squeeze';

export type VnMarketAlphaStance =
  | 'bullish_confirmed'
  | 'absorption_accumulate'
  | 'exhaustion_trap'
  | 'defensive_distribution'
  | 'neutral';

export interface VnNewsAlphaEvidence {
  title: string;
  url: string;
  source: string;
  corroborationCount: number;
  kind?: 'news' | 'filing' | 'tender';
  publishedAt?: number;
}

export interface VnMarketAlphaVerification {
  evaluatedCount: number;
  pendingCount: number;
  modelMae?: number;
  baselineMae?: number;
  hitRatePct?: number;
  beatsBaseline?: boolean;
}

export interface VnMarketAlphaOutlook {
  pressureScore: number;
  stance: VnMarketAlphaStance;
  stanceLabel: string;
  horizonLabel: '5 phiên (T+5)';
  derivativesNote: string;
  activeBuyPct?: number;
  foreignNetBillionVnd?: number;
  vn30f1mBasisPts?: number;
  vn30f1mBasisPct?: number;
  vn30f1mForeignNetContracts?: number;
  vn30f1mDaysToExpiry?: number;
  newsNetSentiment24h: number;
  newsMentionCount24h: number;
  emergingStoryCount24h: number;
  verification?: VnMarketAlphaVerification;
}

export interface VnSectorAlphaCard {
  sector: VnSectorId;
  sectorLabel: string;
  regime: NewsFlowRegime;
  regimeLabel: string;
  signalStrength: number;
  mentionCount24h: number;
  mentionZScore: number;
  netSentiment: number;
  foreignNetBillionVnd: number;
  activeBuyPct?: number;
  flowScore?: number;
  changePct?: number;
  tickers: string[];
  evidence: VnNewsAlphaEvidence[];
}

export interface VnStockAlphaSignal {
  symbol: string;
  name: string;
  exchange?: VnStockExchangeId;
  sector?: VnSectorId;
  sectorLabel?: string;
  isVn30?: boolean;
  regime: NewsFlowRegime;
  regimeLabel: string;
  signalStrength: number;
  mentionCount24h: number;
  mentionZScore: number;
  netSentiment: number;
  hasPositiveFilingOrTender?: boolean;
  foreignNetBillionVnd: number;
  activeBuyPct?: number;
  flowScore?: number;
  changePct?: number | null;
  priceThousandVnd?: number;
  tickers: string[];
  evidence: VnNewsAlphaEvidence[];
}

export type SymbolChartEventKind =
  | 'filing'
  | 'tender'
  | 'positive_news'
  | 'negative_news'
  | 'neutral_news';

export interface SymbolChartEventPin {
  barDate: string;
  eventDateIct: string;
  symbol: string;
  kind: SymbolChartEventKind;
  badgeLabel: string;
  leadTitle: string;
  leadUrl: string;
  leadSource: string;
  sentimentScore: number;
  corroborationCount: number;
  eventCount: number;
}

export interface VnNewsAlphaForecard {
  generatedAt: number;
  marketOutlook: VnMarketAlphaOutlook;
  sectorCards: VnSectorAlphaCard[];
  stockSignals: VnStockAlphaSignal[];
}

export interface VietnamMacroBridgeForecard {
  generatedAt: number;
  cpiEnsemble: VietnamCpiEnsemble;
  gdpEnsemble: VietnamGdpEnsemble;
  exportNowcast: VietnamExportNowcast | null;
  drivers: VietnamBridgeDriver[];
  evidenceNews: NewsItem[];
}

export interface LiveDynamicLayers {
  vessels: GeoPointFeature[];
  cyberThreats: GeoPointFeature[];
  gpsOutages?: GeoPointFeature[];
  earthquakes: GeoPointFeature[];
  natural: GeoPointFeature[];
  geopolitics: GeoPointFeature[];
}

export interface BootstrapResponse {
  serverTime: number;
  layers: LiveDynamicLayers;
  markets: MarketSnapshot;
  predictions: PredictionItem[];
  news: NewsItem[];
  health: SourceHealth[];
  aisStreamConfigured?: boolean;
  newsStreamStats?: NewsStreamStats;
  techCyber?: TechCyberSnapshot;
  policyLegal?: PolicyLegalSnapshot;
  googleTrends?: GoogleTrendsSnapshot;
  worldAttention?: WorldAttentionSnapshot;
  vietnamEnv?: VietnamEnvSnapshot;
  spaceWeather?: SpaceWeatherSnapshot;
  cloudflareRadar?: CloudflareRadarSnapshot;
  hptIntel?: HptCompanyIntelSnapshot;
  techEvents?: TechEventsSnapshot;
  aiBubble?: AiBubbleSnapshot;
  aiForecasts?: AiForecastsSnapshot;
  portWatch?: PortWatchSnapshot;
  aiSitrep?: AiSitrepSnapshot;
  regimeHistory?: RegimeHistoryPoint[];
  signalIntel?: WorkstationSignalSnapshot;
  forecastVerification?: ForecastVerificationSummary;
}

export interface LiveFastResponse {
  serverTime: number;
  vessels?: GeoPointFeature[];
  earthquakes?: GeoPointFeature[];
  quotes: MarketQuote[];
  crypto: CryptoQuote[];
  fearGreed: FearGreedSnapshot | null;
  vnGold: VnGoldQuote[];
  vnFuel?: VnFuelQuote[];
  vnYieldCurve?: VietnamYieldCurveSnapshot;
  vnSbvFxBand?: VietnamSbvFxBandSnapshot;
  vnCorporateCalendar?: VnMarketCorporateCalendar;
  vn30: Vn30StockQuote[];
  hoseMicrostructure?: HoseMicrostructureSnapshot;
  cryptoDerivatives?: CryptoDerivativesSnapshot;
  fred: FredMacroMetric[];
  centralBankRates?: CentralBankPolicyRate[];
  confirmedReleaseDates?: Record<string, string>;
  crossChecks?: DataCrossCheck[];
  vnMacroPulse?: VietnamLiveMacroPulse;
  expiredMacroNotices?: { vn: ExpiredMacroMetricNotice[]; us: ExpiredMacroMetricNotice[] };
  predictions?: PredictionItem[];
  googleTrends?: GoogleTrendsSnapshot | null;
  spaceWeather?: SpaceWeatherSnapshot;
  cloudflareRadar?: CloudflareRadarSnapshot;
  health: SourceHealth[];
  signalIntel?: WorkstationSignalSnapshot;
  forecastVerification?: ForecastVerificationSummary;
}

export interface VnLiveStockTick {
  symbol: string;
  priceThousandVnd: number;
  changePercent: number;
  volume: number | null;
}

export interface VnLiveTick {
  ts: number;
  /** Vietnam trading date, YYYY-MM-DD. */
  sessionDate: string;
  index?: { price: number; changePercent: number };
  stocks: VnLiveStockTick[];
  hpt?: VnLiveStockTick;
}

export interface LivePriceTick {
  symbol: string; // e.g. 'BTC', 'ETH', 'SOL', 'PAXG'
  price: number;
  changePercent24h: number;
  volume24hUsd?: number;
}

export interface BreakingAlertItem {
  id: string;
  severity: 'high' | 'critical';
  badge: string;
  title: string;
  subtitle: string;
  lat: number;
  lon: number;
  timestamp: number;
}

export type RealtimeServerEvent =
  | {
    type: 'connected';
    serverTime: number;
    aisStreamConfigured: boolean;
  }
  | {
    type: 'vn_tick';
    tick: VnLiveTick;
    ts: number;
  }
  | {
    type: 'price_tick';
    ticks: LivePriceTick[];
    ts: number;
  }
  | {
    type: 'vessels_update';
    vessels: GeoPointFeature[];
    ts: number;
  }
  | {
    type: 'collector_sync';
    collectorId: CollectorId;
    health: SourceHealth[];
    ts: number;
  }
  | {
    type: 'breaking_alert';
    alert: BreakingAlertItem;
  }
  | {
    type: 'news_prepend';
    items: NewsItem[];
    stats: NewsStreamStats;
    ts: number;
  }
  | {
    type: 'polymarket_update';
    predictions: PredictionItem[];
    flashedIds?: Record<string, 'up' | 'down'>;
    ts: number;
  }
  | {
    type: 'google_trends_update';
    googleTrends: GoogleTrendsSnapshot;
    ts: number;
  };
