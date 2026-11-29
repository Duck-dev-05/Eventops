/** EventOps spotlight and GO mark, matching the native application icon. */
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="eo-icon-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#18243B" />
          <stop offset="1" stopColor="#0B1220" />
        </linearGradient>
        <linearGradient id="eo-icon-beam" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#35E0E8" stopOpacity=".58" />
          <stop offset="1" stopColor="#35E0E8" stopOpacity=".04" />
        </linearGradient>
      </defs>
      <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#eo-icon-bg)" />
      <path d="M165 154 419 221 367 378 145 213Z" fill="url(#eo-icon-beam)" />
      <path d="m115 76 91 52-55 96-91-52z" fill="#35D5E2" />
      <path d="m147 199 37 21-13 23-38-22z" fill="#A7F7F4" />
      <circle cx="303" cy="294" r="103" fill="#FFB938" />
      <path d="M281 240v108l86-54z" fill="#172238" />
      <path d="M113 350c23 52 67 92 121 112" fill="none" stroke="#35D5E2" strokeWidth="18" strokeLinecap="round" opacity=".9" />
    </svg>
  );
}
