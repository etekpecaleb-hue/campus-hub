import { useEffect, useRef, useState } from 'react';

type Loaded<T> = { key: string; round: number; data?: T; error?: unknown };

/**
 * Loads something from the server for a screen: `key` says what (a new key loads again), `reload()`
 * asks again. State is only ever set when an answer arrives, never during render or synchronously in
 * the effect, and an answer for an old key is dropped.
 */
export function useRemote<T>(key: string | null, load: () => Promise<T>) {
  const [round, setRound] = useState(0);
  const [state, setState] = useState<Loaded<T> | null>(null);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });

  useEffect(() => {
    if (key === null) return;
    let alive = true;
    latest
      .current()
      .then((data) => alive && setState({ key, round, data }))
      .catch((error: unknown) => alive && setState({ key, round, error }));
    return () => {
      alive = false;
    };
  }, [key, round]);

  const current = state && state.key === key ? state : null;
  return {
    data: current?.data,
    error: current?.error,
    /** True until the first answer for this key (a reload keeps showing the last answer). */
    loading: key !== null && !current,
    reloading: !!current && current.round !== round,
    reload: () => setRound((r) => r + 1),
  };
}
