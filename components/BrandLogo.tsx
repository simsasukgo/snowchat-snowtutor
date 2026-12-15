// SNOWTUTOR 로고: 남색 계단 막대 + 눈송이 선 (배지 없음)
const ARMS = "M68 15 V35 M59.34 20 L76.66 30 M59.34 30 L76.66 20";
const FULL =
  ARMS +
  " M65.55 16.05 L68 18.5 L70.45 16.05 M65.55 33.95 L68 31.5 L70.45 33.95 M76.98 22.65 L73.63 21.75 L74.52 18.41 M59.03 27.36 L62.37 28.25 L61.48 31.6 M61.48 18.41 L62.37 21.75 L59.03 22.65 M74.52 31.6 L73.63 28.25 L76.98 27.36";

export function BrandMark({ size = 36, simple = false }: { size?: number; simple?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="12 8 72 72" aria-hidden="true" focusable="false">
      <rect x="20" y="62" width="16" height="14" rx="4" fill="#1B3B7A" />
      <rect x="40" y="52" width="16" height="24" rx="4" fill="#1B3B7A" />
      <rect x="60" y="42" width="16" height="34" rx="4" fill="#1B3B7A" />
      <path
        d={simple ? ARMS : FULL}
        fill="none"
        stroke="#F2AE00"
        strokeWidth={simple ? 4.2 : 3.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandWordmark({ size = 22 }: { size?: number }) {
  return (
    <span className="brand-wordmark" style={{ fontSize: size }}>
      <span className="brand-snow">SNOW</span>
      <span className="brand-tutor">TUTOR</span>
    </span>
  );
}
