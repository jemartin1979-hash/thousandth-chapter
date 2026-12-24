// One clock per mounted Home screen. Every scrolling shelf uses the same 98 dp
// slot pitch; its own wrap length can be different without changing its phase.
export const SHELF_PITCH = 98;
export const SHELF_SPEED = 0.025; // dp/ms
export const SHELF_RESUME_MS = 3500;
// At wraparound, only the screen-width prefix must be repeated. Do not
// mount another complete shelf of images for the same books.
export function shelfWrapCount(count,viewport) {
  return Number.isFinite(viewport)&&viewport>0&&count*SHELF_PITCH>viewport
    ? Math.min(count,Math.ceil(viewport/SHELF_PITCH)) : 0;
}
export const mod = (n, size) => ((n % size) + size) % size;

// A stopped shelf only rejoins when the common phase passes its current offset.
// Advance by the fraction of this frame after the crossing, never by a whole slot.
export function rejoinStep(offset, previous, distance, pitch = SHELF_PITCH) {
  const until = mod(offset - previous, pitch);
  return until <= distance ? distance - until : null;
}

export function createShelfClock(raf = fn => requestAnimationFrame(fn), caf = id => cancelAnimationFrame(id)) {
  let phase = 0, last = null, frame = null;
  const entries = new Set();
  const tick = (time) => {
    frame = null;
    const distance = last == null ? 0 : Math.max(0, Math.min(time - last, 80)) * SHELF_SPEED;
    const previous = phase;
    phase = mod(phase + distance, SHELF_PITCH);
    last = time;
    for (const entry of entries) entry.tick(previous, phase, distance);
    if (entries.size && frame == null) frame = raf(tick);
  };
  return {
    phase: () => phase,
    add(entry) {
      entries.add(entry);
      if (frame == null) frame = raf(tick);
      return () => {
        entries.delete(entry);
        if (!entries.size) {
          if (frame != null) caf(frame);
          frame = last = null;
        }
      };
    },
    // Capture a touch anywhere on Home; a shelf receiving the touch will
    // immediately pause itself again. Other shelves can rejoin on alignment.
    releaseAll() { for (const entry of entries) entry.release(); },
  };
}
