import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Drop,
  Sun,
} from '@phosphor-icons/react';

export function MicrosoftLogoIcon({ size = 12, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 21 21"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      <rect x="1" y="1" width="9" height="9" rx="1.2" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" rx="1.2" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" rx="1.2" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" rx="1.2" fill="#FFB900" />
    </svg>
  );
}

export function VietnamFlagIcon({ size = 14, className = '' }: { size?: number; className?: string }) {
  const height = Math.round((size * 10) / 14);
  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 28 20"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 rounded-[2px] ring-1 ring-slate-500/25 ${className}`.trim()}
    >
      <rect width="28" height="20" rx="2" fill="#DA251D" />
      <path
        d="M14 4.2L15.65 9.15H20.85L16.65 12.2L18.25 17.15L14 14.1L9.75 17.15L11.35 12.2L7.15 9.15H12.35L14 4.2Z"
        fill="#FFFF00"
      />
    </svg>
  );
}

export function UsFlagIcon({ size = 14, className = '' }: { size?: number; className?: string }) {
  const height = Math.round((size * 10) / 14);
  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 28 20"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 rounded-[2px] ring-1 ring-slate-500/25 ${className}`.trim()}
    >
      <rect width="28" height="20" rx="2" fill="#FFFFFF" />
      <rect y="0" width="28" height="2.86" fill="#B22234" />
      <rect y="5.71" width="28" height="2.86" fill="#B22234" />
      <rect y="11.43" width="28" height="2.86" fill="#B22234" />
      <rect y="17.14" width="28" height="2.86" fill="#B22234" />
      <rect width="12.5" height="11.43" fill="#3C3B6E" />
      <circle cx="3.2" cy="3" r="0.9" fill="#FFFFFF" />
      <circle cx="6.25" cy="3" r="0.9" fill="#FFFFFF" />
      <circle cx="9.3" cy="3" r="0.9" fill="#FFFFFF" />
      <circle cx="4.7" cy="5.7" r="0.9" fill="#FFFFFF" />
      <circle cx="7.8" cy="5.7" r="0.9" fill="#FFFFFF" />
      <circle cx="3.2" cy="8.4" r="0.9" fill="#FFFFFF" />
      <circle cx="6.25" cy="8.4" r="0.9" fill="#FFFFFF" />
      <circle cx="9.3" cy="8.4" r="0.9" fill="#FFFFFF" />
    </svg>
  );
}

export function WeatherConditionIcon({
  code,
  stormWarning = false,
  size = 16,
  className = '',
}: {
  code: number;
  stormWarning?: boolean;
  size?: number;
  className?: string;
}) {
  if (stormWarning || code >= 95) {
    return (
      <CloudLightning
        size={size}
        weight="duotone"
        aria-hidden="true"
        className={`shrink-0 text-amber-300 ${className}`.trim()}
      />
    );
  }
  if (code >= 61) {
    return (
      <CloudRain
        size={size}
        weight="duotone"
        aria-hidden="true"
        className={`shrink-0 text-sky-300 ${className}`.trim()}
      />
    );
  }
  if (code >= 51) {
    return (
      <Drop
        size={size}
        weight="duotone"
        aria-hidden="true"
        className={`shrink-0 text-sky-300 ${className}`.trim()}
      />
    );
  }
  if (code >= 45) {
    return (
      <CloudFog
        size={size}
        weight="duotone"
        aria-hidden="true"
        className={`shrink-0 text-slate-300 ${className}`.trim()}
      />
    );
  }
  if (code === 3) {
    return (
      <Cloud
        size={size}
        weight="duotone"
        aria-hidden="true"
        className={`shrink-0 text-slate-300 ${className}`.trim()}
      />
    );
  }
  if (code >= 1) {
    return (
      <CloudSun
        size={size}
        weight="duotone"
        aria-hidden="true"
        className={`shrink-0 text-amber-200 ${className}`.trim()}
      />
    );
  }
  return (
    <Sun
      size={size}
      weight="duotone"
      aria-hidden="true"
      className={`shrink-0 text-amber-300 ${className}`.trim()}
    />
  );
}
