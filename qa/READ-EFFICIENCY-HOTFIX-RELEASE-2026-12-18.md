# TTC read-efficiency hotfix — December 18, 2026

At 4:00 PM Central the exact milestone module was deployed to all four affected live notification/goal functions and verified ACTIVE with unchanged configuration and every other source file intact.

- Verified deployment: https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50396907025
- Candidate source: 2385de76b54210574099f7b234ff17c0af591674
- Tested 40 additions against an 800-book fixture: projected book reads fell from 32,820 to 1,641; actual savings depend on live usage.
- No Firestore rule changes, user-book migration, maintenance, provider enforcement, or web/native release in this operation.
- Monitor aggregate actual read counts under comparable normal use before claiming a production reduction. Wishlist guest-list scans, notification fanout and shared synchronization remain performance follow-ups. Canonical backend source now records the verified deployed code so future deployments retain it.

The recommended internal beta read target is below 20,000 reads/day; treat 35,000+ as urgent and measure background usage separately. No enforcement limit or billing change is enabled.
