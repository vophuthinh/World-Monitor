import type { NewsCategory } from '@shared/types';

export interface GeoKeywordRule {
  pattern: RegExp;
  name: string;
  lat: number;
  lon: number;
}

function geoRe(alternation: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternation})(?![\\p{L}\\p{N}])`, 'iu');
}

export const GEO_GAZETTEER: readonly GeoKeywordRule[] = [
  { pattern: geoRe('hoàng sa|paracel'), name: 'Quần đảo Hoàng Sa (VN)', lat: 16.48, lon: 111.98 },
  { pattern: geoRe('trường sa|spratly|song tử tây|sinh tồn'), name: 'Quần đảo Trường Sa (VN)', lat: 9.95, lon: 113.85 },
  { pattern: geoRe('biển đông|south china sea|vịnh bắc bộ|tonkin'), name: 'Biển Đông', lat: 14.5, lon: 112.0 },
  { pattern: geoRe('hà nội|hanoi'), name: 'Hà Nội, Việt Nam', lat: 21.0285, lon: 105.8542 },
  { pattern: geoRe('tp\\.?\\s*hcm|hồ chí minh|ho chi minh|saigon|sài gòn'), name: 'TP.HCM, Việt Nam', lat: 10.7769, lon: 106.7009 },
  { pattern: geoRe('đà nẵng|da nang'), name: 'Đà Nẵng, Việt Nam', lat: 16.0544, lon: 108.2022 },
  { pattern: geoRe('hải phòng|hai phong'), name: 'Hải Phòng, Việt Nam', lat: 20.8449, lon: 106.6881 },
  { pattern: geoRe('quảng ninh|quang ninh|hạ long|ha long|móng cái|mong cai'), name: 'Quảng Ninh, Việt Nam', lat: 20.9599, lon: 107.0425 },
  { pattern: geoRe('lạng sơn|lang son|hữu nghị'), name: 'Lạng Sơn, Việt Nam', lat: 21.8537, lon: 106.7615 },
  { pattern: geoRe('khánh hòa|khanh hoa|cam ranh|nha trang'), name: 'Khánh Hòa / Cam Ranh, Việt Nam', lat: 11.9981, lon: 109.2194 },
  { pattern: geoRe('phú quốc|phu quoc'), name: 'Phú Quốc, Việt Nam', lat: 10.2289, lon: 103.9572 },
  { pattern: geoRe('cần thơ|can tho|đồng bằng sông cửu long|đbscl|sông hậu|mekong'), name: 'Cần Thơ · ĐBSCL, Việt Nam', lat: 10.0452, lon: 105.7469 },
  { pattern: geoRe('việt nam|vietnam|vn-index|nhnn'), name: 'Việt Nam', lat: 16.0, lon: 107.8 },
  { pattern: geoRe('hormuz'), name: 'Strait of Hormuz', lat: 26.5, lon: 56.5 },
  { pattern: geoRe('red sea|biển đỏ|bab el-mandeb|houthi|yemen'), name: 'Biển Đỏ / Bab el-Mandeb', lat: 14.5, lon: 42.5 },
  { pattern: geoRe('suez'), name: 'Kênh đào Suez', lat: 30.5, lon: 32.3 },
  { pattern: geoRe('malacca'), name: 'Eo biển Malacca', lat: 2.5, lon: 101.5 },
  { pattern: geoRe('singapore strait|eo biển singapore'), name: 'Eo biển Singapore', lat: 1.22, lon: 103.92 },
  { pattern: geoRe('sunda strait|eo biển sunda|lombok strait|eo biển lombok|makassar strait'), name: 'Eo biển Sunda / Lombok', lat: -6.1, lon: 105.85 },
  { pattern: geoRe('luzon strait|eo biển luzon|bashi channel'), name: 'Eo biển Luzon', lat: 20.5, lon: 121.5 },
  { pattern: geoRe('natuna'), name: 'Biển Natuna (Indonesia)', lat: 4.0, lon: 108.2 },
  { pattern: geoRe('taiwan|đài loan|taipei|đài bắc|tsmc'), name: 'Đài Loan', lat: 24.0, lon: 120.8 },
  { pattern: geoRe('ukraine|kyiv|kiev|kharkiv|odesa|crimea|zaporizhzhia|donetsk'), name: 'Ukraine', lat: 49.0, lon: 31.4 },
  { pattern: geoRe('gaza|israel|tel aviv|jerusalem|lebanon|beirut|hezbollah|syria|damascus'), name: 'Trung Đông / Levant', lat: 31.8, lon: 35.0 },
  { pattern: geoRe('iran|tehran|natanz'), name: 'Iran', lat: 32.4, lon: 53.7 },
  { pattern: geoRe('russia|moscow|nga|kremlin'), name: 'Nga (Moscow)', lat: 55.75, lon: 37.62 },
  { pattern: geoRe('north korea|triều tiên|pyongyang|bình nhưỡng'), name: 'Triều Tiên', lat: 39.03, lon: 125.75 },
  { pattern: geoRe('south korea|hàn quốc|seoul'), name: 'Hàn Quốc', lat: 37.56, lon: 126.98 },
  { pattern: geoRe('japan|nhật bản|tokyo|boj|nikkei'), name: 'Nhật Bản', lat: 35.68, lon: 139.76 },
  { pattern: geoRe('china|trung quốc|beijing|bắc kinh|shanghai|thượng hải'), name: 'Trung Quốc', lat: 35.86, lon: 104.19 },
  { pattern: geoRe('philippines|manila|luzon|subic|palawan'), name: 'Philippines', lat: 14.6, lon: 120.98 },
  { pattern: geoRe('singapore'), name: 'Singapore', lat: 1.35, lon: 103.82 },
  { pattern: geoRe('malaysia|kuala lumpur|putrajaya|johor|penang'), name: 'Malaysia', lat: 3.14, lon: 101.69 },
  { pattern: geoRe('indonesia|jakarta|nusantara|surabaya'), name: 'Indonesia', lat: -6.2, lon: 106.82 },
  { pattern: geoRe('thailand|thái lan|bangkok|phuket'), name: 'Thái Lan', lat: 13.75, lon: 100.5 },
  { pattern: geoRe('campuchia|cambodia|phnom penh|phnôm pênh|sihanoukville'), name: 'Campuchia', lat: 11.55, lon: 104.92 },
  { pattern: geoRe('nước lào|cộng hòa dân chủ nhân dân lào|laos|vientiane|viêng chăn|luang prabang'), name: 'Lào', lat: 17.97, lon: 102.63 },
  { pattern: geoRe('myanmar|yangon|naypyidaw|mandalay'), name: 'Myanmar', lat: 19.76, lon: 96.07 },
  { pattern: geoRe('brunei|bandar seri begawan'), name: 'Brunei', lat: 4.9, lon: 114.94 },
  { pattern: geoRe('panama'), name: 'Kênh đào Panama', lat: 9.1, lon: -79.7 },
  { pattern: geoRe('fed|federal reserve|washington|white house|pentagon|wall street|silicon valley|mỹ|hoa kỳ'), name: 'Hoa Kỳ', lat: 38.9, lon: -77.04 },
  { pattern: geoRe('ecb|frankfurt|germany|nước đức|cộng hòa liên bang đức|berlin'), name: 'Đức / Khu vực Euro', lat: 50.11, lon: 8.68 },
  { pattern: geoRe('france|nước pháp|cộng hòa pháp|tổng thống pháp|paris'), name: 'Pháp', lat: 48.85, lon: 2.35 },
  { pattern: geoRe('uk|britain|london|nước anh|vương quốc anh|anh quốc|thủ tướng anh'), name: 'Vương quốc Anh', lat: 51.51, lon: -0.12 },
  { pattern: geoRe('india|ấn độ|new delhi|mumbai'), name: 'Ấn Độ', lat: 20.59, lon: 78.96 },
];

// A match report is not an event at a place worth plotting.
const SPORTS_HEADLINE_RE =
  /(?<!\p{L})(?:U1[5-9]|U2[0-3]|HCV|HCB|HCĐ|V-?League|World Cup|SEA Games|bóng đá|bóng chuyền|taekwondo|karate|cầu thủ|trận đấu|vòng đấu|bàn thắng|huy chương|football|soccer|premier league)(?!\p{L})/iu;

export function matchGeoLocation(text: string): { name: string; lat: number; lon: number } | null {
  const normalized = text ? text.normalize('NFC') : '';
  if (!normalized || SPORTS_HEADLINE_RE.test(normalized)) return null;
  for (const rule of GEO_GAZETTEER) {
    if (rule.pattern.test(normalized)) {
      return { name: rule.name, lat: rule.lat, lon: rule.lon };
    }
  }
  return null;
}

export interface FeedDefinition {
  name: string;
  category: NewsCategory;
  url: string;
}

export const CURATED_RSS_FEEDS: readonly FeedDefinition[] = [
  // Báo chí Chính thống Việt Nam (VnExpress, Tuổi Trẻ, Thanh Niên, Dân Trí)
  { name: 'VnExpress Tin mới', category: 'vietnam', url: 'https://vnexpress.net/rss/tin-moi-nhat.rss' },
  { name: 'VnExpress Thời sự', category: 'vietnam', url: 'https://vnexpress.net/rss/thoi-su.rss' },
  { name: 'Tuổi Trẻ Thời sự', category: 'vietnam', url: 'https://tuoitre.vn/rss/thoi-su.rss' },
  { name: 'Thanh Niên Thời sự', category: 'vietnam', url: 'https://thanhnien.vn/rss/thoi-su.rss' },
  { name: 'Dân Trí Thời sự', category: 'vietnam', url: 'https://dantri.com.vn/rss/thoi-su.rss' },
  { name: 'VnExpress Thế giới', category: 'vietnam', url: 'https://vnexpress.net/rss/the-gioi.rss' },
  { name: 'VnExpress Kinh doanh', category: 'vietnam', url: 'https://vnexpress.net/rss/kinh-doanh.rss' },
  { name: 'Tuổi Trẻ Tin mới', category: 'vietnam', url: 'https://tuoitre.vn/rss/tin-moi-nhat.rss' },
  { name: 'Tuổi Trẻ Thế giới', category: 'vietnam', url: 'https://tuoitre.vn/rss/the-gioi.rss' },
  { name: 'Tuổi Trẻ Kinh doanh', category: 'vietnam', url: 'https://tuoitre.vn/rss/kinh-doanh.rss' },
  { name: 'Thanh Niên Thế giới', category: 'vietnam', url: 'https://thanhnien.vn/rss/the-gioi.rss' },
  { name: 'Thanh Niên Kinh tế', category: 'vietnam', url: 'https://thanhnien.vn/rss/kinh-te.rss' },
  { name: 'Dân Trí Thế giới', category: 'vietnam', url: 'https://dantri.com.vn/rss/the-gioi.rss' },
  { name: 'Dân Trí Kinh doanh', category: 'vietnam', url: 'https://dantri.com.vn/rss/kinh-doanh.rss' },
  { name: 'VietnamPlus Thế giới', category: 'vietnam', url: 'https://www.vietnamplus.vn/rss/thegioi-209.rss' },
  { name: 'VietnamPlus Tin mới', category: 'vietnam', url: 'https://vietnamplus.vn/rss/home.rss' },
  { name: 'Báo Chính phủ Tin mới', category: 'vietnam', url: 'https://baochinhphu.vn/rss/' },
  { name: 'VTV Thế giới', category: 'vietnam', url: 'https://vtv.vn/rss/the-gioi.rss' },
  { name: 'VTV Kinh tế', category: 'vietnam', url: 'https://vtv.vn/rss/kinh-te.rss' },
  { name: 'VTV Xã hội', category: 'vietnam', url: 'https://vtv.vn/rss/xa-hoi.rss' },
  { name: 'VietNamNet Thế giới', category: 'vietnam', url: 'https://vietnamnet.vn/rss/the-gioi.rss' },
  { name: 'VietNamNet Kinh doanh', category: 'vietnam', url: 'https://vietnamnet.vn/rss/kinh-doanh.rss' },
  { name: 'Người Lao Động Thời sự', category: 'vietnam', url: 'https://nld.com.vn/rss/thoi-su.rss' },

  // Báo chí Địa chính trị Quốc tế, BBC Global Desks & Châu Á - Thái Bình Dương (tham chiếu Koala73)
  { name: 'BBC World', category: 'world', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { name: 'BBC Asia', category: 'world', url: 'https://feeds.bbci.co.uk/news/world/asia/rss.xml' },
  { name: 'BBC Middle East', category: 'world', url: 'https://feeds.bbci.co.uk/news/world/middle_east/rss.xml' },
  { name: 'BBC Europe', category: 'world', url: 'https://feeds.bbci.co.uk/news/world/europe/rss.xml' },
  { name: 'BBC US & Canada', category: 'world', url: 'https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml' },
  { name: 'BBC Tin nổi bật', category: 'world', url: 'https://feeds.bbci.co.uk/news/rss.xml' },
  { name: 'BBC Business', category: 'finance', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
  { name: 'Al Jazeera', category: 'world', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
  { name: 'The Guardian World', category: 'world', url: 'https://www.theguardian.com/world/rss' },
  { name: 'NYT World', category: 'world', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml' },
  { name: 'DW World', category: 'world', url: 'https://rss.dw.com/xml/rss-en-world' },
  { name: 'The Diplomat Asia', category: 'world', url: 'https://thediplomat.com/feed/' },
  { name: 'South China Morning Post', category: 'world', url: 'https://www.scmp.com/rss/91/feed' },
  { name: 'Channel NewsAsia', category: 'world', url: 'https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml' },
  { name: 'The Straits Times Asia', category: 'world', url: 'https://www.straitstimes.com/news/asia/rss.xml' },
  { name: 'Taipei Times', category: 'world', url: 'https://www.taipeitimes.com/xml/index.rss' },
  { name: 'Yonhap News', category: 'world', url: 'https://en.yna.co.kr/RSS/news.xml' },
  { name: 'NHK World', category: 'world', url: 'https://www3.nhk.or.jp/rss/news/cat0.xml' },
  { name: 'Inquirer Philippines', category: 'world', url: 'https://www.inquirer.net/fullfeed' },
  { name: 'Bangkok Post', category: 'world', url: 'https://www.bangkokpost.com/rss/data/topstories.xml' },
  { name: 'Antara News Indonesia', category: 'world', url: 'https://en.antaranews.com/rss/news.xml' },
  { name: 'France 24 Châu Á', category: 'world', url: 'https://www.france24.com/en/asia-pacific/rss' },
  { name: 'Euronews', category: 'world', url: 'https://www.euronews.com/rss' },
  { name: 'Le Monde English', category: 'world', url: 'https://www.lemonde.fr/en/rss/une.xml' },
  { name: 'RTÉ News', category: 'world', url: 'https://www.rte.ie/feeds/rss/?index=/news/' },
  { name: 'UN News', category: 'world', url: 'https://news.un.org/feed/subscribe/en/news/all/rss.xml' },
  { name: 'IAEA · Năng lượng Nguyên tử', category: 'world', url: 'https://www.iaea.org/feeds/topnews' },
  { name: 'International Crisis Group', category: 'world', url: 'https://www.crisisgroup.org/rss.xml' },
  { name: 'ASEAN', category: 'world', url: 'https://asean.org/feed/' },
  { name: 'WHO', category: 'world', url: 'https://www.who.int/rss-feeds/news-english.xml' },
  { name: 'Foreign Policy', category: 'world', url: 'https://foreignpolicy.com/feed/' },

  // Tình báo Quốc phòng, Hàng hải Biển Đông & Điểm nóng Chiến lược
  { name: 'AMTI CSIS · Biển Đông', category: 'world', url: 'https://amti.csis.org/feed/' },
  { name: 'Naval News', category: 'world', url: 'https://www.navalnews.com/feed/' },
  { name: 'gCaptain Maritime', category: 'world', url: 'https://gcaptain.com/feed/' },
  { name: 'Splash247 Maritime', category: 'world', url: 'https://splash247.com/feed/' },
  { name: 'War on the Rocks', category: 'world', url: 'https://warontherocks.com/feed/' },
  { name: 'CSIS Analysis', category: 'world', url: 'https://www.csis.org/rss.xml' },
  { name: 'Defense One', category: 'world', url: 'https://www.defenseone.com/rss/all/' },
  { name: 'Breaking Defense', category: 'world', url: 'https://breakingdefense.com/feed/' },
  { name: 'The War Zone', category: 'world', url: 'https://www.twz.com/feed' },
  { name: 'Bellingcat OSINT', category: 'world', url: 'https://www.bellingcat.com/feed/' },
  {
    name: 'Google News · Biển Đông',
    category: 'vietnam',
    url: 'https://news.google.com/rss/search?q=%22Bi%E1%BB%83n+%C4%90%C3%B4ng%22+OR+%22Ho%C3%A0ng+Sa%22+OR+%22Tr%C6%B0%E1%BB%9Dng+Sa%22&hl=vi&gl=VN&ceid=VN:vi',
  },
  {
    name: 'Google News · Chokepoints OSINT',
    category: 'world',
    url: 'https://news.google.com/rss/search?q=%22South+China+Sea%22+OR+%22Strait+of+Hormuz%22+OR+%22Taiwan+Strait%22+when:1d&hl=en-US&gl=US&ceid=US:en',
  },

  // Kinh tế, Tài chính, Ngân hàng & Thương mại Việt Nam
  { name: 'CafeF Chứng khoán', category: 'finance', url: 'https://cafef.vn/thi-truong-chung-khoan.rss' },
  { name: 'CafeF Tài chính – NH', category: 'finance', url: 'https://cafef.vn/tai-chinh-ngan-hang.rss' },
  { name: 'CafeF Doanh nghiệp', category: 'finance', url: 'https://cafef.vn/doanh-nghiep.rss' },
  { name: 'CafeF Vĩ mô – Đầu tư', category: 'finance', url: 'https://cafef.vn/vi-mo-dau-tu.rss' },
  { name: 'Báo Công Thương', category: 'finance', url: 'https://congthuong.vn/rss/trang-chu.rss' },
  { name: 'Người Lao Động Kinh tế', category: 'finance', url: 'https://nld.com.vn/rss/kinh-te.rss' },
  { name: 'Tiền Phong Kinh tế', category: 'finance', url: 'https://tienphong.vn/rss/kinh-te-3.rss' },
  { name: 'SGGP Kinh tế', category: 'finance', url: 'https://www.sggp.org.vn/rss/kinhte-89.rss' },
  {
    name: 'Báo Đầu Tư',
    category: 'finance',
    url: 'https://news.google.com/rss/search?q=site:baodautu.vn+when:2d&hl=vi&gl=VN&ceid=VN:vi',
  },
  {
    name: 'Thời báo Ngân hàng',
    category: 'finance',
    url: 'https://news.google.com/rss/search?q=site:thoibaonganhang.vn+when:3d&hl=vi&gl=VN&ceid=VN:vi',
  },
  { name: 'VnEconomy Chứng khoán', category: 'finance', url: 'https://vneconomy.vn/chung-khoan.rss' },
  { name: 'VnEconomy Đầu tư', category: 'finance', url: 'https://vneconomy.vn/dau-tu.rss' },
  { name: 'Tia Sáng Khoa học', category: 'tech', url: 'https://tiasang.com.vn/rss/khoa-hoc-cong-nghe.rss' },
  { name: 'Tạp chí An ninh mạng', category: 'tech', url: 'https://tapchianninhmang.vn/rss.xml' },
  { name: 'Tia Sáng Diễn đàn', category: 'vietnam', url: 'https://tiasang.com.vn/rss/dien-dan.rss' },
  { name: 'VietnamBiz Chứng khoán', category: 'finance', url: 'https://vietnambiz.vn/chung-khoan.rss' },
  { name: 'VietnamBiz Tài chính', category: 'finance', url: 'https://vietnambiz.vn/tai-chinh.rss' },
  { name: 'Người Quan Sát Chứng khoán', category: 'finance', url: 'https://nguoiquansat.vn/rss/chung-khoan' },
  { name: 'Bnews Chứng khoán', category: 'finance', url: 'https://bnews.vn/rss/chung-khoan-33.rss' },
  { name: 'Vietstock Cổ phiếu', category: 'finance', url: 'https://vietstock.vn/830/chung-khoan/co-phieu.rss' },
  { name: 'Vietstock Doanh nghiệp', category: 'finance', url: 'https://vietstock.vn/737/doanh-nghiep/hoat-dong-kinh-doanh.rss' },
  { name: 'Vietstock Tài chính', category: 'finance', url: 'https://vietstock.vn/734/tai-chinh.rss' },

  // Tài chính, Ngân hàng Trung ương (Fed, BIS), Phố Wall, Châu Á & Năng lượng Quốc tế
  { name: 'Federal Reserve (Fed)', category: 'finance', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
  { name: 'BIS · Thanh toán Quốc tế', category: 'finance', url: 'https://www.bis.org/doclist/all_pressrels.rss' },
  { name: 'Nikkei Asia', category: 'finance', url: 'https://asia.nikkei.com/rss/feed/nar' },
  { name: 'CNBC Finance', category: 'finance', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664' },
  { name: 'CNBC Economy', category: 'finance', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258' },
  { name: 'CNBC Markets', category: 'finance', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114' },
  {
    name: 'Yahoo Finance',
    category: 'finance',
    url: 'https://news.google.com/rss/search?q=site:finance.yahoo.com+when:1d&hl=en-US&gl=US&ceid=US:en',
  },
  { name: 'MarketWatch', category: 'finance', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
  { name: 'MarketWatch Realtime', category: 'finance', url: 'https://feeds.content.dowjones.io/public/rss/mw_realtimeheadlines' },
  { name: 'OilPrice Energy', category: 'finance', url: 'https://oilprice.com/rss/main' },
];
