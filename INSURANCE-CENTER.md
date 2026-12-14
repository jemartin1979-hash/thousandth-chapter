# Insurance Center

Version 1.21.0 adds a dedicated **Manage > Insurance Center** for owned physical
copies. Borrowed records, digital books, series containers and sample records do
not contribute to an insurance inventory. Existing purchase prices remain
separate from market values and replacement estimates.

## Inventory And Valuation History

The center shows the estimated replacement total and the number of missing
estimates. Search by title, author or ISBN and filter missing estimates, all
physical copies, signed/collectible copies, or copies with supporting records.
Lists show 25 books per page. Selecting a book opens its editor at valuation.

Saving a changed purchase/retail/market/replacement value or valuation evidence
adds a dated snapshot to the private book record. An existing value is retained
as an undated baseline rather than inventing its save date. Clearing a value is
recorded too. Saving an unchanged valuation does not create another history
entry. No prior history is automatically deleted.

**Get Estimated Replacement Value** checks both new and used offers for the
exact ISBN and includes shipping. The seller’s grade stays with the quote.
TTC no longer asks readers to grade a copy. Stale responses are discarded
and collectible copies still require a separate estimate. A live result
requires the deployed pricing callable and provider configuration described in
[Pricing Setup](PRICING-FUNCTION.md). The interface never substitutes a missing
quote with a fabricated value or ordinary-copy price for a collectible.

## Private Supporting Records

The book editor supports purchase receipts, professional appraisals,
signed/collectible-edition evidence and other supporting records. Each can hold
a title, seller/appraiser, date, USD amount, notes, HTTPS document link and a
photo or small PDF. These fields remain in the owner's existing private book
document and backup; they are absent from connected-library projections.

Photos are resized on-device. PDFs may be up to 160 KB. A book can hold up to 30
records and approximately 337 KB of attachment bytes. The entire book retains
the existing 900,000-byte safety budget, including covers, signatures and
history. Oversized edits fail before replacing the book; larger original
documents can be referenced by a private HTTPS link. Existing records and
photos are preserved. **Apply Supporting Records** stages changes in the book
editor; **Save** commits them through the existing transaction and conflict
checks. Canceling either editor discards its uncommitted changes.

## Reports

- **Printable PDF** produces a paginated inventory plus private source,
  document-metadata and valuation-history appendix. Generation runs locally,
  using a bundled font; no library data is sent to a report service.
- **Spreadsheet (CSV)** exports current values, dated quote evidence, history,
  document metadata and attachment names. Formula-like cell prefixes are
  escaped. Attachment bytes are kept out of spreadsheet cells.
- Original attached files can be saved individually from Book Details.
- On iOS and Android, exports use the native Save/Share sheet and app cache,
  without requesting shared-storage permission. The temporary file is removed
  after the share activity completes or fails. On web, the browser downloads
  the file. A share-sheet cancellation does not change any book data.

The PDF is an inventory of owner-entered information, not a certified appraisal.
Some characters outside the bundled font's coverage are marked in the PDF;
CSV preserves the original Unicode text. All private notes and supporting
metadata in an exported report are intentionally selected through its export
action. Connected readers cannot generate another owner's private report.

## Verification

- `node scripts/test-insurance-center.cjs`: history, private document limits,
  URL and CSV safety, pagination, direct editing and shared projection exclusion.
- `node scripts/test-insurance-export.mjs`: actual multi-page PDF generation,
  Unicode font embedding, native export bytes, account switching, cleanup and
  cancellation.
- `node scripts/test-insurance-browser.cjs`: Chromium and WebKit document drafts,
  save/apply validation, cancellation and account-change protection.
- Existing insurance CSV and replacement-value tests remain unchanged.

Build with `scripts/build-insurance-client.mjs` from the main build script. Cache
`insurance-client.js` and `insurance-sans.ttf` in the service worker. Capacitor
Filesystem requires the iOS privacy-manifest FileTimestamp reason `C617.1`.
