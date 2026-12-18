# Book-event read fanout follow-up — December 18, 2026

Beta performance requirement: fewer than 20 active users should stay well below 10,000 document reads/day; 2,000–4,999 acceptable, 5,000–9,999 requires further optimization. No automatic account lockout or billing change.

- Consolidate the independently requested owner connection lists into one lazy promise per saved book, with original per-handler limits and live authorization checks retained. No cross-event permissions cache.
- Skip notification digest reads unless the recipient explicitly uses an enabled email digest, and remove a duplicate guest approval lookup while retaining the authoritative transaction check. Replay receipts are unchanged.
- Synthetic 45 additions against one shared connection with book-added and wishlist alerts disabled: baseline 720 reads in the three affected handlers, candidate 495 (225 fewer, 31.25%). Connection-list queries 135 to 45; digest document lookups 90 to zero. Other per-save work, billed usage, and query index entries are not included.
- Existing immediate wishlist notifications, digest opt-in, replay protection and shared change markers covered by regressions. No timer-dependent batching: observed timer runs are substantially later than nominal ten-minute cadence.
- Larger wishlist scans and client-side sync still need further investigation. Do not claim the beta cost target is met until measured live.
- Isolated live deployment only to notifySharedBookPush, gated on exact source archive baseline, tested candidate, and unchanged configuration. Build 104 independent native release; no binary, rules or migration changes.
