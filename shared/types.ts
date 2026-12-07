export type MapLayerId =
  | 'vessels'
  | 'cyberThreats'
  | 'cyberArcs'
  | 'gpsOutages'
  | 'earthquakes'
  | 'natural'
  | 'geopolitics'
  | 'aiDatacenters'
  | 'chokepoints'
  | 'nuclear'
  | 'financeCenters'
  | 'cables'
  | 'weatherRadar'
  | 'cyclones'
  | 'satellite'
  | 'orbits';

export type PointLayerId =
  | Exclude<MapLayerId, 'cables' | 'cyberArcs' | 'weatherRadar' | 'cyclones' | 'satellite'>
  | 'sovereignty'
  | 'weatherStation';

export type SeverityLevel = 'low' | 'medium' | 'high' | 'critical' | 'info';

export type TimeWindow = '6h' | '24h' | '7d' | 'all';

export type BasemapTheme = 'dark-matter' | 'voyager' | 'positron';

export type CollectorId =
  | 'maritime-vessels'
  | 'cyber-threats'
  | 'gps-outages'
  | 'earthquakes'
  | 'natural-events'
  | 'geopolitics-gdelt'
  | 'weather-radar'
  | 'tropical-cyclones'
  | 'weather-satellite'
  | 'orbital-satellites'
  | 'space-weather'
  | 'vietnam-env'
  | 'markets-crypto'
  | 'macro-worldbank'
  | 'polymarket'
  | 'google-trends'
  | 'rss-news'
  | 'tech-cyber'
  | 'policy-legal'
  | 'hpt-intel'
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

export interface CableLandingPoint {
  city: string;
  country: string;
  lat: number;
  lon: number;
}

export interface GeoLineFeature {
  id: string;
  layer: 'cables';
  name: string;
  category: string;
  severity: SeverityLevel;
  /** Antimeridian-safe MultiLineString segments: array of [lon, lat][] polylines */
  coordinates: [number, number][][];
  rfsYear?: number;
  owners: string[];
  landingPoints: CableLandingPoint[];
  vietnamConnected: boolean;
  source: string;
}

export type InspectableFeature =
  | { kind: 'point'; feature: GeoPointFeature }
  | { kind: 'cable'; feature: GeoLineFeature };

export interface VietnamArchipelagoZone {
  id: string;
  name: string;
  province: string;
  labelLat: number;
  labelLon: number;
  /** Closed [lon, lat][] polygon ring */
  polygon: [number, number][];
}

export interface VietnamSeaLabel {
  id: string;
  name: string;
  subtitle?: string;
  lat: number;
  lon: number;
  minZoom: number;
}

export interface StaticGeoBundle {
  chokepoints: GeoPointFeature[];
  nuclear: GeoPointFeature[];
  financeCenters: GeoPointFeature[];
  aiDatacenters: GeoPointFeature[];
  cables: GeoLineFeature[];
  vietnamSovereignty: GeoPointFeature[];
  vietnamZones: VietnamArchipelagoZone[];
  vietnamSeaLabels: VietnamSeaLabel[];
}

export interface WeatherRadarFrame {
  time: number; // Unix seconds
  path: string;
  tileUrlTemplate: string;
  isForecast?: boolean;
  /** Part of this frame is erased by the tile proxy (faulty radar graticule). */
  masked?: boolean;
}

export interface WeatherRadarSnapshot {
  host: string;
  path: string;
  tileUrlTemplate: string;
  frameTime: number; // Unix seconds
  generatedAt: number; // Unix ms
  pastFrames: WeatherRadarFrame[];
}

export type TropicalCycloneCategory = 'TD' | 'TS' | 'HU' | 'other';

export interface TropicalCycloneTrackSegment {
  category: TropicalCycloneCategory;
  /** [lon, lat] pairs */
  coordinates: Array<[number, number]>;
}

/** One active tropical cyclone (JTWC data as published by GDACS: current position, track and forecast cone). */
export interface TropicalCyclone {
  id: string;
  eventId: number;
  episodeId: number;
  name: string;
  alertLevel: 'Green' | 'Orange' | 'Red';
  windKmh: number | null;
  intensityText: string | null;
  lat: number;
  lon: number;
  fromDate: string;
  toDate: string;
  /** Unix ms of the last update published upstream */
  updatedAt: number;
  countries: string;
  source: string;
  reportUrl: string;
  track: TropicalCycloneTrackSegment[];
  /** Forecast cone polygon rings, [lon, lat] */
  cone: Array<Array<[number, number]>> | null;
}

export interface TropicalCycloneSnapshot {
  cyclones: TropicalCyclone[];
  updatedAt: number;
}

export interface WeatherSatelliteFrame {
  /** Unix seconds (UTC) of the observation */
  time: number;
  tileUrlTemplate: string;
}

