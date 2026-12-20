import { useEffect, useState } from 'react';

const WIDE = '(min-width: 1080px)';

/** Is there room for the story beside the map? Same limit as in narrow.css. */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => {
    const query = matchMedia(WIDE);
    const follow = () => setWide(query.matches);
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, []);
  return wide;
}
