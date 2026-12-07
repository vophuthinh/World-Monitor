/**
 * Threat Actor & Ransomware Attribution Profiles adapted from MISP Galaxy
 * (`MISP/misp-galaxy`, CC0-1.0 Public Domain), curated for APAC, Biển Đông, ASEAN & Critical Infrastructure.
 */

export interface ThreatActorProfile {
  id: string;
  primaryName: string;
  kind: 'apt' | 'ransomware';
  originCountry: string;
  originLabelVi: string;
  aliases: readonly string[];
  targetSectorsVi: readonly string[];
  summaryVi: string;
  signatureMitreTtps: ReadonlyArray<{ id: string; name: string }>;
}

export const MISP_GALAXY_PROFILES: readonly ThreatActorProfile[] = [
  {
    id: 'apt32-oceanlotus',
    primaryName: 'APT32 (OceanLotus)',
    kind: 'apt',
    originCountry: 'APAC',
    originLabelVi: 'Đông Nam Á / APAC',
    aliases: ['OceanLotus', 'APT32', 'SeaLotus', 'Cobalt Kitty', 'Canvas Cyclone', 'BISMUTH'],
    targetSectorsVi: ['Chính phủ ASEAN', 'Hàng hải & Năng lượng', 'Sản xuất Ô tô', 'Truyền thông'],
    summaryVi:
      'Nhóm chiến dịch gián điệp mạng trình độ cao tại Đông Nam Á, nổi tiếng với kỹ thuật living-off-the-land, macro độc hại, Cobalt Strike tùy biến và watering-hole.',
    signatureMitreTtps: [
      { id: 'T1566.001', name: 'Spearphishing Attachment' },
      { id: 'T1059.001', name: 'PowerShell' },
      { id: 'T1071.001', name: 'Web Protocols C2' },
    ],
  },
  {
    id: 'mustang-panda',
    primaryName: 'Mustang Panda (Earth Preta)',
    kind: 'apt',
    originCountry: 'CN',
    originLabelVi: 'Trung Quốc (APT gián điệp khu vực)',
    aliases: ['Mustang Panda', 'Earth Preta', 'Bronze President', 'Stately Taurus', 'RedDelta', 'TA416', 'HoneyMyte'],
    targetSectorsVi: ['Ngoại giao ASEAN', 'Cơ quan Hàng hải Biển Đông', 'Viễn thông', 'Viện Nghiên cứu'],
    summaryVi:
      'Nhóm APT hoạt động dày đặc nhất nhắm vào các quốc gia ven Biển Đông và ASEAN bằng DLL side-loading, backdoor PlugX/Korplug, TONESHELL và mồi nhử văn bản ngoại giao.',
    signatureMitreTtps: [
      { id: 'T1574.002', name: 'DLL Side-Loading' },
      { id: 'T1566', name: 'Phishing Lures' },
      { id: 'T1091', name: 'Removable Media / USB' },
    ],
  },
  {
    id: 'volt-typhoon',
    primaryName: 'Volt Typhoon ( Vanguard Panda )',
    kind: 'apt',
    originCountry: 'CN',
    originLabelVi: 'Trung Quốc (Hạ tầng trọng yếu)',
    aliases: ['Volt Typhoon', 'Vanguard Panda', 'BRONZE SILHOUETTE', 'Insidious Taurus', 'DEV-0391'],
    targetSectorsVi: ['Viễn thông', 'Cảng biển & Logistics', 'Lưới điện & Nước', 'Quốc phòng'],
    summaryVi:
      'Tập trung xâm nhập âm thầm dài hạn vào hạ tầng trọng yếu qua thiết bị biên SOHO/Fortinet/Ivanti (botnet KV) và chỉ sử dụng lệnh quản trị hợp lệ (LOTL) để né EDR.',
    signatureMitreTtps: [
      { id: 'T1190', name: 'Exploit Public-Facing App' },
      { id: 'T1090.003', name: 'Multi-hop Proxy (SOHO)' },
      { id: 'T1003.003', name: 'NTDS Credential Dump' },
    ],
  },
  {
    id: 'salt-typhoon',
    primaryName: 'Salt Typhoon (GhostEmperor)',
    kind: 'apt',
    originCountry: 'CN',
    originLabelVi: 'Trung Quốc (Lõi Viễn thông ISP)',
    aliases: ['Salt Typhoon', 'GhostEmperor', 'FamousSparrow', 'Earth Estries'],
    targetSectorsVi: ['Nhà mạng Viễn thông Tier-1', 'Định tuyến BGP/Core Router', 'Chính phủ Đông Nam Á'],
    summaryVi:
      'Chuyên tấn công sâu vào hạ tầng nhà mạng viễn thông, thiết bị định tuyến lõi và triển khai rootkit kernel Demodex tại Đông Nam Á và Bắc Mỹ.',
    signatureMitreTtps: [
      { id: 'T1014', name: 'Kernel Rootkit' },
      { id: 'T1190', name: 'Edge Router Exploit' },
      { id: 'T1040', name: 'Network Sniffing' },
    ],
  },
  {
    id: 'apt41-wicked-panda',
    primaryName: 'APT41 (Double Dragon)',
    kind: 'apt',
    originCountry: 'CN',
    originLabelVi: 'Trung Quốc (Gián điệp & Chuỗi cung ứng)',
    aliases: ['APT41', 'Wicked Panda', 'Brass Typhoon', 'BARIUM', 'Winnti', 'Earth Baku'],
    targetSectorsVi: ['Bán dẫn & Công nghệ cao', 'Phần mềm / Game', 'Tài chính', 'Y tế'],
    summaryVi:
      'Kết hợp gián điệp công nghệ cao với tấn công chuỗi cung ứng phần mềm (ShadowPad, Cobalt Strike, nhúng mã độc vào bộ cài được ký số hợp lệ).',
    signatureMitreTtps: [
      { id: 'T1195.002', name: 'Supply Chain Compromise' },
      { id: 'T1553.002', name: 'Code Signing Abuse' },
      { id: 'T1055', name: 'Process Injection' },
    ],
  },
  {
    id: 'lazarus-group',
    primaryName: 'Lazarus Group (HIDDEN COBRA)',
    kind: 'apt',
    originCountry: 'KP',
    originLabelVi: 'Triều Tiên (Tài chính & Bán dẫn)',
    aliases: ['Lazarus Group', 'Lazarus', 'HIDDEN COBRA', 'Diamond Sleet', 'Jade Sleet', 'BlueNoroff', 'Andariel'],
    targetSectorsVi: ['Ngân hàng & SWIFT', 'Sàn Crypto / DeFi', 'Nhà phát triển npm/PyPI', 'Quốc phòng'],
    summaryVi:
      'Thực hiện cả gián điệp công nghiệp lẫn đánh cắp tài sản số/ngân hàng quy mô lớn thông qua gói mã nguồn mở độc hại trên npm/PyPI và tuyển dụng giả mạo.',
    signatureMitreTtps: [
      { id: 'T1195.001', name: 'Compromise Software Dependencies' },
      { id: 'T1204.002', name: 'Malicious File Execution' },
      { id: 'T1041', name: 'Exfiltration Over C2' },
    ],
  },
  {
    id: 'apt28-fancy-bear',
    primaryName: 'APT28 (Fancy Bear / Forest Blizzard)',
    kind: 'apt',
    originCountry: 'RU',
    originLabelVi: 'Nga (Tình báo Quân sự GRU)',
    aliases: ['APT28', 'Fancy Bear', 'Forest Blizzard', 'STRONTIUM', 'Sofacy', 'Pawn Storm'],
    targetSectorsVi: ['Quốc phòng & NATO', 'Năng lượng', 'Cơ quan Ngoại giao', 'Hàng không'],
    summaryVi:
      'Khai thác cực nhanh lỗ hổng zero-day trên Microsoft Outlook/Exchange, router biên và thu thập thông tin đăng nhập OAuth/Webmail.',
    signatureMitreTtps: [
      { id: 'T1210', name: 'Exploitation of Remote Services' },
      { id: 'T1528', name: 'Steal Application Access Token' },
      { id: 'T1566.002', name: 'Spearphishing Link' },
    ],
  },
  {
    id: 'sandworm-apt44',
    primaryName: 'Sandworm Team (APT44)',
    kind: 'apt',
    originCountry: 'RU',
    originLabelVi: 'Nga (Tác chiến Phá hoại OT/ICS)',
    aliases: ['Sandworm', 'APT44', 'Seashell Blizzard', 'IRIDIUM', 'Voodoo Bear'],
    targetSectorsVi: ['Lưới điện SCADA/ICS', 'Viễn thông', 'Cảng & Đường sắt', 'Chính phủ'],
    summaryVi:
      'Nhóm tác chiến mạng chuyên sử dụng wiper phá hủy dữ liệu và mã độc điều khiển công nghiệp (Industroyer, CaddyWiper) nhắm vào hệ thống điện và OT.',
    signatureMitreTtps: [
      { id: 'T1485', name: 'Data Destruction (Wiper)' },
      { id: 'T1133', name: 'External Remote Services' },
      { id: 'T1490', name: 'Inhibit System Recovery' },
    ],
  },
  {
    id: 'lockbit-ransomware',
    primaryName: 'LockBit Ransomware (RaaS)',
    kind: 'ransomware',
    originCountry: 'CYBERCRIME',
    originLabelVi: 'Tội phạm mạng RaaS đa quốc gia',
    aliases: ['LockBit', 'LockBit 3.0', 'LockBit Black', 'Bitwise Spider'],
    targetSectorsVi: ['Tài chính & Chứng khoán', 'Sản xuất Công nghiệp', 'Bệnh viện', 'Logistics'],
    summaryVi:
      'Hệ sinh thái Ransomware-as-a-Service tống tiền kép, thường xâm nhập qua lỗ hổng VPN/Citrix/Fortinet chưa vá và vô hiệu hóa Volume Shadow Copy.',
    signatureMitreTtps: [
      { id: 'T1486', name: 'Data Encrypted for Impact' },
      { id: 'T1490', name: 'Inhibit System Recovery' },
      { id: 'T1567', name: 'Exfiltration to Cloud Storage' },
    ],
  },
  {
    id: 'qilin-ransomware',
    primaryName: 'Qilin (Agenda) Ransomware',
    kind: 'ransomware',
    originCountry: 'CYBERCRIME',
    originLabelVi: 'Tội phạm mạng RaaS (Rust/Go)',
    aliases: ['Qilin', 'Agenda Ransomware', 'Gold Feather'],
    targetSectorsVi: ['Chuỗi cung ứng Y tế', 'Tài chính Châu Á', 'Sản xuất & Năng lượng'],
    summaryVi:
      'Ransomware viết bằng Rust/Golang nhắm mạnh vào máy chủ VMware ESXi, đánh cắp thông tin lưu trong Chrome/Edge trước khi mã hóa toàn mạng.',
    signatureMitreTtps: [
      { id: 'T1486', name: 'ESXi & Windows Encryption' },
      { id: 'T1555.003', name: 'Credentials from Web Browsers' },
      { id: 'T1078', name: 'Valid Accounts' },
    ],
  },
  {
    id: 'ransomhub',
    primaryName: 'RansomHub (RaaS)',
    kind: 'ransomware',
    originCountry: 'CYBERCRIME',
    originLabelVi: 'Tội phạm mạng RaaS',
    aliases: ['RansomHub', 'Cyclops', 'Knight'],
    targetSectorsVi: ['Viễn thông', 'Năng lượng & Dầu khí', 'Dịch vụ Tài chính', 'Chính quyền địa phương'],
    summaryVi:
      'Nhóm RaaS tốc độ lây lan ngang rất nhanh, lạm dụng công cụ điều khiển từ xa (AnyDesk/Atera), EDR killer (BYOVD) và Zerologon/Active Directory.',
    signatureMitreTtps: [
      { id: 'T1562.001', name: 'Disable or Modify Tools (BYOVD)' },
      { id: 'T1219', name: 'Remote Access Software' },
      { id: 'T1486', name: 'Data Encrypted for Impact' },
    ],
  },
];

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COMPILED_ACTOR_RULES: ReadonlyArray<{
  profile: ThreatActorProfile;
  regex: RegExp;
}> = MISP_GALAXY_PROFILES.map((profile) => {
  const patterns = [...profile.aliases]
    .toSorted((a, b) => b.length - a.length)
    .map((alias) => escapeRegex(alias).replace(/\s+/g, '\\s+'));
  return {
    profile,
    regex: new RegExp(`(?<![\\p{L}\\p{N}])(?:${patterns.join('|')})(?![\\p{L}\\p{N}])`, 'iu'),
  };
});

/**
 * Matches free-form threat titles, IOC descriptions, or map feature metadata
 * against the curated MISP Galaxy threat actor & ransomware profile knowledge base.
 */
export function matchThreatActorProfile(text: string): ThreatActorProfile | null {
  if (!text) return null;
  const normalized = text.normalize('NFC');
  for (const rule of COMPILED_ACTOR_RULES) {
    if (rule.regex.test(normalized)) {
      return rule.profile;
    }
  }
  return null;
}
