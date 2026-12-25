import { useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
const activeState=s=>s==="active"||(Platform.OS==="web"&&s!=="background"&&s!=="inactive");
export function useInventory(session, data, enabled, cacheOnly = false, source="") {
  const [state, set] = useState(null), [attempt, retry] = useState(0);
  const nextMore=useRef(false),nextRenew=useRef(false);
  const expire = () => {
    set({ error: "Refresh to confirm shared library access." });
  };
  useEffect(() => {
    const more=nextMore.current,renew=nextRenew.current;
    nextMore.current=false;nextRenew.current=false;
    set(old=>more&&old?.session===session&&old.until>Date.now()?{...old,loadingMore:true}:null);
    if (!enabled || !session) return;
    const ctl = new AbortController();
    let timer, foreground=activeState(AppState.currentState);
    function stop() {
      clearTimeout(timer);
      ctl.abort();
    }
    function hide(purge=false) {
      stop();
      if(purge)session.clear();
      expire();
    }
    const sub = AppState.addEventListener("change", (s) => {
      const active=activeState(s);
      if(!active&&foreground)hide(true);
      // A background transition invalidates protected in-memory content.
      // Renew once only on the foreground transition, never while idle.
      if(active&&!foreground){nextMore.current=false;nextRenew.current=true;retry(x=>x+1)}
      foreground=active;
    });
    if (foreground) {
      // Retain a previous result while loading more, but never past its
      // original authorization lease (including when the request stalls).
      if(more&&state?.session===session){
        timer=setTimeout(()=>hide(),Math.max(0,state.until-Date.now()));
      }
      session
        .browse(data, ctl.signal, cacheOnly, more, more?source:"",renew)
        .then((result) => {
          if (!result || ctl.signal.aborted) return;
          if (result.until <= Date.now()) return hide();
          clearTimeout(timer);
          set({ ...result, session });
          timer = setTimeout(()=>hide(), result.until - Date.now());
        })
        .catch(() => {
          if (!ctl.signal.aborted){
            clearTimeout(timer);
            // No prior authorized result can remain on a failed permission
            // check. The search session already keeps validated partial pages.
            session.clear();
            set({ error: "Could not load shared libraries. Tap Refresh to try again." });
          }
        });
    } else hide(true);
    return () => {
      stop();
      sub.remove();
    };
  }, [session, enabled, attempt, cacheOnly]);
  const current = enabled && state?.session === session && state.until>Date.now() ? state : null;
  const more=!!current?.pendingSources?.some(id=>!source||source==="all"||source==="shared"||source===id);
  return {
    rows: current?.rows || EMPTY,
    sources: current?.sources || EMPTY,
    hasMore:more,
    loadingMore:!!current?.loadingMore,
    message: !enabled
      ? ""
      : state?.error ||
        (current
          ? current.loadingMore
            ? "Loading more shared books…"
            : current.incomplete
              ? "Some shared books could not be loaded. Try Load More or Refresh."
              : !current.sources.length
                ? "No shared libraries available."
                : more?"More shared books are available.":""
          : "Loading shared libraries…"),
    refresh: () => {
      nextRenew.current=true;
      nextMore.current=false;
      set(null);
      retry((x) => x + 1);
    },
    loadMore:()=>{
      if(!more||current?.loadingMore||cacheOnly)return;
      nextMore.current=true;
      retry(x=>x+1);
    },
    expire,
  };
}
const EMPTY = [];
