import { useContext, useRef, useState } from 'react';
import { ImageResourceLoadingContext } from '../components/ImageResourceLoadingContext';
import { useIsomorphicLayoutEffect } from '../utility/react';

/** Track the current request through the scene commit so an export cannot finish early. */
export function useImageResource<T>(
  request: ((signal: AbortSignal) => Promise<T>) | undefined,
  onError?: (error: Error) => void
) {
  const loading = useContext(ImageResourceLoadingContext);
  const [result, setResult] = useState<{ request: typeof request; value: T; complete: () => void }>();
  const errorCallback = useRef(onError);
  errorCallback.current = onError;
  useIsomorphicLayoutEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const load = loading?.beginLoad();
    request(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setResult({ request, value, complete: () => load?.complete() });
      },
      (reason) => {
        if (controller.signal.aborted) return;
        const error = reason instanceof Error ? reason : new Error(String(reason));
        load?.complete(error);
        errorCallback.current?.(error);
      }
    );
    return () => {
      controller.abort();
      load?.dispose();
    };
  }, [request, loading]);
  useIsomorphicLayoutEffect(() => result?.complete(), [result]);
  return result && result.request === request ? result.value : undefined;
}
