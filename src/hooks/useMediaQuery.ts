"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

export function useMediaQuery(query: string): boolean {
  const getMediaQueryList = useMemo(() => {
    let mediaQueryList: MediaQueryList | undefined;
    return () => (mediaQueryList ??= window.matchMedia(query));
  }, [query]);
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = getMediaQueryList();
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [getMediaQueryList],
  );
  const getSnapshot = useCallback(() => getMediaQueryList().matches, [getMediaQueryList]);
  const getServerSnapshot = useCallback(() => false, []);

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
