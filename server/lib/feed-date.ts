// Tuổi Trẻ and the government portals publish "11/27/2026 12:28:00 AM": Vietnam time with no zone.
const ZONELESS_VN_DATE = /^\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d{2}:\d{2} [AP]M$/i;

// LuatVietnam and several .vn portals emit Vietnamese RFC-like dates: "Sáu, 04 Thg12 2026 10:23:41GMT"
const VN_MONTH_TO_EN: Record<string, string> = {
  '1': 'Jan',
  '01': 'Jan',
  '2': 'Feb',
  '02': 'Feb',
  '3': 'Mar',
  '03': 'Mar',
  '4': 'Apr',
  '04': 'Apr',
  '5': 'May',
  '05': 'May',
  '6': 'Jun',
  '06': 'Jun',
  '7': 'Jul',
  '07': 'Jul',
  '8': 'Aug',
  '08': 'Aug',
  '9': 'Sep',
  '09': 'Sep',
  '10': 'Oct',
  '11': 'Nov',
  '12': 'Dec',
};

const VN_RFC_DATE_RE =
  /^(?:[^,]{1,20},\s*)?(\d{1,2})\s+(?:Thg|Tháng)\s*(\d{1,2})\s+(\d{4})\s+(\d{1,2}:\d{2}:\d{2})\s*(GMT|[+-]\d{4}|Z)?$/iu;

export function parseFeedDate(raw: string): number {
  const text = raw.normalize('NFC').trim();
  if (!text) return Number.NaN;
  if (ZONELESS_VN_DATE.test(text)) {
    return Date.parse(`${text} +0700`);
  }
  const vnMatch = VN_RFC_DATE_RE.exec(text);
  if (vnMatch) {
    const monthEn = VN_MONTH_TO_EN[vnMatch[2]];
    if (monthEn) {
      // LuatVietnam stamps Vietnam local time as "GMT" (new items would otherwise sit 7h in the future).
      const tz = !vnMatch[5] || vnMatch[5].toUpperCase() === 'GMT' ? '+0700' : vnMatch[5];
      return Date.parse(`${vnMatch[1]} ${monthEn} ${vnMatch[3]} ${vnMatch[4]} ${tz}`);
    }
  }
  return Date.parse(text);
}
