// The bee and the word "treatbee".
export default function Logo() {
  return (
    <span className="inline-flex items-center gap-2 font-display text-[1.625rem] leading-none font-extrabold">
      <Bee className="h-8 w-10" />
      treatbee
    </span>
  );
}

// Only the bee. Its size comes from `className`.
export function Bee({ className }) {
  return (
    <svg
      viewBox="0 0 64 52"
      className={className}
      fill="none"
      stroke="#11130F"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* wings */}
      <ellipse cx="25" cy="12.5" rx="7" ry="10.5" transform="rotate(-22 25 12.5)" fill="#FFFFFF" />
      <ellipse cx="36" cy="11.5" rx="7" ry="10" transform="rotate(16 36 11.5)" fill="#FFFFFF" />
      {/* sting, body and stripes */}
      <path d="M8 32H3" />
      <ellipse cx="30" cy="32" rx="22" ry="15.5" fill="#FFC629" />
      <path
        d="M21 19.5Q17.5 32 21 44.5M33 18.5Q29.5 32 33 45.5"
        strokeWidth="6"
        strokeLinecap="butt"
      />
      {/* antennas, eye and smile */}
      <path d="M45 19.5q1-7 7-9M48.5 23q4-5 9.5-4.5" strokeWidth="2.6" />
      <circle cx="44" cy="29.5" r="2.2" fill="#11130F" stroke="none" />
      <path d="M41.5 36q3 2.6 6 .4" strokeWidth="2.4" />
    </svg>
  );
}
