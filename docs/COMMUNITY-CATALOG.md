# Community Catalog And Book Linking

**Status:** The catalog-first interaction below is agreed. Matching, storage, and contribution contracts are proposed implementation details. This document does not mean the feature is implemented or live.

## Library Score

Keep the five scoring fields: **Title, Author(s), Valid ISBN, Genre / Categories, and Format**. Reading Status remains optional and does not affect that score. Completeness scoring and evidence used to identify a book are separate decisions.

## Agreed Add-Book Flow

1. When a user enters or scans an ISBN, validate it and normalize equivalent ISBN-10 and ISBN-13 values.
2. **First check the app's shared catalog** for that exact edition identifier.
3. If a suitable candidate exists, show its title, author, available cover, and useful edition details under **Is This Your Book?**
4. Present **Yes** in green and **No** in red. Preserve the app's muted treatment for disabled controls.
5. **Yes:** use the accepted book details, then run online enrichment for missing bibliographic information.
6. **No:** continue the existing normal online lookup for the entered ISBN. Do not repeatedly present the rejected shared-catalog candidate during the same add session.
7. **No Catalog Match:** continue normal online lookup without a confirmation interruption.
8. **Catalog Error Or Timeout:** fall back to normal online lookup without losing the ISBN or other entered information. If offline, preserve the existing offline/manual-entry path.

This is sequential: shared-catalog resolution comes before the online lookup. Rejecting a catalog suggestion does not delete it globally or prevent a normal online result from describing the same ISBN.

## Safe Enrichment

- Fill only empty bibliographic fields. Preserve values supplied by the user or accepted from the shared-catalog candidate.
- If online information contradicts populated identifying fields, retain the current values and offer the discrepancy for review; do not silently replace them.
- Record the add-session identifier and normalized ISBN when starting work. Discard late results after the ISBN changes, the editor closes, or another book/session is selected.
- Recheck each destination field when applying a response. A field that was empty at request time may have been filled by the user while the request was running.
- Keep asynchronous enrichment from resaving a book, changing a personal rating, or carrying data into the next scan.
- Preserve the existing Save, Save & Scan Next, and Save & Finish behavior. A failed optional enrichment must not prevent manual entry or saving.

## Matching Evidence

Use explainable results such as **Matched Edition**, **Possible Match**, and **Conflicting Information**. Do not display invented certainty percentages or merge books by counting arbitrary matching fields.

| Evidence | Proposed Treatment |
| --- | --- |
| Matching valid ISBN, title, and author | Strong edition evidence, provided no significant identity conflict exists. |
| ISBN-only entry | Retrieve a known edition and ask the user to recognize it; users need not type title and author first. |
| Title and author agree, ISBN differs | Candidate for the same underlying book; require a confirmed edition-to-book relationship before combining ratings. |
| Publisher, language, edition, and series volume | Additional checks for the intended edition or content. |
| Page count and publication date | Supporting evidence, interpreted with edition and date precision. |
| Genre and format | Supporting metadata; neither independently establishes book identity. |
| Missing information | Neither a match nor a conflict. |
| Reading status, ownership, ratings, or personal notes | Never identity evidence. |

Normalize capitalization, spacing, typographic punctuation, and ISBN formatting conservatively. Preserve meaningful subtitles, numbers, volume identifiers, and edition distinctions. Author aliases or fuzzy text similarities may suggest candidates; they must not silently establish equivalence.

Matching ISBNs with conflicting title or author information require review. Numerous weak agreements must not outweigh that conflict. ISBN checksum validity detects malformed identifiers; it does not prove an entered ISBN belongs to the physical book the user intended.

Page counts and dates can legitimately differ across formats and editions. Distinguish an original work's publication date from an edition's publication date, and retain whether a date specifies only a year, a month, or a full day. Do not treat a year-only value as an independently verified full date.

## Copies, Editions, And Books

- **Private Copy:** the user's library record, including personal information and editable book details.
- **Catalog Edition:** bibliographic information for a particular edition, with normalized ISBN identifiers and provenance.
- **Catalog Book:** an application-owned stable identity for the underlying work.

