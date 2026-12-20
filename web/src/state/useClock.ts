import { useCallback, useEffect, useRef, useState } from 'react';

export const ROUND = 99;

export interface Clock {
  /** seconds since the barrier dropped */
  second: number;
  playing: boolean;
  seek: (second: number) => void;
  toggle: () => void;
  /** run from here to there and stop */
  run: (from: number, to: number, speed?: number, requested?: boolean) => void;
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The round clock. Plays a round in about twenty seconds. */
export function useClock(start: number): Clock {
  const [second, setSecond] = useState(start);
  const [playing, setPlaying] = useState(false);
  const trip = useRef({ at: start, to: ROUND, speed: 5 });

  useEffect(() => {
    if (!playing) return;
    let before = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = trip.current;
      // a background tab wakes up with a huge gap; do not jump through half the round
      t.at = Math.min(t.to, t.at + (Math.min(now - before, 100) / 1000) * t.speed);
      before = now;
      setSecond(t.at);
      if (t.at >= t.to) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const seek = useCallback((s: number) => {
    trip.current.at = Math.min(ROUND, Math.max(0, s));
    setPlaying(false);
    setSecond(trip.current.at);
  }, []);
  const toggle = useCallback(() => {
    const t = trip.current;
    Object.assign(t, { to: ROUND, speed: 5 });
    if (t.at >= ROUND) t.at = 0;
    setPlaying((p) => !p);
  }, []);
  const run = useCallback((from: number, to: number, speed = 5, requested = false) => {
    Object.assign(trip.current, { at: !requested && calm() ? to : from, to, speed });
    setSecond(trip.current.at);
    setPlaying(requested || !calm());
  }, []);
  return { second, playing, seek, toggle, run };
}
