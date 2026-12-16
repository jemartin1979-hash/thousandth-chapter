import {useEffect,useRef,useState} from "react";

// Remount the preview once. Never repeat a shutter press or a barcode lookup.
export function useRecovery(active) {
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState("live");
  const tried = useRef(false);
  const healthy = useRef(null);
  useEffect(() => {
    if (!active || phase !== "waiting") return;
    const id = setTimeout(() => {
      setAttempt(n => n + 1);
      setPhase("live");
    }, 650);
    return () => clearTimeout(id);
  }, [phase,active]);
  useEffect(() => () => clearTimeout(healthy.current), [active,attempt,phase]);
  return {
    attempt,phase,
    started() {
      clearTimeout(healthy.current);
      healthy.current = setTimeout(() => { tried.current = false; }, 10000);
    },
    fail() {
      if (!active || phase !== "live") return;
      clearTimeout(healthy.current);
      setPhase(tried.current ? "failed" : "waiting");
      tried.current = true;
    },
    retry() {
      tried.current = false;
      setAttempt(n => n + 1);
      setPhase("live");
    }
  };
}