/** Himawari-9 infrared (band 13) as published by JMA: 10-minute cadence, tiles up to zoom 5. */
export interface WeatherSatelliteSnapshot {
  product: string;
  maxZoom: number;
  attribution: string;
  frameTime: number;
  tileUrlTemplate: string;
  generatedAt: number;
  frames: WeatherSatelliteFrame[];
}

export type SatelliteMissionRole = 'vietnam' | 'space_station' | 'sar_recon' | 'earth_obs' | 'weather_geo';

/** CelesTrak GP OMM orbital element record used for SGP4 propagation (`satellite.js`). */
export interface OrbitalOmmRecord {
  OBJECT_NAME: string;
  OBJECT_ID: string;
  EPOCH: string;
  MEAN_MOTION: number;
  ECCENTRICITY: number;
  INCLINATION: number;
  RA_OF_ASC_NODE: number;
  ARG_OF_PERICENTER: number;
  MEAN_ANOMALY: number;
  EPHEMERIS_TYPE?: number;
  CLASSIFICATION_TYPE?: string;
  NORAD_CAT_ID: number;
  ELEMENT_SET_NO?: number;
  REV_AT_EPOCH?: number;
  BSTAR: number;
  MEAN_MOTION_DOT: number;
  MEAN_MOTION_DDOT: number;
}

export interface OrbitalSatelliteEntry {
  noradId: number;
  name: string;
  shortLabel: string;
  country: string;
  operator: string;
  role: SatelliteMissionRole;
  missionSummary: string;
  omm: OrbitalOmmRecord;
}

export interface OrbitalSatelliteSnapshot {
  satellites: OrbitalSatelliteEntry[];
  updatedAt: number;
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
  source?: string;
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
}

export interface VnScreenerStock {
  symbol: string;
  name: string;
  sector?: string;
  priceThousandVnd: number;
  changePercent: number | null;
  tradedValueBillionVnd: number;
  foreignNetBillionVnd: number;
  activeBuyPct?: number;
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
  | 'sp500PeRatio';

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
  /** Longer-tenor interbank figure, shown for reference and never scored. */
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

export interface MarketSnapshot {
  crossChecks?: DataCrossCheck[];
  quotes: MarketQuote[];
  crypto: CryptoQuote[];
  fearGreed: FearGreedSnapshot | null;
  macro: MacroCountryIndicator[];
  vnGold?: VnGoldQuote[];
  vnFuel?: VnFuelQuote[];
  vn30?: Vn30StockQuote[];
  hoseMicrostructure?: HoseMicrostructureSnapshot;
  cryptoDerivatives?: CryptoDerivativesSnapshot;
  chartSeries?: MarketChartSeries[];
  fred?: FredMacroMetric[];
  vnMacroPulse?: VietnamLiveMacroPulse;
  expiredMacroNotices?: { vn: ExpiredMacroMetricNotice[]; us: ExpiredMacroMetricNotice[] };
  updatedAt: number;
}

export type AqiBand = 'good' | 'moderate' | 'sensitive' | 'unhealthy' | 'hazardous';

export interface CountryReference {
  name: string;
  code: string;
  capital?: string;
  region?: string;
  population?: number;
  currencies: string[];
}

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
}

export interface VietnamEnvSnapshot {
  locations: VietnamEnvLocation[];
  riverDischarge?: Array<{
    city: string;
    latitude: number;
    longitude: number;
    forecast: Array<{ date: string; dischargeM3s: number }>;
  }>;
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

export interface AiSitrepSnapshot {
  format?: 'daily-v2';
  headline: string;
  bullets: AiSitrepBullet[];
  provider: 'groq-lpu' | 'gemini' | 'deterministic';
  model: string;
  latencyMs: number;
  generatedAt: number;
}

export interface AiAskResponse {
  question: string;
  answer: string;
  provider: 'groq-lpu' | 'gemini' | 'deterministic';
  model: string;
  latencyMs: number;
  answeredAt: number;
}

export type HptItemCategory =
  | 'exchange_filing' // HNX / UBCKNN / HĐQT / Cổ tức / Cổ đông nội bộ
  | 'bidding_project' // Đấu thầu (MST 0301447436 / Báo Đấu thầu / Ngân hàng / Bộ ngành)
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
  sentiment: HptSentiment;
  aiSummary?: string;
  aiVerified?: boolean;
}

export interface HptFundamentals {
  taxCode: '0301447436';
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
}

export interface HptCompanyIntelSnapshot {
  stock: HptStockSnapshot | null;
  items: HptCompanyItem[];
  sourceCount: number;
  stockRetained?: boolean;
  itemsRetained?: boolean;
  aiSentimentEnabled: boolean;
  brandRadar?: HptBrandRadarSummary;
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

export interface GoogleTrendsSnapshot {
  vn: GoogleTrendItem[];
  global: GoogleTrendItem[];
  updatedAt: number;
}

export type NewsCategory = 'world' | 'finance' | 'vietnam' | 'tech' | 'osint_live';

export type NewsStreamSource =
  | 'rss'
  | 'wikimedia'
  | 'hackernews'
  | 'reddit';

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
}

