// Rule-based ticker, canonical sector, macro impact, and bilingual (VI/EN) sentiment tagging
// for Vietnamese & global headlines (keyless, deterministic). Brand aliases originally adapted
// from github.com/twan507/dlck-vn backend/etl/news_alias.py (MIT, © twan507) and expanded to
// 145+ HOSE / HNX / UPCoM listed companies across 11 canonical sectors.

import type { MacroImpactTag, StoryLifecyclePhase, VnSectorId } from './types';

export type { MacroImpactTag, StoryLifecyclePhase, VnSectorId };

export const VN_SECTOR_IDS: readonly VnSectorId[] = [
  'banking',
  'securities',
  'real_estate',
  'industrial_parks',
  'steel_materials',
  'oil_gas',
  'power_utilities',
  'ports_logistics',
  'tech_telecom',
  'retail_consumer',
  'export_agri',
] as const;

export const MACRO_IMPACT_TAGS: readonly MacroImpactTag[] = [
  'rates',
  'fx',
  'cpi_fuel',
  'trade_tariff',
  'cyber_breach',
  'policy_reg',
  'semi_ai',
  'geopolitics',
] as const;

export const VN_TICKER_SECTOR_MAP: Record<string, VnSectorId> = {
  // 1. Tech & Telecom (14)
  FPT: 'tech_telecom',
  HPT: 'tech_telecom',
  CMG: 'tech_telecom',
  ELC: 'tech_telecom',
  VGI: 'tech_telecom',
  CTR: 'tech_telecom',
  VTP: 'tech_telecom',
  FOX: 'tech_telecom',
  FOC: 'tech_telecom',
  ITD: 'tech_telecom',
  ONE: 'tech_telecom',
  SGT: 'tech_telecom',
  ICT: 'tech_telecom',
  TTN: 'tech_telecom',

  // 2. Banking (23)
  VCB: 'banking',
  BID: 'banking',
  CTG: 'banking',
  TCB: 'banking',
  MBB: 'banking',
  VPB: 'banking',
  ACB: 'banking',
  STB: 'banking',
  HDB: 'banking',
  TPB: 'banking',
  VIB: 'banking',
  SHB: 'banking',
  LPB: 'banking',
  MSB: 'banking',
  OCB: 'banking',
  SSB: 'banking',
  EIB: 'banking',
  NAB: 'banking',
  BAB: 'banking',
  ABB: 'banking',
  NVB: 'banking',
  VBB: 'banking',
  KLB: 'banking',

  // 3. Securities & Non-Bank Financials (16)
  SSI: 'securities',
  VND: 'securities',
  VCI: 'securities',
  HCM: 'securities',
  SHS: 'securities',
  MBS: 'securities',
  VIX: 'securities',
  FTS: 'securities',
  BSI: 'securities',
  CTS: 'securities',
  ORS: 'securities',
  AGR: 'securities',
  BVS: 'securities',
  VDS: 'securities',
  TVS: 'securities',
  BVH: 'securities',

  // 4. Real Estate & Construction (21)
  VIC: 'real_estate',
  VHM: 'real_estate',
  VRE: 'real_estate',
  NVL: 'real_estate',
  PDR: 'real_estate',
  NLG: 'real_estate',
  KDH: 'real_estate',
  DXG: 'real_estate',
  DIG: 'real_estate',
  CEO: 'real_estate',
  HDG: 'real_estate',
  TCH: 'real_estate',
  CTD: 'real_estate',
  HBC: 'real_estate',
  VCG: 'real_estate',
  HHV: 'real_estate',
  CII: 'real_estate',
  LCG: 'real_estate',
  DXS: 'real_estate',
  DPG: 'real_estate',
  FCN: 'real_estate',

  // 5. Industrial Parks & Rubber Estates (13)
  BCM: 'industrial_parks',
  KBC: 'industrial_parks',
  IDC: 'industrial_parks',
  SZC: 'industrial_parks',
  VGC: 'industrial_parks',
  GVR: 'industrial_parks',
  PHR: 'industrial_parks',
  SIP: 'industrial_parks',
  NTC: 'industrial_parks',
  LHG: 'industrial_parks',
  TIP: 'industrial_parks',
  D2D: 'industrial_parks',
  DPR: 'industrial_parks',

  // 6. Steel & Building Materials (12)
  HPG: 'steel_materials',
  HSG: 'steel_materials',
  NKG: 'steel_materials',
  HT1: 'steel_materials',
  BCC: 'steel_materials',
  KSB: 'steel_materials',
  VCS: 'steel_materials',
  PTB: 'steel_materials',
  BMP: 'steel_materials',
  NTP: 'steel_materials',
  TLH: 'steel_materials',
  SMC: 'steel_materials',

  // 7. Oil, Gas & Chemicals / Fertilizers (14)
  GAS: 'oil_gas',
  PLX: 'oil_gas',
  BSR: 'oil_gas',
  PVS: 'oil_gas',
  PVD: 'oil_gas',
  PVT: 'oil_gas',
  OIL: 'oil_gas',
  DGC: 'oil_gas',
  DCM: 'oil_gas',
  DPM: 'oil_gas',
  CSV: 'oil_gas',
  BFC: 'oil_gas',
  PVC: 'oil_gas',
  CNG: 'oil_gas',

  // 8. Power & Water Utilities (13)
  POW: 'power_utilities',
  REE: 'power_utilities',
  PC1: 'power_utilities',
  NT2: 'power_utilities',
  GEG: 'power_utilities',
  GEX: 'power_utilities',
  PGV: 'power_utilities',
  QTP: 'power_utilities',
  HND: 'power_utilities',
  BWE: 'power_utilities',
  TDM: 'power_utilities',
  PPC: 'power_utilities',
  VSH: 'power_utilities',

  // 9. Ports, Aviation & Logistics (13)
  GMD: 'ports_logistics',
  HAH: 'ports_logistics',
  VSC: 'ports_logistics',
  PHP: 'ports_logistics',
  SGP: 'ports_logistics',
  ACV: 'ports_logistics',
  HVN: 'ports_logistics',
  VJC: 'ports_logistics',
  SCS: 'ports_logistics',
  TMS: 'ports_logistics',
  MVN: 'ports_logistics',
  VOS: 'ports_logistics',
  DVP: 'ports_logistics',

  // 10. Retail & Consumer (13)
  MWG: 'retail_consumer',
  FRT: 'retail_consumer',
  DGW: 'retail_consumer',
  PNJ: 'retail_consumer',
  MSN: 'retail_consumer',
  VNM: 'retail_consumer',
  SAB: 'retail_consumer',
  MCH: 'retail_consumer',
  QNS: 'retail_consumer',
  KDC: 'retail_consumer',
  SBT: 'retail_consumer',
  VEA: 'retail_consumer',
  HAX: 'retail_consumer',

  // 11. Export, Seafood, Textile & Agribusiness (17)
  VHC: 'export_agri',
  ANV: 'export_agri',
  IDI: 'export_agri',
  FMC: 'export_agri',
  CMX: 'export_agri',
  MPC: 'export_agri',
  TNG: 'export_agri',
  MSH: 'export_agri',
  TCM: 'export_agri',
  GIL: 'export_agri',
  DBC: 'export_agri',
  BAF: 'export_agri',
  HAG: 'export_agri',
  PAN: 'export_agri',
  LTG: 'export_agri',
  TAR: 'export_agri',
  ASM: 'export_agri',
};

