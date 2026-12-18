import { useRuntime } from './use-runtime';
import { useEffect, useRef } from 'react';

/** Set continuous to false to observe frames without keeping a demand runtime awake. */
export const useFrame = (callback: (time: number) => void, deps: any[] = [], { continuous = true } = {}) => {
  const runtime = useRuntime();
  const current = useRef(callback);
  useEffect(() => {
    current.current = callback;
  }, [callback]);
  useEffect(() => {
    if (runtime) return runtime.registerHook('useFrame', (time: number) => current.current(time), { continuous });
  }, [runtime, continuous, ...deps]);
};
