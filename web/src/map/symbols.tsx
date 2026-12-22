import type { Kind } from '../data/types';

/**
 * Signs for the map, after the symbols on weather charts: lightning for what goes off, fog for smoke, a front for a
 * wall, showers for what falls on you, an eye for what sees you.
 */
export function Sign({ kind, size = 18 }: { kind: Kind | 'operator' | 'odin' | 'people'; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {SIGNS[kind]}
    </svg>
  );
}

const SIGNS = {
  trap: <path d="M14 3 7 13h5l-2 8 8-11h-5z" fill="currentColor" strokeWidth="1.4" />,
  eye: (
    <>
      <path d="M2.5 12C5 7.5 8.3 5.5 12 5.5S19 7.5 21.5 12C19 16.5 15.7 18.5 12 18.5S5 16.5 2.5 12Z" />
      <circle cx="12" cy="12" r="2.9" fill="currentColor" stroke="none" />
    </>
  ),
  stall: <path d="M7 4 5 9M13 4l-2 5M19 4l-2 5M7 13l-2 5M13 13l-2 5M19 13l-2 5" />,
  flash: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />,
  smoke: <path d="M3.5 7.5h17M6.5 12h14M3.5 16.5h12" />,
  wall: <path d="M3 17.5h18M5 17.5a3.2 3.2 0 0 1 6.4 0M12.6 17.5a3.2 3.2 0 0 1 6.4 0M12 4v6" />,
  recon: <path d="M12 20V9M12 9a3 3 0 1 0 0-.1M6.6 13.6a7.6 7.6 0 0 1 0-9.4M17.4 4.2a7.6 7.6 0 0 1 0 9.4" />,
  strike: <path d="M4 18 9.5 8l4 6.5L20 5M20 5h-5M20 5v5" />,
  move: <path d="M4 12a8 8 0 0 1 13.7-5.6M20 12a8 8 0 0 1-13.7 5.6M18.5 2.8v4h-4M5.5 21.2v-4h4" />,
  ult: <path d="M12 3.2 14.6 9l6.2.6-4.7 4.1 1.4 6.1L12 16.6l-5.5 3.2 1.4-6.1-4.7-4.1L9.4 9z" />,
  other: <path d="M12 5v14M5 12h14" />,
  people: (
    <path d="M9 11a3.4 3.4 0 1 0 0-6.8A3.4 3.4 0 0 0 9 11ZM2.8 20c.4-3.6 2.8-5.6 6.2-5.6s5.8 2 6.2 5.6M16 4.6a3.2 3.2 0 0 1 0 6M18.2 14.8c1.8.8 2.8 2.6 3 5.2" />
  ),
  odin: <path d="M3 10h13l5-2v4h-5l-1 3H8l-2 4H3zM10 15v3" />,
  operator: (
    <>
      <circle cx="12" cy="12" r="6" />
      <path d="M12 2.5V9M12 15v6.5M2.5 12H9M15 12h6.5" />
    </>
  ),
};

/** The mark of the app: a wind barb, the sign weather charts use for wind. Two and a half feathers are 25 knots. */
export function Barb({ size = 30 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8.5 24.5 27 6M27 6l-9.5-2.5M22.5 10.5 13 8M18 15l-5-1.3" />
      <circle cx="6.6" cy="26.4" r="2.7" />
    </svg>
  );
}
