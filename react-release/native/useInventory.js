import { useEffect, useState } from "react";
import { AppState } from "react-native";
export function useInventory(session, data, enabled, cacheOnly = false) {
  const [state, set] = useState(null),
    [attempt, retry] = useState(0);
  const expire = () => {
    session?.clear();
    set({ error: "Refresh to confirm shared library access." });
  };
  useEffect(() => {
    set(null);
    if (!enabled || !session) return;
    const ctl = new AbortController();
    let timer;
    function stop() {
      clearTimeout(timer);
      ctl.abort();
    }
    function hide() {
      stop();
      expire();
    }
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") hide();
    });
    if (AppState.currentState === "active") {
      session
        .browse(data, ctl.signal, cacheOnly)
        .then((result) => {
          if (!result) return;
          if (ctl.signal.aborted) return;
          if (result.until <= Date.now()) return hide();
          set({ ...result, session });
          timer = setTimeout(hide, result.until - Date.now());
        })
        .catch(() => {
          if (!ctl.signal.aborted)
            set({ error: "Could not load shared libraries." });
        });
    } else hide();
    return () => {
      stop();
      sub.remove();
    };
  }, [session, enabled, attempt, cacheOnly]);
  const current = enabled && state?.session === session ? state : null;
  return {
    rows: current?.rows || EMPTY,
    sources: current?.sources || EMPTY,
    message: !enabled
      ? ""
      : state?.error ||
        (current
          ? current.incomplete
            ? "Some libraries could not be loaded."
            : !current.sources.length
              ? "No shared libraries available."
              : ""
          : "Loading shared libraries…"),
    refresh: () => {
      if(session?.invalidate)session.invalidate();else session?.clear();
      set(null);
      retry((x) => x + 1);
    },
    expire,
  };
}
const EMPTY = [];
