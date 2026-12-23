import { useEffect, useState, useMemo } from 'react';
import type { AllmapsInput, AllmapsOptions, LoadedAllmaps } from '../../../allmaps';

export type AllmapsState = { data?: LoadedAllmaps; loading: boolean; error?: Error };

/** Load on demand and discard results when the source changes. */
export function useAllmaps(input?: AllmapsInput | null, { services, signal }: AllmapsOptions = {}): AllmapsState {
  // Inline JSON and service arrays are often re-created on each React render.
  const key = useMemo(() => input && JSON.stringify({ input, services }), [input, services]);
  const [state, setState] = useState<AllmapsState>({ loading: !!input });
  useEffect(() => {
    if (!key) {
      setState({ loading: false });
      return;
    }
    const { input, services } = JSON.parse(key) as { input: AllmapsInput; services?: readonly object[] };
    const controller = new AbortController();
    const combined = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
    setState({ loading: true });
    import('../../../allmaps')
      .then(({ loadAllmaps }) => loadAllmaps(input, { services, signal: combined }))
      .then(
        (data) => {
          if (!controller.signal.aborted) setState({ loading: false, data });
        },
        (reason) => {
          if (!controller.signal.aborted)
            setState({ loading: false, error: reason instanceof Error ? reason : new Error(String(reason)) });
        }
      );
    return () => controller.abort();
  }, [key, signal]);
  return state;
}
