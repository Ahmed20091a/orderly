/** Orderly's own white hero robot: glossy screen face, headset, antenna, waving arm.
 *  Original artwork drawn as inline SVG (self-hosted, no external assets, CSP-safe).
 *  Motion reuses the .bot-* keyframes in globals.css and stops under prefers-reduced-motion. */
export function HeroRobot({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 250" aria-hidden="true" className={className} fill="none">
      <circle cx="110" cy="118" r="100" className="bot-halo" fill="#13bd85" opacity="0.08" />
      <g className="bot-dots">
        <circle cx="28" cy="70" r="3.5" fill="#5eead4" className="bot-twinkle" />
        <circle cx="192" cy="56" r="4" fill="#13bd85" className="bot-twinkle bot-d2" />
        <circle cx="184" cy="150" r="3" fill="#5eead4" className="bot-twinkle bot-d3" />
        <circle cx="36" cy="160" r="4" fill="#13bd85" className="bot-twinkle bot-d4" />
      </g>
      <ellipse cx="110" cy="238" rx="50" ry="7" fill="#0f1c24" className="bot-shadow" opacity="0.18" />
      <g className="bot-float">
        {/* antenna */}
        <line x1="110" y1="34" x2="110" y2="52" stroke="#8fa6b1" strokeWidth="5" strokeLinecap="round" />
        <circle cx="110" cy="26" r="9" className="bot-antenna" fill="#13bd85" />
        <circle cx="110" cy="26" r="16" className="bot-ring" stroke="#13bd85" strokeWidth="2" />
        <circle cx="110" cy="26" r="16" className="bot-ring bot-ring2" stroke="#13bd85" strokeWidth="2" />
        {/* headset band */}
        <path d="M58 84 C58 48 162 48 162 84" stroke="#7d93a0" strokeWidth="8" strokeLinecap="round" />
        {/* head: white, rounded */}
        <rect x="56" y="52" width="108" height="84" rx="28" fill="#ffffff" stroke="#dbe4ea" strokeWidth="3" />
        {/* glossy screen face */}
        <rect x="70" y="66" width="80" height="56" rx="18" fill="#0c1a1f" />
        <path d="M74 84 C74 70 86 68 98 68 C86 72 80 78 78 92 Z" fill="#ffffff" opacity="0.16" />
        <circle cx="142" cy="114" r="3" fill="#ffffff" opacity="0.12" />
        {/* eyes */}
        <g className="bot-eyes">
          <g className="bot-look">
            <ellipse cx="92" cy="92" rx="8" ry="10" fill="#13bd85" />
            <ellipse cx="128" cy="92" rx="8" ry="10" fill="#13bd85" />
            <circle cx="95" cy="88" r="2.5" fill="#d1fae5" />
            <circle cx="131" cy="88" r="2.5" fill="#d1fae5" />
          </g>
        </g>
        <path d="M100 108 q10 7 20 0" stroke="#13bd85" strokeWidth="3" strokeLinecap="round" className="bot-smile" />
        {/* headset ear pads + mic */}
        <rect x="46" y="80" width="14" height="30" rx="7" fill="#7d93a0" />
        <rect x="160" y="80" width="14" height="30" rx="7" fill="#7d93a0" />
        <path d="M167 110 C167 124 158 130 146 130" stroke="#7d93a0" strokeWidth="5" strokeLinecap="round" />
        <circle cx="144" cy="130" r="6" className="bot-antenna" fill="#13bd85" />
        {/* body: white torso with green core light */}
        <rect x="78" y="142" width="64" height="54" rx="18" fill="#ffffff" stroke="#dbe4ea" strokeWidth="3" />
        <circle cx="110" cy="168" r="9" className="bot-core" fill="#13bd85" />
        {/* left arm resting, right arm waving */}
        <rect x="56" y="148" width="18" height="13" rx="6.5" fill="#eef3f6" stroke="#dbe4ea" strokeWidth="2" className="bot-arm-left" />
        <g className="bot-wave">
          <rect x="138" y="106" width="17" height="46" rx="8.5" fill="#ffffff" stroke="#dbe4ea" strokeWidth="3" />
          <circle cx="146" cy="102" r="12" fill="#5eead4" stroke="#13bd85" strokeWidth="2" />
        </g>
        {/* feet */}
        <rect x="86" y="194" width="15" height="17" rx="6" fill="#eef3f6" stroke="#dbe4ea" strokeWidth="2" />
        <rect x="119" y="194" width="15" height="17" rx="6" fill="#eef3f6" stroke="#dbe4ea" strokeWidth="2" />
      </g>
    </svg>
  );
}
