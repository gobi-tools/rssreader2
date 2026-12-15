import { useEffect, useState } from "preact/hooks";

/**
 * Submit-button busy state that survives the back/forward cache. Pages
 * are frozen mid-submit while bfcache holds them, so coming back with
 * the back button would otherwise leave the button permanently disabled.
 * The pageshow event fires on that restore and clears the flag (the
 * trick the add-feed form already used — now every busy page gets it).
 */
export function useBusy(): [boolean, (value: boolean) => void] {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const reset = (e: PageTransitionEvent) => e.persisted && setBusy(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return [busy, setBusy];
}