const BRANDS: Record<string, string> = {
  // Tech & Telecom
  'Công ty Cổ phần Dịch vụ Công nghệ Tin học HPT': 'HPT',
  'Dịch vụ Công nghệ Tin học HPT': 'HPT',
  'Công nghệ Tin học HPT': 'HPT',
  'Công ty HPT': 'HPT',
  'Tập đoàn HPT': 'HPT',
  HSOC: 'HPT',
  'hpt.vn': 'HPT',
  'FPT Telecom': 'FOX',
  'Viễn thông FPT': 'FOX',
  'FPT Online': 'FOC',
  FPT: 'FPT',
  'Tập đoàn Công nghệ CMC': 'CMG',
  'Tập đoàn CMC': 'CMG',
  'CMC Telecom': 'CMG',
  'CMC Corp': 'CMG',
  CMC: 'CMG',
  Elcom: 'ELC',
  ELCOM: 'ELC',
  'Viettel Global': 'VGI',
  'Viettel Construction': 'CTR',
  'Công trình Viettel': 'CTR',
  'Viettel Post': 'VTP',
  'Bưu chính Viettel': 'VTP',
  'Công nghệ Tiên Phong': 'ITD',
  Saigontel: 'SGT',

  // Banking
  Vietcombank: 'VCB',
  BIDV: 'BID',
  VietinBank: 'CTG',
  Vietinbank: 'CTG',
  Techcombank: 'TCB',
  MBBank: 'MBB',
  'Ngân hàng Quân đội': 'MBB',
  VPBank: 'VPB',
  ACB: 'ACB',
  Sacombank: 'STB',
  HDBank: 'HDB',
  TPBank: 'TPB',
  VIB: 'VIB',
  'Ngân hàng Quốc tế': 'VIB',
  SHB: 'SHB',
  'Ngân hàng Sài Gòn - Hà Nội': 'SHB',
  LPBank: 'LPB',
  LienVietPostBank: 'LPB',
  'Ngân hàng Lộc Phát': 'LPB',
  MSB: 'MSB',
  'Ngân hàng Hàng Hải': 'MSB',
  OCB: 'OCB',
  'Ngân hàng Phương Đông': 'OCB',
  SeABank: 'SSB',
  Eximbank: 'EIB',
  'Nam A Bank': 'NAB',
  'Nam Á Bank': 'NAB',
  'Ngân hàng Nam Á': 'NAB',
  'Bac A Bank': 'BAB',
  'Bắc Á Bank': 'BAB',
  'Ngân hàng Bắc Á': 'BAB',
  ABBank: 'ABB',
  Vietbank: 'VBB',
  KienlongBank: 'KLB',

  // Securities & Insurance
  'Chứng khoán SSI': 'SSI',
  'SSI Research': 'SSI',
  'Chứng khoán VNDirect': 'VND',
  VNDirect: 'VND',
  VNDIRECT: 'VND',
  'Chứng khoán Vietcap': 'VCI',
  'Chứng khoán Bản Việt': 'VCI',
  Vietcap: 'VCI',
  VIETCAP: 'VCI',
  'Chứng khoán HSC': 'HCM',
  'Chứng khoán TP.HCM': 'HCM',
  HSC: 'HCM',
  'Chứng khoán SHS': 'SHS',
  'Chứng khoán Sài Gòn - Hà Nội': 'SHS',
  'Chứng khoán MBS': 'MBS',
  'Chứng khoán MB': 'MBS',
  'Chứng khoán VIX': 'VIX',
  'Chứng khoán FPT': 'FTS',
  FPTS: 'FTS',
  'Chứng khoán BIDV': 'BSI',
  'Chứng khoán VietinBank': 'CTS',
  'Chứng khoán Tiên Phong': 'ORS',
  Agriseco: 'AGR',
  'Chứng khoán Agribank': 'AGR',
  'Chứng khoán Bảo Việt': 'BVS',
  BVSC: 'BVS',
  'Bảo Việt': 'BVH',
  'Chứng khoán Rồng Việt': 'VDS',

  // Real Estate & Construction
  Vingroup: 'VIC',
  Vinhomes: 'VHM',
  'Vincom Retail': 'VRE',
  Vincom: 'VRE',
  Novaland: 'NVL',
  'Phát Đạt': 'PDR',
  'Nam Long': 'NLG',
  'Khang Điền': 'KDH',
  'Đất Xanh': 'DXG',
  'DIC Corp': 'DIG',
  'Tập đoàn CEO': 'CEO',
  'CEO Group': 'CEO',
  'Tập đoàn Hà Đô': 'HDG',
  'Hà Đô': 'HDG',
  'Tài chính Hoàng Huy': 'TCH',
  Coteccons: 'CTD',
  'Xây dựng Hòa Bình': 'HBC',
  Vinaconex: 'VCG',
  'Hạ tầng Đèo Cả': 'HHV',
  'Đèo Cả': 'HHV',
  'Hạ tầng Kỹ thuật TP.HCM': 'CII',
  Lizen: 'LCG',

  // Industrial Parks & Rubber
  'Becamex IDC': 'BCM',
  Becamex: 'BCM',
  'Đô thị Kinh Bắc': 'KBC',
  'Kinh Bắc': 'KBC',
  IDICO: 'IDC',
  'Sonadezi Châu Đức': 'SZC',
  Sonadezi: 'SZC',
  Viglacera: 'VGC',
  'Tập đoàn Cao su Việt Nam': 'GVR',
  'Tập đoàn Cao su': 'GVR',
  'Cao su Phước Hòa': 'PHR',
  'Sài Gòn VRG': 'SIP',
  'Nam Tân Uyên': 'NTC',
  'Long Hậu': 'LHG',
  'Tín Nghĩa': 'TIP',

  // Steel & Materials
  'Tập đoàn Hòa Phát': 'HPG',
  'Hòa Phát': 'HPG',
  'Tập đoàn Hoa Sen': 'HSG',
  'Hoa Sen': 'HSG',
  'Thép Nam Kim': 'NKG',
  'Nam Kim': 'NKG',
  'Xi măng Hà Tiên': 'HT1',
  'Xi măng Bỉm Sơn': 'BCC',
  Bimico: 'KSB',
  Vicostone: 'VCS',
  'Phú Tài': 'PTB',
  'Nhựa Bình Minh': 'BMP',
  'Nhựa Tiền Phong': 'NTP',

  // Oil, Gas & Chemicals
  'PV Gas': 'GAS',
  'PV GAS': 'GAS',
  Petrolimex: 'PLX',
  'Lọc hóa dầu Bình Sơn': 'BSR',
  'Lọc dầu Bình Sơn': 'BSR',
  'Nhà máy lọc dầu Dung Quất': 'BSR',
  'Lọc dầu Dung Quất': 'BSR',
  'Nhà máy Dung Quất': 'BSR',
  'Dung Quất': 'BSR',
  PTSC: 'PVS',
  'PV Drilling': 'PVD',
  PVTrans: 'PVT',
  PVOIL: 'OIL',
  'PV Oil': 'OIL',
  'Hóa chất Đức Giang': 'DGC',
  'Đức Giang': 'DGC',
  'Đạm Cà Mau': 'DCM',
  'Phân bón Cà Mau': 'DCM',
  'Đạm Phú Mỹ': 'DPM',
  'Hóa chất Cơ bản Miền Nam': 'CSV',
  'Phân bón Bình Điền': 'BFC',

  // Power & Utilities
  'PV Power': 'POW',
  'PV POWER': 'POW',
  'Cơ Điện Lạnh': 'REE',
  'REE Corp': 'REE',
  'Tập đoàn PC1': 'PC1',
  'Nhơn Trạch 2': 'NT2',
  'Điện Gia Lai': 'GEG',
  Gelex: 'GEX',
  GELEX: 'GEX',
  EVNGENCO3: 'PGV',
  'Nhiệt điện Quảng Ninh': 'QTP',
  'Nhiệt điện Hải Phòng': 'HND',
  Biwase: 'BWE',
  BIWASE: 'BWE',
  'Nước Thủ Dầu Một': 'TDM',

  // Ports, Aviation & Logistics
  Gemadept: 'GMD',
  'Vận tải và Xếp dỡ Hải An': 'HAH',
  'Xếp dỡ Hải An': 'HAH',
  'Hải An': 'HAH',
  Viconship: 'VSC',
  'Cảng Hải Phòng': 'PHP',
  'Cảng Sài Gòn': 'SGP',
  'Tổng công ty Cảng hàng không': 'ACV',
  'Cảng hàng không Việt Nam': 'ACV',
  'Vietnam Airlines': 'HVN',
  Vietjet: 'VJC',
  VietJet: 'VJC',
  'Sài Gòn Cargo': 'SCS',
  Transimex: 'TMS',
  VIMC: 'MVN',
  'Hàng hải Việt Nam': 'MVN',

  // Retail & Consumer
  'Thế Giới Di Động': 'MWG',
  'Bách Hóa Xanh': 'MWG',
  'Điện Máy Xanh': 'MWG',
  'FPT Retail': 'FRT',
  'Nhà thuốc Long Châu': 'FRT',
  'Long Châu': 'FRT',
  Digiworld: 'DGW',
  'Vàng bạc Đá quý Phú Nhuận': 'PNJ',
  PNJ: 'PNJ',
  'Masan Consumer': 'MCH',
  Masan: 'MSN',
  Vinamilk: 'VNM',
  Sabeco: 'SAB',
  'Đường Quảng Ngãi': 'QNS',
  'Tập đoàn KIDO': 'KDC',
  KIDO: 'KDC',
  'TTC AgriS': 'SBT',
  'Thành Thành Công - Biên Hòa': 'SBT',
  VEAM: 'VEA',

  // Export, Seafood, Textile & Agri
  'Vĩnh Hoàn': 'VHC',
  'Thủy sản Nam Việt': 'ANV',
  Navico: 'ANV',
  'Nam Việt': 'ANV',
  'Thủy sản IDI': 'IDI',
  'Thực phẩm Sao Ta': 'FMC',
  'Sao Ta': 'FMC',
  Camimex: 'CMX',
  'Thủy sản Minh Phú': 'MPC',
  'Minh Phú': 'MPC',
  'Dệt may TNG': 'TNG',
  'May Sông Hồng': 'MSH',
  'Dệt may Thành Công': 'TCM',
  Gilimex: 'GIL',
  Dabaco: 'DBC',
  'Nông nghiệp BAF': 'BAF',
  'BAF Việt Nam': 'BAF',
  'Hoàng Anh Gia Lai': 'HAG',
  HAGL: 'HAG',
  'Tập đoàn PAN': 'PAN',
  'Lộc Trời': 'LTG',
  'Gạo Trung An': 'TAR',
};

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Sort brand keys longest-first so "FPT Retail" / "FPT Telecom" / "Masan Consumer" win over shorter prefixes.
const SORTED_BRAND_PATTERN = Object.keys(BRANDS)
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');