Multiple verified editions may link to one catalog book. Keep boxed sets, omnibuses, individual volumes, adaptations, abridgments, and unresolved language/content differences separate until an appropriate relationship is established.

The server owns confirmed edition/book links. A client-editable `workId`, `verified` flag, or title/author hash is not authority to merge records or publish ratings. User confirmation accepts details for that user's copy; it does not authorize a global catalog merge.

Re-evaluate links when identifying information changes. Personal progress changes do not change book identity. Do not merge or remove private copy records as part of catalog linking.

## Shared Bibliographic Data

Use a separate shared catalog, not cross-user reads of private libraries. Contribution must be optional and distinct from participation in Community Ratings. Do not automatically migrate or publish existing private book records.

The proposed field allowlist is:

- Title and structured author names.
- Valid ISBNs and verified edition identifiers.
- Publisher, publication date with precision, page count, language, format, and edition statement.
- Bibliographic series/volume and genre/categories.
- Public catalog cover references when available and suitable for reuse.

Do not copy ownership, reading status, personal ratings, notes, shelves, custom collection names, purchase details, valuations, receipts, signatures, uploaded personal photos, or contributor identity into catalog responses. Do not reintroduce the removed Description field in the book editor/details interface.

Validate and project contributions on the server with the allowlist. Do not spread arbitrary properties from a private book document into a shared record. Suggestions from one user must not immediately overwrite established catalog information or other readers' private entries.

## Provenance And Independent Evidence

Retain source, retrieval/revision information, and source lineage for each proposed value. Preserve alternatives when sources disagree.

Title and author filled from one ISBN result are details from that same source, not three independent confirmations. Likewise, fifty readers who accepted one shared-catalog record are not fifty independent confirmations of its accuracy.

Keep copied values associated with their originating catalog revision. Separate independent corrections and externally corroborated evidence from adoption counts. Public responses may identify a public catalog source or say **Community Catalog**, but must not reveal which reader owns or contributed a book.

## Community Ratings

Ratings attach to a confirmed catalog-book identity, allowing appropriately linked editions to share an aggregate.

- Participation is optional; a book match does not publish an existing private rating.
- Count one contribution per authenticated reader and catalog book, regardless of how many copies or formats the reader has.
- A changed contribution replaces that reader's previous contribution; withdrawing it updates the aggregate.
- Resolve conflicting ratings across one reader's copies instead of counting or silently averaging them all.
- Show the average to two decimal places and the reader count only after **five unique readers** have contributed.
- Keep the five-reader minimum fixed, with no user or Admin Panel setting.
- Expose aggregate results only; keep individual contributions, identities, and private library contents protected.

The five-reader display minimum is separate from both the five Library Score fields and book-matching evidence.

## Current Application Gaps

- `app.js` already has ISBN validation/canonicalization and Google Books/Open Library adapters. The add flow does not currently query a server-backed shared bibliographic catalog.
- `googleBook()` retains a Google volume identifier; it is not an application-owned work identity.
- `verifiedEdition()` retains an edition key but does not retain a canonical work mapping.
- The search form of `openLibraryBook()` can place `first_publish_year` into `published`; date provenance must be clarified before using it as edition-matching evidence.
- Community Rating currently displays availability text; secure contribution consent, canonical work resolution, and live aggregation remain pending.
- Confirmed catalog links, contribution validation, field provenance, and dedicated access controls still need implementation. Existing private-book fields must not be trusted as server verification.

## Implementation Order

1. Define and verify comparison outcomes, provenance, and edition/book contracts with representative fixtures.
2. Implement catalog-first reads and the **Is This Your Book?** confirmation/fallback flow.
3. Add safe missing-field enrichment, optional allowlisted contributions, and conflict review.
4. Add confirmed work links and optional Community Rating contributions, then validate privacy and aggregate behavior before distribution.

Owner decision: retire Facebook login permanently after checking that existing accounts retain another usable method. Replacement-price lookup remains a priority before public launch, but must remain disabled until the provider setup and delivered-price verification succeed. This design concerns bibliographic identification and enrichment; it does not activate shared catalog reads or rating contributions.
