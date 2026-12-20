import { useCallback, useEffect, useState } from 'react';

interface Loaded<T> {
  /** never pair a new team name with the previous team’s rounds */
  value: T | null;
  /** true when `value` belongs to the current key */
  fresh: boolean;
  error: Error | null;
  retry: () => void;
}

/** Follow a promise made from a key. Pass null to load nothing. */
export function useLoaded<T>(key: string | null, load: (key: string) => Promise<T>): Loaded<T> {
  const [state, setState] = useState<{ key: string; value: T } | null>(null);
  const [failure, setFailure] = useState<{ key: string; error: Error } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (key === null) return;
    let current = true;
    load(key).then(
      (value) => {
        if (!current) return;
        setState({ key, value });
        setFailure(null);
      },
      (error: unknown) => current && setFailure({ key, error: error instanceof Error ? error : new Error(String(error)) }),
    );
    return () => {
      current = false;
    };
  }, [key, load, attempt]);

  const retry = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);
  return {
    value: state?.key === key ? state.value : null,
    fresh: key !== null && state?.key === key,
    error: failure?.key === key ? failure.error : null,
    retry,
  };
}
