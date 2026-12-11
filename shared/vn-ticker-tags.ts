// Rule-based ticker tagging of Vietnamese headlines, no AI. Approach and brand names adapted from
// github.com/twan507/dlck-vn backend/etl/news_alias.py (MIT, © twan507).
const BRANDS: Record<string, string> = {
  Vietcombank: 'VCB', BIDV: 'BID', VietinBank: 'CTG', VPBank: 'VPB', Techcombank: 'TCB', Sacombank: 'STB',
  MBBank: 'MBB', ACB: 'ACB', HDBank: 'HDB', TPBank: 'TPB', SeABank: 'SSB', Eximbank: 'EIB',
  Vingroup: 'VIC', Vinhomes: 'VHM', Vincom: 'VRE', Vinamilk: 'VNM', 'Hòa Phát': 'HPG', Masan: 'MSN',
  Vietjet: 'VJC', 'Vietnam Airlines': 'HVN', FPT: 'FPT', 'Thế Giới Di Động': 'MWG', 'Bách Hóa Xanh': 'MWG',
  PNJ: 'PNJ', Sabeco: 'SAB', Petrolimex: 'PLX', 'PV Gas': 'GAS', 'PV Power': 'POW', Novaland: 'NVL',
  'Phát Đạt': 'PDR', 'Nam Long': 'NLG', 'Kinh Bắc': 'KBC', Gelex: 'GEX', Coteccons: 'CTD', Digiworld: 'DGW',
  HAGL: 'HAG', 'Bảo Việt': 'BVH', 'Viettel Post': 'VTP', 'Viettel Global': 'VGI',
};

const BRAND_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${Object.keys(BRANDS).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
/** A bare three-letter word is usually not a ticker, so a code needs a cue in front or its own brackets. */
const CODE_RE = /(?:(?:[Cc]ổ phiếu|(?<![\p{L}])[Mm]ã|HOSE:|HNX:|UPCoM:)\s*|\((?:HOSE:\s*|HNX:\s*|UPCoM:\s*)?(?=[A-Z0-9]{3}\)))([A-Z][A-Z0-9]{2})(?![\p{L}\p{N}])/gu;
const NOT_TICKERS = new Set(
  'GDP CPI PMI FDI ODA USD EUR JPY CNY VND ETF IPO CEO CFO FED ECB IMF WTO WHO ADB OPEC SEC NHNN BOT PPP EPS ROE ROA VAT AFC USA UAE ASM AUM NDT KRX DXY WTI LNG LPG HNX AFP SBV CVE'.split(' '),
);

export function extractVnTickers(title: string): string[] {
  const found = new Set<string>();
  for (const m of title.matchAll(CODE_RE)) if (!NOT_TICKERS.has(m[1])) found.add(m[1]);
  for (const m of title.matchAll(BRAND_RE)) found.add(BRANDS[m[1]]);
  return [...found].slice(0, 5);
}
