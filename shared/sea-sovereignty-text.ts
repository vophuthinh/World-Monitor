/**
 * Normalizes foreign/contested sea & archipelago labels from external feeds so
 * "South China Sea" / "China Sea" / "南海" never appears in UI titles, subtitles, or metadata.
 */
export function sanitizeSeaSovereigntyText(raw: string): string {
  if (!raw) return raw;
  return raw
    .replace(/南海\s*Biển\s*Đông\s*\/?\s*South\s*China\s*Sea/gi, 'Biển Đông')
    .replace(/\bSouth\s+China\s+Sea\b/gi, 'Biển Đông')
    .replace(/\bEast\s+China\s+Sea\b/gi, 'Biển Hoa Đông')
    .replace(/\bChina\s+Sea\b/gi, 'Biển Đông')
    .replace(/南海/g, 'Biển Đông')
    .replace(/东海|東海/g, 'Biển Hoa Đông')
    .replace(/\bParacel\s+Islands?\b/gi, 'Quần đảo Hoàng Sa (Việt Nam)')
    .replace(/\bSpratly\s+Islands?\b/gi, 'Quần đảo Trường Sa (Việt Nam)')
    .replace(/\bSansha(\s+City)?\b|三沙市?/gi, 'Hoàng Sa – Trường Sa (Việt Nam)')
    .replace(/\bXisha(\s+Islands?)?\b|西沙群?[岛島]?/gi, 'Quần đảo Hoàng Sa (Việt Nam)')
    .replace(
      /\bNansha(?!\s+(?:Port|Terminal|District|Bridge|New\s+Area)\b)(\s+Islands?)?\b|南沙(?![港区區橋桥])(?:群?[岛島]?)/gi,
      'Quần đảo Trường Sa (Việt Nam)',
    );
}
