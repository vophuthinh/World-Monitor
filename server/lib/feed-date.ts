// Vietnamese portals publish slash dates in DD/MM/YYYY (e.g. "25/12/2026", "05/12/2026 09:00:00"),
// while international/US feeds emit MM/DD/YYYY (e.g. "05/12/2026" = May 12) and ASP.NET US-locale
// feeds like Tuổi Trẻ emit "11/27/2026 12:28:00 AM" (Vietnam time, UTC+7).
const SLASH_DATE_RE =
  /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?(?:\s*(GMT|UTC|Z|[+-]\d{2}(?::?\d{2})?))?$/i;

export interface ParseFeedDateOptions {
  preferDayFirst?: boolean;
}

function parseSlashDate(text: string, preferDayFirst: boolean): number | undefined {
  const m = SLASH_DATE_RE.exec(text);
  if (!m) return undefined;

  const first = Number(m[1]);
  const second = Number(m[2]);
  const year = Number(m[3]);
  const ampm = m[7]?.toUpperCase();
  const isAmbiguous = first <= 12 && second <= 12;

  let day: number;
  let month: number;
  if (first > 12 && second <= 12) {
    day = first;
    month = second;
  } else if (second > 12 && first <= 12) {
    month = first;
    day = second;
  } else if (isAmbiguous) {
    if (preferDayFirst) {
      // Explicit Vietnamese portal hint: DD/MM/YYYY even when AM/PM is present
      day = first;
      month = second;
    } else {
      // International / US convention: MM/DD/YYYY
      month = first;
      day = second;
    }
  } else {
    return Number.NaN;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return Number.NaN;
  const calCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calCheck.getUTCFullYear() !== year ||
    calCheck.getUTCMonth() !== month - 1 ||
    calCheck.getUTCDate() !== day
  ) {
    return Number.NaN;
  }

  let hour = m[4] !== undefined ? Number(m[4]) : 0;
  const minute = m[5] !== undefined ? Number(m[5]) : 0;
  const secondVal = m[6] !== undefined ? Number(m[6]) : 0;

  if (ampm) {
    if (hour < 1 || hour > 12) return Number.NaN;
    hour = (hour % 12) + (ampm === 'PM' ? 12 : 0);
  } else if (hour < 0 || hour > 23) {
    return Number.NaN;
  }
  if (minute < 0 || minute > 59 || secondVal < 0 || secondVal > 59) return Number.NaN;

  const rawTz = m[8]?.toUpperCase();
  let isoTz: string;
  if (rawTz === 'Z' || rawTz === 'GMT' || rawTz === 'UTC') {
    isoTz = 'Z';
  } else if (rawTz) {
    isoTz =
      rawTz.length === 3
        ? `${rawTz}:00`
        : rawTz.includes(':')
          ? rawTz
          : `${rawTz.slice(0, 3)}:${rawTz.slice(3)}`;
  } else if (isAmbiguous && !preferDayFirst) {
    isoTz = 'Z';
  } else {
    isoTz = '+07:00';
  }

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const mi = String(minute).padStart(2, '0');
  const ss = String(secondVal).padStart(2, '0');
  return Date.parse(`${year}-${mm}-${dd}T${hh}:${mi}:${ss}${isoTz}`);
}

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

export function parseFeedDate(
  raw: string,
  nowOrOpts?: number | boolean | ParseFeedDateOptions,
  maybeOpts?: boolean | ParseFeedDateOptions,
): number {
  const text = raw.normalize('NFC').trim();
  if (!text) return Number.NaN;

  const preferDayFirst =
    typeof nowOrOpts === 'boolean'
      ? nowOrOpts
      : typeof nowOrOpts === 'object' && nowOrOpts !== null
        ? Boolean(nowOrOpts.preferDayFirst)
        : typeof maybeOpts === 'boolean'
          ? maybeOpts
          : typeof maybeOpts === 'object' && maybeOpts !== null
            ? Boolean(maybeOpts.preferDayFirst)
            : false;

  const slashParsed = parseSlashDate(text, preferDayFirst);
  if (slashParsed !== undefined) {
    return slashParsed;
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
