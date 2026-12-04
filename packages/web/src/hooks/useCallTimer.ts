import { useCallback, useEffect, useRef, useState } from "react";

/** Counts whole seconds from `start()`. `start` is idempotent; `stop` returns the final value. */
export function useCallTimer() {
  const startedAt = useRef<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      if (startedAt.current !== null) {
        setSeconds(Math.floor((Date.now() - startedAt.current) / 1000));
      }
    };
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [running]);

  const start = useCallback(() => {
    if (startedAt.current !== null) return;
    startedAt.current = Date.now();
    setSeconds(0);
    setRunning(true);
  }, []);

  const stop = useCallback((): number => {
    const final =
      startedAt.current === null ? 0 : Math.floor((Date.now() - startedAt.current) / 1000);
    setRunning(false);
    setSeconds(final);
    return final;
  }, []);

  const reset = useCallback(() => {
    startedAt.current = null;
    setRunning(false);
    setSeconds(0);
  }, []);

  return { seconds, running, start, stop, reset };
}
