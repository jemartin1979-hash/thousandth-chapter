import { readingDue } from "../port/core";
import { today } from "./model";

// Use local wall time so the next boundary follows daylight saving changes.
export function watchReadingPrompt({
  state,
  days,
  answers,
  seen,
  blocked,
  show,
  now = () => new Date(),
  schedule = setTimeout,
  cancel = clearTimeout,
}) {
  let timer,
    closed = false;
  function check(status) {
    cancel(timer);
    if (closed || status !== "active") return;
    const date = now(),
      day = today(date),
      hour = date.getHours();
    const boundary = new Date(date);
    boundary.setHours(hour < 20 ? 20 : 24, 0, 0, 0);
    timer = schedule(
      () => check(state.currentState),
      Math.max(1, boundary - date),
    );
    if (blocked() || seen.current === day) return;
    const due = readingDue(day, hour, days, answers);
    if (!due || due === seen.current) return;
    seen.current = due;
    show(due);
  }
  const sub = state.addEventListener("change", check);
  check(state.currentState);
  return () => {
    closed = true;
    cancel(timer);
    sub.remove();
  };
}
