import { useLayoutEffect, useRef } from "react";

/**
 * A ref that always holds the latest `value`, for reading inside event
 * handlers, timers and listeners without re-subscribing them.
 * Updated after render (never during it), as React requires.
 */
export function useLatestRef<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