const BRAND_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${SORTED_BRAND_PATTERN})(?![\\p{L}\\p{N}])`, 'gu');

/** Explicit stock/exchange prefix cues allow tickers like VND/CEO that otherwise collide with common acronyms. */
const STRICT_STOCK_CUE_RE =
  /(?:[Cc]ổ phiếu|(?:HOSE|HNX|UPCoM|UPCOM):|\((?:HOSE|HNX|UPCoM|UPCOM):\s*)\s*([A-Z][A-Z0-9]{2})(?![\p{L}\p{N}])/gu;

/** A bare three-letter word is usually not a ticker, so a code needs a cue in front or its own brackets. */
const CODE_RE =
  /(?:(?:[Cc]ổ phiếu|(?<![\p{L}])[Mm]ã|(?:HOSE|HNX|UPCoM|UPCOM):)\s*|\((?:(?:HOSE|HNX|UPCoM|UPCOM):\s*)?(?=[A-Z0-9]{3}\)))([A-Z][A-Z0-9]{2})(?![\p{L}\p{N}])/gu;

const NOT_TICKERS = new Set(
  'GDP CPI PMI FDI ODA USD EUR JPY CNY VND ETF IPO CEO CFO FED ECB IMF WTO WHO ADB OPEC SEC NHNN BOT PPP EPS ROE ROA VAT AFC USA UAE ASM AUM NDT KRX DXY WTI LNG LPG HNX AFP SBV CVE OTP PIN DNS VPN SOC'.split(
    ' ',
  ),
);

export function extractVnTickers(title: string): string[] {
  if (!title) return [];
  const found = new Set<string>();
  const matches: Array<{ index: number; ticker: string }> = [];

  for (const m of title.matchAll(STRICT_STOCK_CUE_RE)) {
    const code = m[1];
    if (Object.hasOwn(VN_TICKER_SECTOR_MAP, code)) {
      matches.push({ index: m.index ?? 0, ticker: code });
    }
  }
  for (const m of title.matchAll(CODE_RE)) {
    const code = m[1];
    // A bare bracket also wraps foreign tickers ("Apple (AAP)"): it needs a code from the VN map.
    // An exchange prefix ("(HOSE: XYZ)"), "cổ phiếu" or "mã" already says the code is Vietnamese.
    const bareBracket = m[0].startsWith('(') && !/^\(\s*(?:HOSE|HNX|UPCOM):/i.test(m[0]);
    if (!NOT_TICKERS.has(code) && (!bareBracket || Object.hasOwn(VN_TICKER_SECTOR_MAP, code))) {
      matches.push({ index: m.index ?? 0, ticker: code });
    }
  }
  for (const m of title.matchAll(BRAND_RE)) {
    const mapped = BRANDS[m[1]];
    if (mapped) {
      matches.push({ index: m.index ?? 0, ticker: mapped });
    }
  }

  matches.sort((a, b) => a.index - b.index);
  for (const entry of matches) {
    found.add(entry.ticker);
    if (found.size >= 8) break;
  }
  return [...found];
}

const wordRe = (pattern: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, 'iu');

const SECTOR_KEYWORD_RULES: ReadonlyArray<{ sector: VnSectorId; re: RegExp }> = [
  {
    sector: 'banking',
    re: wordRe(
      'ngân hàng|nhnn|sbv|tín dụng|nợ xấu|casa|room tín dụng|lãi suất huy động|lãi suất cho vay|liên ngân hàng|commercial banks?|credit growth|non-performing loans?',
    ),
  },
  {
    sector: 'securities',
    re: wordRe(
      'chứng khoán|vn-index|vnindex|vn30|hnx-index|krx|thanh khoản sàn|tự doanh|khối ngoại mua ròng|khối ngoại bán ròng|ủy ban chứng khoán|ubcknn|brokerage|stock market|equities',
    ),
  },
  {
    sector: 'real_estate',
    re: wordRe(
      'bất động sản|nhà ở xã hội|chung cư|căn hộ|đấu giá đất|luật đất đai|mặt bằng bán lẻ|xây dựng hạ tầng|cao tốc|giải ngân đầu tư công|real estate|property developers?|housing market',
    ),
  },
  {
    sector: 'industrial_parks',
    re: wordRe(
      'khu công nghiệp|kcn|khu chế xuất|khu kinh tế|bất động sản công nghiệp|thuê đất công nghiệp|cao su tự nhiên|industrial parks?|industrial zones?',
    ),
  },
  {
    sector: 'steel_materials',
    re: wordRe(
      'giá thép|thép xây dựng|thép cuộn cán nóng|hrc|quặng sắt|xi măng|vật liệu xây dựng|đá xây dựng|steel prices?|hot-rolled coil|iron ore|cement',
    ),
  },
  {
    sector: 'oil_gas',
    re: wordRe(
      'dầu khí|xăng dầu|giá xăng|giá dầu|lọc hóa dầu|khí đốt|lng|lô b|ô môn|phân bón|đạm urê|hóa chất|phốt pho|brent|wti|opec|crude oil|refinery|petrochemical|fertilizer',
    ),
  },
  {
    sector: 'power_utilities',
    re: wordRe(
      'điện lực|evn|thủy điện|nhiệt điện|điện gió|điện mặt trời|điện khí|năng lượng tái tạo|phát điện|giá điện|quy hoạch điện|truyền tải điện|cấp nước|hydropower|power grid|electricity tariff|renewable energy',
    ),
  },
  {
    sector: 'ports_logistics',
    re: wordRe(
      'cảng biển|vận tải biển|cước tàu|cước vận tải|container|hàng hải|cái mép|lạch huyện|hàng không|sân bay|kho bãi|logistics|chuỗi cung ứng|port throughput|maritime shipping|freight rates?|container shipping|aviation',
    ),
  },
  {
    sector: 'tech_telecom',
    re: wordRe(
      'viễn thông|bán dẫn|trí tuệ nhân tạo|chuyển đổi số|an ninh mạng|an toàn thông tin|trung tâm dữ liệu|data center|đám mây|cloud|phần mềm|cáp quang biển|5g|semiconductors?|cybersecurity|telecom',
    ),
  },
  {
    sector: 'retail_consumer',
    re: wordRe(
      'bán lẻ|tiêu dùng|sức mua|siêu thị|chuỗi nhà thuốc|thương mại điện tử|trang sức|bia rượu|fmcg|retail sales|consumer spending|e-commerce',
    ),
  },
  {
    sector: 'export_agri',
    re: wordRe(
      'xuất khẩu nông sản|thủy sản|cá tra|tôm xuất khẩu|dệt may|da giày|gỗ xuất khẩu|lúa gạo|xuất khẩu gạo|cà phê|hồ tiêu|sầu riêng|chăn nuôi|giá heo|seafood|pangasius|shrimp|garment|textile|rice export|coffee|agribusiness',
    ),
  },
];

const IMPACT_TAG_RULES: ReadonlyArray<{ tag: MacroImpactTag; re: RegExp }> = [
  {
    tag: 'rates',
    re: wordRe(
      'lãi suất|fed|fomc|sbv|nhnn|ngân hàng trung ương|liên ngân hàng|tín phiếu|omo|bơm ròng|hút ròng|lợi suất trái phiếu|tín dụng|interest rates?|cuts? rates?|hikes? rates?|rate cuts?|rate hikes?|central bank|monetary policy|sofr|treasury yields?',
    ),
  },
  {
    tag: 'fx',
    re: wordRe(
      'tỷ giá|usd/vnd|ngoại hối|dự trữ ngoại hối|đồng usd|chỉ số dxy|dxy|phá giá tiền|mất giá đồng|exchange rates?|currency|devaluation|forex|dollar index',
    ),
  },
  {
    tag: 'cpi_fuel',
    re: wordRe(
      'cpi|lạm phát|giá xăng|giá dầu|xăng dầu|ron95|petrolimex|giá điện|giá thực phẩm|giá heo|brent|wti|opec|khí đốt|lng|inflation|consumer prices?|fuel prices?|oil prices?|crude',
    ),
  },
  {
    tag: 'trade_tariff',
    re: wordRe(
      'thuế quan|thuế đối ứng|áp thuế|phòng vệ thương mại|chống bán phá giá|xuất khẩu|nhập khẩu|xuất siêu|nhập siêu|cán cân thương mại|cảng biển|cước tàu|vận tải biển|chuỗi cung ứng|fta|tariffs?|trade war|anti-dumping|exports?|imports?|supply chain|freight',
    ),
  },
  {
    tag: 'cyber_breach',
    re: wordRe(
      'an ninh mạng|tấn công mạng|mã độc|ransomware|malware|lỗ hổng|cve-\\d{4}-\\d+|zero-day|0-day|rò rỉ dữ liệu|đánh cắp dữ liệu|lừa đảo trực tuyến|phishing|ddos|bị hack|cyber\\s*attacks?|data breach|vulnerabilit(?:y|ies)|exploits?|compromised',
    ),
  },
  {
    tag: 'policy_reg',
    re: wordRe(
      'nghị định|nghị quyết|thông tư|dự thảo luật|dự thảo nghị định|quốc hội|chính phủ|thủ tướng|bộ chính trị|đầu tư công|giải ngân|quy hoạch|ban hành|decree|regulation|legislation|parliament|public investment|compliance',
    ),
  },
  {
    tag: 'semi_ai',
    re: wordRe(
      'bán dẫn|chip|gpu|trí tuệ nhân tạo|llm|mô hình ngôn ngữ|trung tâm dữ liệu|data center|nvidia|tsmc|openai|anthropic|claude|gemini|deepseek|semiconductors?|wafer|foundry|frontier models?',
    ),
  },
  {
    tag: 'geopolitics',
    re: wordRe(
      'chiến sự|chiến tranh|xung đột|quân sự|tên lửa|không kích|trừng phạt|cấm vận|biển đông|hoàng sa|trường sa|eo biển|hormuz|biển đỏ|đài loan|ukraine|iran|israel|gaza|triều tiên|đảo chính|ngừng bắn|war|conflict|airstrikes?|missiles?|sanctions?|embargo|south china sea|strait|ceasefire|geopolitics?',
    ),
  },
];

const UPPERCASE_AI_RE = /(?<![\p{L}\p{N}])AI(?![\p{L}\p{N}])/u;

interface WeightedLexiconEntry {
  phrase: string;
  weight: number;
  re: RegExp;
}

function buildLexiconEntries(pairs: ReadonlyArray<[string, number]>): WeightedLexiconEntry[] {
  return [...pairs]
    .sort((a, b) => b[0].length - a[0].length)
    .map(([phrase, weight]) => ({
      phrase,
      weight,
      re: new RegExp(`(?<![\\p{L}\\p{N}])(${escapeRegExp(phrase)})(?![\\p{L}\\p{N}])`, 'giu'),
    }));
}

// Multi-word directional phrases evaluated BEFORE single tokens so "hạ lãi suất" / "giảm lãi suất"
// scores dovish-positive (+0.65) instead of generic negative "giảm".
const COMPOUND_SENTIMENT_ENTRIES = buildLexiconEntries([
  // Neutral phrases that contain a directional word; weight 0 only claims the span
  ['lãi suất', 0],
  ['lãi vay', 0],
  ['tăng cường', 0],
  ['giảm trừ', 0],
  ['by default', 0],
  ['default settings', 0],
  // The direction follows the noun here
  ['lãi suất tăng', -0.6],
  ['lãi suất giảm', 0.6],
  ['lãi vay tăng', -0.6],
  ['lãi vay giảm', 0.6],
  ['giá xăng tăng', -0.45],
  ['giá xăng dầu tăng', -0.45],
  ['giảm thuế', 0.5],
  ['giảm nghèo', 0.45],
  ['giảm phát thải', 0.35],
  ['ngăn tấn công mạng', 0.3],

  // Positive / dovish / upside compound phrases
  ['hạ lãi suất', 0.65],
  ['giảm lãi suất', 0.65],
  ['cắt giảm lãi suất', 0.65],
  ['nới lỏng tiền tệ', 0.6],
  ['nới room tín dụng', 0.6],
  ['lạm phát hạ nhiệt', 0.6],
  ['tỷ giá hạ nhiệt', 0.55],
  ['cut rates', 0.65],
  ['cuts rates', 0.65],
  ['cut interest rates', 0.65],
  ['cuts interest rates', 0.65],
  ['rate cut', 0.6],
  ['rate cuts', 0.6],
  ['cooling inflation', 0.55],
  ['inflation cools', 0.55],
  ['lợi nhuận tăng', 0.7],
  ['doanh thu tăng', 0.65],
  ['xuất khẩu tăng', 0.6],
  ['xuất siêu kỷ lục', 0.8],
  ['lãi kỷ lục', 0.85],
  ['cao kỷ lục', 0.7],
  ['kỷ lục mới', 0.65],
  ['vượt kế hoạch', 0.7],
  ['vượt dự báo', 0.7],
  ['tăng trần', 0.8],
  ['lập đỉnh', 0.65],
  ['lãi lớn', 0.7],
  ['mua ròng', 0.55],
  ['trúng thầu', 0.65],
  ['trúng gói thầu', 0.7],
  ['chia cổ tức', 0.45],
  ['trả cổ tức', 0.45],
  ['ký kết thỏa thuận', 0.55],
  ['ký hợp đồng', 0.55],
  ['ngừng bắn', 0.6],
  ['hạ nhiệt căng thẳng', 0.6],
  ['phục hồi mạnh', 0.7],
  ['tăng trưởng mạnh', 0.7],
  ['record profit', 0.8],
  ['beats estimates', 0.7],
  ['all-time high', 0.65],
  ['net buying', 0.55],
  ['wins contract', 0.65],
  ['peace deal', 0.65],
  ['trade deal', 0.6],

  // Negative / hawkish / distress / breach compound phrases
  ['tăng lãi suất', -0.65],
  ['nâng lãi suất', -0.65],
  ['thắt chặt tiền tệ', -0.6],
  ['lạm phát tăng', -0.6],
  ['tỷ giá tăng nóng', -0.65],
  ['áp thuế', -0.6],
  ['tăng thuế', -0.55],
  ['hike rates', -0.65],
  ['hikes rates', -0.65],
  ['raises interest rates', -0.65],
  ['rate hike', -0.6],
  ['rate hikes', -0.6],
  ['imposes tariffs', -0.6],
  ['lợi nhuận giảm', -0.75],
  ['doanh thu giảm', -0.65],
  ['xuất khẩu giảm', -0.6],
  ['giảm sâu', -0.65],
  ['giảm mạnh', -0.6],
  ['sụt giảm', -0.65],
  ['suy giảm', -0.55],
  ['giảm sàn', -0.8],
  ['bán tháo', -0.8],
  ['bán ròng', -0.55],
  ['thua lỗ', -0.8],
  ['báo lỗ', -0.8],
  ['vỡ nợ', -0.9],
  ['phá sản', -0.9],
  ['nợ xấu tăng', -0.7],
  ['bị phạt', -0.7],
  ['xử phạt', -0.65],
  ['khởi tố', -0.8],
  ['bắt tạm giam', -0.8],
  ['hủy niêm yết', -0.85],
  ['đình chỉ giao dịch', -0.75],
  ['trượt thầu', -0.65],
  ['lao dốc', -0.75],
  ['tấn công mạng', -0.8],
  ['rò rỉ dữ liệu', -0.8],
  ['lỗ hổng nghiêm trọng', -0.75],
  ['bị hack', -0.8],
  ['chiến sự leo thang', -0.8],
  ['không kích', -0.75],
  ['thiệt mạng', -0.8],
  ['tử vong', -0.8],
  ['ransomware attack', -0.85],
  ['data breach', -0.8],
  ['cyberattack', -0.8],
  ['zero-day', -0.65],
  ['sell-off', -0.75],
  ['bankruptcy', -0.9],
]);

// "lãi suất <loại, kỳ hạn> tăng/giảm": only words naming which rate may sit in between.
const RATE_QUALIFIERS =
  '(?:\\s+(?:trái phiếu|kho bạc|chính phủ|huy động|cho vay|tiết kiệm|tiền gửi|liên ngân hàng|điều hành|cơ bản|qua đêm|tái cấp vốn|tái chiết khấu|dài hạn|ngắn hạn|kỳ hạn|\\d+ (?:năm|tháng)|mỹ|fed|usd|vnd)){1,5}';
const RATE_MOVE_ENTRIES: WeightedLexiconEntry[] = (
  [
    ['tăng', -0.5],
    ['giảm', 0.5],
  ] as const
).map(([verb, weight]) => ({
  phrase: `lãi suất … ${verb}`,
  weight,
  re: new RegExp(`(?<![\\p{L}\\p{N}])lãi suất${RATE_QUALIFIERS}\\s+${verb}(?![\\p{L}\\p{N}])`, 'giu'),
}));

const SINGLE_SENTIMENT_ENTRIES = buildLexiconEntries([
  // Positive single/short tokens
  ['tăng trưởng', 0.5],
  ['khởi sắc', 0.55],
  ['bứt phá', 0.6],
  ['phục hồi', 0.5],
  ['hồi phục', 0.5],
  ['tích cực', 0.45],
  ['đột phá', 0.55],
  ['hưởng lợi', 0.5],
  ['nâng hạng', 0.6],
  ['tăng', 0.35],
  ['lãi', 0.4],
  ['dovish', 0.5],
  ['surges', 0.5],
  ['rallies', 0.55],
  ['rebounds', 0.5],
  ['recovers', 0.5],
  ['bullish', 0.55],
  ['breakthrough', 0.55],
  ['ceasefire', 0.55],
  ['upgraded', 0.5],

  // Negative single/short tokens
  ['suy thoái', -0.75],
  ['khủng hoảng', -0.8],
  ['đình trệ', -0.6],
  ['gián đoạn', -0.55],
  ['ách tắc', -0.55],
  ['căng thẳng', -0.5],
  ['xung đột', -0.65],
  ['trừng phạt', -0.6],
  ['ransomware', -0.8],
  ['malware', -0.7],
  ['lừa đảo', -0.65],
  ['thiệt hại', -0.65],
  ['rủi ro', -0.4],
  ['nguy cơ', -0.4],
  ['sự cố', -0.55],
  ['giảm', -0.35],
  ['lỗ', -0.5],
  ['hawkish', -0.5],
  ['recession', -0.75],
  ['crisis', -0.8],
  ['default', -0.85],
  ['plunges', -0.75],
  ['slumps', -0.65],
  ['disruption', -0.55],
  ['outage', -0.6],
  ['sanctions', -0.6],
  ['airstrike', -0.75],
  ['bearish', -0.55],
  ['fined', -0.65],
]);

// Matches negation / refutation / avoidance cues immediately preceding a sentiment span (without crossing clause punctuation).
const RELIEF_PREFIX_RE =
  /(?:tránh được|tránh khỏi|ngăn chặn|đẩy lùi|khắc phục|vá xong|gỡ bỏ|thoát khỏi|avoids?|avoided|averts?|averted|prevents?|prevented|lifts?|lifted)\s+(?:được\s+|khỏi\s+|nguy cơ\s+)?$/iu;

const NEGATION_PREFIX_RE =
  /(?:không|chưa|chẳng|bác bỏ|phủ nhận|đính chính|not|never|no longer|denies|denied|rejects?|rejected|dismisses|dismissed)\s+(?:hề\s+|còn\s+|có\s+|bị\s+|được\s+|thể\s+)?(?:tin đồn\s+|thông tin\s+|khả năng\s+|nguy cơ\s+|việc\s+)?$/iu;

function adjustWeightForNegation(prefixSlice: string, weight: number): number {
  if (RELIEF_PREFIX_RE.test(prefixSlice)) {
    return weight < 0 ? Math.abs(weight) * 0.65 : -weight * 0.5;
  }
  if (NEGATION_PREFIX_RE.test(prefixSlice)) {
    // "không tăng" -> mildly negative (-0.45 * +w); "bác bỏ tin đồn vỡ nợ" -> mildly positive (+0.35 * |w|)
    return weight > 0 ? -weight * 0.45 : Math.abs(weight) * 0.35;
  }
  return weight;
}

export function scoreHeadlineSentiment(text: string): number {
  const normalized = text.normalize('NFC').trim();
  if (!normalized) return 0;

  const consumed = new Uint8Array(normalized.length);
  let rawSum = 0;

  const applyEntries = (entries: readonly WeightedLexiconEntry[]) => {
    for (const entry of entries) {
      for (const m of normalized.matchAll(entry.re)) {
        const start = m.index ?? 0;
        const end = start + m[0].length;
        let overlaps = false;
        for (let i = start; i < end; i += 1) {
          if (consumed[i]) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;
        for (let i = start; i < end; i += 1) consumed[i] = 1;

        const clauseWindow = normalized.slice(Math.max(0, start - 36), start);
        const lastPunctIdx = Math.max(
          clauseWindow.lastIndexOf(','),
          clauseWindow.lastIndexOf(';'),
          clauseWindow.lastIndexOf('.'),
          clauseWindow.lastIndexOf(':'),
          clauseWindow.lastIndexOf('—'),
          clauseWindow.lastIndexOf('–'),
        );
        const immediatePrefix = lastPunctIdx >= 0 ? clauseWindow.slice(lastPunctIdx + 1) : clauseWindow;
        rawSum += adjustWeightForNegation(immediatePrefix, entry.weight);
      }
    }
  };

  applyEntries(RATE_MOVE_ENTRIES);
  applyEntries(COMPOUND_SENTIMENT_ENTRIES);
  applyEntries(SINGLE_SENTIMENT_ENTRIES);

  if (rawSum === 0) return 0;
  const bounded = Number(Math.tanh(rawSum).toFixed(2));
  return Object.is(bounded, -0) ? 0 : bounded;
}

export function extractVnSectors(text: string, matchedTickers?: readonly string[]): VnSectorId[] {
  if (!text && (!matchedTickers || matchedTickers.length === 0)) return [];
  const tickers = matchedTickers ?? extractVnTickers(text);
  const sectors = new Set<VnSectorId>();

  for (const ticker of tickers) {
    const mapped = VN_TICKER_SECTOR_MAP[ticker];
    if (mapped) sectors.add(mapped);
  }

  if (text) {
    for (const rule of SECTOR_KEYWORD_RULES) {
      if (rule.re.test(text)) {
        sectors.add(rule.sector);
      }
    }
    if (UPPERCASE_AI_RE.test(text)) {
      sectors.add('tech_telecom');
    }
  }

  return [...sectors];
}

export function extractMacroImpactTags(text: string): MacroImpactTag[] {
  if (!text) return [];
  const tags = new Set<MacroImpactTag>();
  for (const rule of IMPACT_TAG_RULES) {
    if (rule.re.test(text)) {
      tags.add(rule.tag);
    }
  }
  if (UPPERCASE_AI_RE.test(text)) {
    tags.add('semi_ai');
  }
  return [...tags];
}

export function classifyHeadlineSignals(text: string): {
  tickers: string[];
  sectors: VnSectorId[];
  sentimentScore: number;
  impactTags: MacroImpactTag[];
} {
  const normalized = (text ?? '').normalize('NFC').trim();
  if (!normalized) {
    return { tickers: [], sectors: [], sentimentScore: 0, impactTags: [] };
  }
  const tickers = extractVnTickers(normalized);
  const sectors = extractVnSectors(normalized, tickers);
  const sentimentScore = scoreHeadlineSentiment(normalized);
  const impactTags = extractMacroImpactTags(normalized);
  return { tickers, sectors, sentimentScore, impactTags };
}