export interface NewsStreamStats {
  wikimediaConnected: boolean;
  wikimediaCount: number;
  hnCount: number;
  redditCount: number;
  rssCount: number;
}

export type TechSubCategory =
  | 'ai'
  | 'github_release'
  | 'cyber'
  | 'tech_infra'
  | 'microsoft'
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
  source: string;
  subCategory: TechSubCategory;
  msTopic?: MicrosoftTechTopic;
  msPillar?: MicrosoftTechPillar;
  msOrigin?: MicrosoftSourceOrigin;
  severity?: SeverityLevel;
  cveId?: string;
  cvssScore?: number;
  epssPercent?: number;
  mitreTtps?: MitreTechniqueTag[];
  publishedAt: number;
  url: string;
  matchedLat?: number;
  matchedLon?: number;
  matchedLocation?: string;
  corroborationCount?: number;
  corroboratedSources?: string[];
}

export interface IocLookupResult {
  kind: 'ip' | 'cve';
  query: string;
  riskLevel: SeverityLevel;
  // IP fields (Shodan InternetDB + Geo/ASN + GreyNoise Community)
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
  // CVE fields (NIST NVD 2.0 + FIRST.org EPSS)
  cvssScore?: number;
  cvssSeverity?: string;
  epssPercent?: number;
  epssPercentile?: number;
  vectorString?: string;
  description?: string;
  descriptionVi?: string;
  publishedAt?: string;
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

export interface TechCyberSnapshot {
  items: TechCyberItem[];
  infraStatus: TechInfraStatus[];
  githubTrending?: {
    daily: GitHubTrendingRepo[];
    weekly: GitHubTrendingRepo[];
  };
  activeSourceCount: number;
  updatedAt: number;
}

export type LegalDocType =
  | 'nq_tw_cp'
  | 'nghi_dinh'
  | 'luat_qh'
  | 'quyet_dinh_tt'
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

export interface TheaterViewPreset {
  id: string;
  label: string;
  shortLabel: string;
  lat: number;
  lon: number;
  zoom: number;
  highlight?: boolean;
  description: string;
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
  polymarketNote?: string;
  commodityImpact: string;
  vnStockImpact: string;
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
  staticGeo: StaticGeoBundle;
  weatherRadar: WeatherRadarSnapshot | null;
  tropicalCyclones?: TropicalCycloneSnapshot;
  weatherSatellite?: WeatherSatelliteSnapshot;
  orbitalSatellites?: OrbitalSatelliteSnapshot;
  markets: MarketSnapshot;
  predictions: PredictionItem[];
  news: NewsItem[];
  theaters: TheaterViewPreset[];
  health: SourceHealth[];
  aisStreamConfigured?: boolean;
  newsStreamStats?: NewsStreamStats;
  techCyber?: TechCyberSnapshot;
  policyLegal?: PolicyLegalSnapshot;
  googleTrends?: GoogleTrendsSnapshot;
  vietnamEnv?: VietnamEnvSnapshot;
  spaceWeather?: SpaceWeatherSnapshot;
  hptIntel?: HptCompanyIntelSnapshot;
  aiSitrep?: AiSitrepSnapshot;
  regimeHistory?: RegimeHistoryPoint[];
}

export interface LiveFastResponse {
  serverTime: number;
  vessels: GeoPointFeature[];
  earthquakes: GeoPointFeature[];
  weatherRadar: WeatherRadarSnapshot | null;
  tropicalCyclones?: TropicalCycloneSnapshot;
  weatherSatellite?: WeatherSatelliteSnapshot;
  orbitalSatellites?: OrbitalSatelliteSnapshot;
  quotes: MarketQuote[];
  crypto: CryptoQuote[];
  fearGreed: FearGreedSnapshot | null;
  vnGold: VnGoldQuote[];
  vnFuel?: VnFuelQuote[];
  vn30: Vn30StockQuote[];
  hoseMicrostructure?: HoseMicrostructureSnapshot;
  cryptoDerivatives?: CryptoDerivativesSnapshot;
  fred: FredMacroMetric[];
  crossChecks?: DataCrossCheck[];
  vnMacroPulse?: VietnamLiveMacroPulse;
  expiredMacroNotices?: { vn: ExpiredMacroMetricNotice[]; us: ExpiredMacroMetricNotice[] };
  predictions?: PredictionItem[];
  googleTrends?: GoogleTrendsSnapshot | null;
  spaceWeather?: SpaceWeatherSnapshot;
  health: SourceHealth[];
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
