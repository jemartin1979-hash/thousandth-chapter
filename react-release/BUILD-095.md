# TTC Build 095 — beta candidate

Version 1.25.3; Android Play code 125013, iOS TestFlight build 95, web marker 095. Based on the verified Build 094 release and approved Build 095 source (76af3229ad3bdf409e3c504eb6f64ab4449c5776).

- Book Details: right-align genre values, including wrapped multi-genre values.
- ISBN edit/search controls: inline barcode scanner at the right edge, with ISBN-10/13 checksum feedback; title, author and incomplete queries are not falsely flagged.
- Series and boxed sets: scanned individual books check the personal library first, then TTC Catalog, then online providers if no catalog match exists. Link existing copies rather than duplicate; new matches open the full Book Editor with the set association preselected. Save & Add Next saves the book and set association together, continuing the scanner; Save & Finish returns to the set. Missing-title and wishlist flows remain available.
- Catalog availability: outer-box records may lack individual titles; scan individual books when needed. No new backend or database migration is included.

The regression-only workflow passed before version stamping; run fresh source tests, signed native builds, iOS startup and real browser sign-in/claim tests. Retain the existing owner-approved beta scope, verified backend and live unauthenticated denial. Full public-launch gates remain unverified; no maintenance or tester admission changes. Publish only to the existing Play internal track, TestFlight groups and beta Firebase Hosting. Verify actual availability and retain rollback information.
