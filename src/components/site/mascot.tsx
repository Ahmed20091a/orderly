/** Robot drawn in SVG. Motion comes from the .bot-* classes in globals.css and stops when reduced motion is requested. */
export function Mascot({ className }: { className?: string }) {
  return (
    <svg viewBox="0 -16 200 236" aria-hidden="true" className={className} fill="none">
      <circle cx="100" cy="100" r="92" className="bot-halo" fill="#13bd85" opacity="0.07" />
      <g className="bot-dots">
        <circle cx="26" cy="60" r="3.5" fill="#5eead4" className="bot-twinkle" />
        <circle cx="176" cy="48" r="4" fill="#13bd85" className="bot-twinkle bot-d2" />
        <circle cx="168" cy="132" r="3" fill="#5eead4" className="bot-twinkle bot-d3" />
        <circle cx="32" cy="140" r="4" fill="#13bd85" className="bot-twinkle bot-d4" />
        <rect x="150" y="84" width="7" height="7" rx="1.5" fill="#5eead4" className="bot-twinkle bot-d2" transform="rotate(20 153 87)" />
      </g>
      <ellipse cx="100" cy="206" rx="46" ry="6" fill="#000" className="bot-shadow" opacity="0.35" />
      <g className="bot-float">
        <circle cx="100" cy="22" r="22" className="bot-ring" stroke="#13bd85" strokeWidth="2" />
        <circle cx="100" cy="22" r="22" className="bot-ring bot-ring2" stroke="#13bd85" strokeWidth="2" />
        <line x1="100" y1="30" x2="100" y2="50" stroke="#5eead4" strokeWidth="4" strokeLinecap="round" />
        <circle cx="100" cy="24" r="8" className="bot-antenna" fill="#13bd85" />
        <rect x="48" y="50" width="104" height="80" rx="24" fill="#1b2a30" stroke="#2f4a52" strokeWidth="3" />
        <rect x="60" y="64" width="80" height="50" rx="16" fill="#0a1215" />
        <g className="bot-eyes">
          <g className="bot-look">
            <ellipse cx="80" cy="88" rx="8" ry="10" fill="#13bd85" />
            <ellipse cx="120" cy="88" rx="8" ry="10" fill="#13bd85" />
            <circle cx="83" cy="84" r="2.5" fill="#d1fae5" />
            <circle cx="123" cy="84" r="2.5" fill="#d1fae5" />
          </g>
        </g>
        <path d="M88 104 q12 8 24 0" stroke="#13bd85" strokeWidth="3" strokeLinecap="round" className="bot-smile" />
        <rect x="26" y="78" width="10" height="26" rx="5" fill="#2f4a52" />
        <rect x="164" y="78" width="10" height="26" rx="5" fill="#2f4a52" />
        <rect x="70" y="136" width="60" height="50" rx="16" fill="#1b2a30" stroke="#2f4a52" strokeWidth="3" />
        <circle cx="100" cy="161" r="9" className="bot-core" fill="#13bd85" />
        <rect x="78" y="184" width="14" height="16" rx="5" fill="#2f4a52" />
        <rect x="108" y="184" width="14" height="16" rx="5" fill="#2f4a52" />
        <rect x="46" y="142" width="16" height="12" rx="6" fill="#2f4a52" className="bot-arm-left" />
        <g className="bot-wave">
          <rect x="132" y="104" width="16" height="44" rx="8" fill="#2f4a52" />
          <circle cx="140" cy="102" r="12" fill="#5eead4" />
        </g>
      </g>
    </svg>
  );
}
