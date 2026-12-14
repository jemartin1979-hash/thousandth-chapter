# Community Catalog And Book Linking

This work pairs the app changes in `fix/isbn-cover-recovery` with the Firebase functions in `fix/catalog-isbn-sources`. It is a development candidate. Deploy and test the server functions before distributing the matching app build.

## Library Score

Collection Health scores **Title, Author(s), Format, Publication Date, Cover Photo** and **Valid ISBN** when applicable. Edition and Reading Status are outside the score.

- Format counts for every book. Readers can save a book before choosing a format. Until then, flag the missing format and defer checks for missing ISBN, edition and pages. Still validate any ISBN the reader entered.
- Skip blank ISBNs for audiobooks, Kindle and Amazon eBooks, and eBooks with a ten-character alphanumeric ASIN. Skip blank Edition in audiobook field review. Other eBooks and print books retain the manual ISBN exemption.
- Check a supplied ISBN even on a format that permits a blank one. An ASIN signals the platform and stays in its own field. Its shape alone cannot verify a title.
- Apply these rules when reviewing existing and new records. Keep the reader’s explicit “No ISBN Issued” setting independent. Never infer the absence of an ISBN from a publisher name or ISBN prefix. Catalog identification and linking continue to use the original metadata.

## Agreed Add-Book Flow

1. When a user enters or scans an ISBN, validate it and normalize equivalent ISBN-10 and ISBN-13 values.
2. Check authorized shared libraries and then TTC Catalog for that edition before querying external providers.
3. If a suitable candidate exists, show its title, author, available cover, and useful edition details under **Is This Your Book?**
4. Present **Yes** in green and **No** in red. Preserve the app's muted treatment for disabled controls.
5. **Yes** accepts the book details and links a confirmed TTC edition. Recover the cover in the background if needed.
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

Keep the confirmed edition link even if a reader customizes the title, author, page count, genre, ISBN or cover. Book Matching allows an explicit unlink or correction. An unlinked copy stays unlinked until the reader chooses another match. Never merge or remove private copies as part of catalog linking.

## Automatic contributions

All approved, verified accounts, including Free, contribute eligible editions when the updated app opens online, after imports and as books change. There is no contribution switch. The client processes its own library in the background in groups of up to 20. A valid ISBN, title and author are required. Demo copies and other people's connected copies are skipped. Free personal libraries remain on the device. New and existing readers see a catalog disclosure.

The app and the server both select only ISBN, title, author, genre, format, publisher, publication date, series, boxed set, volume, language, edition and page count. Audiobooks use narrator and duration in minutes in place of pages. Personal cover photos, ratings, account details, ownership, purchase data, reading history, notes and private copy IDs have no place in the shared record. Public provider cover references go through separate validation. Never place personal notes in a bibliographic field.

Matching uses normalized ISBN, title and author and checks for conflicting format, edition, language, volume, pages, narrator and duration. ISBN-10 and equivalent ISBN-13 count as one edition. A confirmed match links to the private copy. Personal edits leave both the public master and the link intact. Per-account device storage remembers pending submissions and links. Pending editions are rechecked in batches at the next indexing pass after 24 hours. This read-only check cannot add confirmations.

## Publication and review

- The owner manages Trusted Contributor access for a verified account under **Admin Panel → App Access → Catalog Access**. Trusted contributors can publish directly and review proposals in their own Account section. They cannot grant privileges. The owner also reviews under **Admin Panel → TTC Catalog**. Publication and review check the live role on the server.
- An ordinary submission with a format and positive page count or audio duration publishes automatically when five different approved accounts submit identical normalized bibliographic fields. This measures agreement across accounts. Copies, devices, sync retries and submission retries from one account count once.
- The private review queue stores a distinct one-way confirmation code for each account and proposal combination. It clears the codes on a decision. The server authenticates the account and keeps reviewer access separately. Neither reviewer responses nor published catalog records include the submitter's identity or codes.
- An owner or trusted reviewer can publish or reject a pending edition before five confirmations. Repeating a rejected submission cannot automatically publish it. A conflicting ISBN cannot replace an already published edition. Resolving conflicts against an existing master still requires separate reconciliation.

## Source and cover recovery

Check available external sources on a miss. A build without a Google Books API key uses the public Google Books feed, and a configured build backs off on quota errors. Open Library and Crossref can supply edition details. Crossref must identify a whole book and the exact ISBN. Cover recovery checks alternate images including Open Library and Penguin Random House. Reject tiny, unreadable and recognized placeholder images. A manual photo takes precedence. The first validated image can unblock saving while optional higher resolutions load. Saving is allowed after a four-second wait even if no image has been validated.

## Community Ratings

Ratings attach to a confirmed catalog-book identity, allowing appropriately linked editions to share an aggregate.

- Participation is optional; a book match does not publish an existing private rating.
- Count one contribution per authenticated reader and catalog book, regardless of how many copies or formats the reader has.
- A changed contribution replaces that reader's previous contribution; withdrawing it updates the aggregate.
- Resolve conflicting ratings across one reader's copies instead of counting or silently averaging them all.
- Show the average to two decimal places and the reader count only after **five unique readers** have contributed.
- Keep the five-reader minimum fixed, with no user or Admin Panel setting.
- Expose aggregate results only; keep individual contributions, identities, and private library contents protected.

The five-reader display minimum is separate from both the six possible Collection Health fields and book-matching evidence.

## Remaining work

Automatic links identify specific editions. Combining editions of one work, resolving ambiguous or ISBN-less copies, and enabling live Community Rating aggregation are separate work. Confirm the catalog deployment, trusted account selection and device tests before beta distribution.
