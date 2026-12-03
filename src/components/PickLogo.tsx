import { useId } from 'react';

interface PickLogoProps {
  size?: number;
  className?: string;
}

// The Pick mark: a white shopping bag on a teal tile (the owner's logo,
// 2026-12-02; the same drawing as the site icon in app/icon.tsx). One
// component everywhere, so the header, the Quick Pick example and the
// loader can never drift apart again.
export function PickLogo({ size = 24, className = '' }: PickLogoProps) {
  const id = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={id} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(12 9) scale(52)">
          <stop offset="0" stopColor="#3BB5A5" />
          <stop offset="1" stopColor="#1F7A6F" />
        </radialGradient>
      </defs>
      <rect width="48" height="48" rx="11" fill={`url(#${id})`} />
      <g transform="translate(12 12)" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
        <line x1="3" y1="6" x2="21" y2="6" />
        <path d="M16 10a4 4 0 0 1-8 0" />
      </g>
    </svg>
  );
}
