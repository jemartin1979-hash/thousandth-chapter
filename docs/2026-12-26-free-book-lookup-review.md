# TTC zero-fee book lookup review (2026-12-26)

## Baseline and evidence

Build 130 source already recognizes policy-controlled TTC catalog, Finna, DNB, Poland, Wikidata, Open Library, Google Books, Crossref, DataCite and ISBN.io routes. Policy flags may disable any of these; source support does not establish live availability. Do not duplicate routes or broaden permissions without verifying the actual server response.

Regression ISBN 9781250825001: A Steeping of Blood, Hafsah Faizal, Square Fish, paperback, 464 pages, 2026-09-22. Verified exact ISBN on the Macmillan official listing and Google Books website, but the Open Library work page lists other editions (not this exact one). A site listing is not proof the API returns it.
- https://us.macmillan.com/books/9781250825001/asteepingofblood/
- https://books.google.com/books?id=GJCaEQAAQBAJ
- https://openlibrary.org/works/OL42407031W/A_Steeping_of_Blood

## Candidates, in implementation priority

| Provider | Documented access | TTC decision |
|---|---|---|
| ISBNLab | Free 1,000 lookups/day, one request/sec, no card; commercial consumer app use permitted. ISBN lookup only on free plan. Cache 30 days, retain users' own book details while in their libraries. No permanent shared catalog copy without written agreement; no cover rights granted. | Trial exact ISBN coverage on a free key and obtain clarification on TTC lookup/catalog architecture. No automatic paid use. |
| Open Library bulk metadata | Free monthly editions/works/authors dumps; public-domain catalog metadata. Live API is intended for low-volume user discovery, not bulk or high-traffic commercial backend. Covers/descriptions are not blanket-cleared. | Consider processing licensed factual fields off-cloud into a compact ISBN/title index or incremental subsets. Do not write millions of Firestore docs or download bulk covers. |
| Penguin Random House | Public developer metadata API plus ONIX and image feed options. | Ask for commercial permission, free tier/caps, authorized cover display, caching and storage. |
| Simon & Schuster | Official ONIX feed request form explicitly asks for intended use, data elements, image access, and weekly/monthly deliveries. | Request a no-cost reading-app partnership; don't assume approval or pricing. |
| Hachette Book Group | Official ONIX contact hbg-onixsupport@hbgusa.com for booksellers. | Ask for eligibility as a reading app and free permission. |
| Macmillan | Exact test ISBN in its official catalog; official permission/contact channel. | Request authorized metadata and cover feed; strong case for current title gaps. |
| HarperCollins and other publishers | Potential ONIX or partner distribution; specific free terms not verified. | Ask for written no-fee authorization. |
| Barnes & Noble | Affiliate program; standard site terms prohibit automated extraction and commercial reuse without agreement. | Ask for product feed, permission and no fee; no scraping. |
| Google Books | Public API, but terms require written permission for paid application. | Seek no-fee agreement; leave disabled pending consent. |
| Library of Congress SRU / Linked Data | Catalog SRU and bibliographic metadata endpoints; historic open MARC dump. | Assess direct current exact ISBN coverage (ISBN.io may already expose LOC). Verify record-level rights and endpoint availability before enabling. |
| BookBrainz | Core data CC0, other data CC BY-SA. | Evaluate coverage; ingest only verified compatible fields, no cover assumption. |
| France BnF | Public SRU catalog API without authentication; monthly catalog updates. | Evaluate non-US editions and record-specific open data terms; lower priority for mainstream US releases. |
| Spain BNE | Free bibliographic downloads, RDF and SPARQL; dataset license varies. | Supplement Spanish editions if useful. |
| Sweden Libris | Linked data REST/update API. | Verify license and coverage before trial. |
| Hardcover | API has free personal-use limits and a commercial path. | Do not assume commercial catalog use is free; request written approval if desired. |
| Holnix | Advertises free publisher catalog access to bookstores. | Ask if a consumer library app qualifies, what geographic catalog and permissions apply. |
| WorldCat | Search API requires qualifying OCLC library subscriptions. | Skip unless a no-cost authorized arrangement is offered. |

Sources:
- https://www.isbnlab.com/pricing
- https://www.isbnlab.com/terms-of-use
- https://www.isbnlab.com/frequently-asked-questions
- https://openlibrary.org/developers/dumps
- https://openlibrary.org/developers/api
- https://openlibrary.org/help/faq/using
- https://developer.penguinrandomhouse.com/
- https://www.penguinrandomhouse.biz/vendors/rhi_datafeeds.html
- https://www.simonandschuster.biz/title_feed_request
- https://www.hachettebookgroup.com/landing-page/hbg-booksellers/
- https://us.macmillan.com/contact/
- https://www.barnesandnoble.com/terms/terms-of-use
- https://developers.google.com/books/terms
- https://www.loc.gov/apis/additional-apis/search-retrieval-via-url/
- https://www.loc.gov/apis/additional-apis/linked-data-service/
- https://bookbrainz.org/licensing
- https://api.bnf.fr/api-sru-catalogue-general
- https://bnelab.bne.es/en/data/
- https://metadatabyran.kb.se/
- https://api.hardcover.app/
- https://www.holnix.com/bookstores/
- https://www.oclc.org/developer/api/oclc-apis/worldcat-search-api.en.html

## Implementation rules

- No fee, paid plan, credit card, new cloud hosting service, scrape, or production provider enablement without explicit approval. Provider integrations are not yet activated.
- Benchmark a fixed representative set of real ISBNs including 9781250825001, 9780374393472, 2025/2026 print, editions, authors, and upcoming books. Record valid exact-edition hits, latency, timeouts, misses, cost, source terms, and marginal coverage beyond existing routes. Don't treat alternate editions as exact hits.
- Return TTC results immediately; authorized providers stream as responses arrive. Guard quotas globally server-side, dedupe requests, exact ISBN validation, cache according to source terms, distinguish empty valid response from provider failure, circuit-break on 429/403. Don't invoke providers on navigation.
- Preserve provenance and separate personal user-library records, permitted reusable factual metadata, and restricted temporary provider cache. No provider cover caching or shared catalog artwork without explicit permission.
- Avoid Firebase full scans; use a bounded compact index and on-demand exact lookup. Review storage and egress against existing budget before bulk ingestion. No assumptions that free data implies free delivery infrastructure.

## Follow-up: direct exact-ISBN coverage and screenshot QA

Both reported ISBNs are different editions of **A Steeping of Blood**, by Hafsah Faizal. The 2026 Square Fish 464-page paperback is 9781250825001; 9780374393472 is the 2025 Barnes & Noble exclusive hardcover, with different cover/design and publication date (https://www.tatteredcover.com/products/9780374393472). Do not copy a standard hardcover or paperback cover/page count automatically to the exclusive ISBN.

Single, low-volume exact lookups from the development environment (2026-12-26, no Firebase access):

| Source | 9781250825001 | 9780374393472 | Control 9780140328721 |
|---|---|---|---|
| Open Library Search API (`search.json?isbn=…`) | HTTP 200, zero | HTTP 200, zero | HTTP 200, one |
| Open Library Books API (`api/books`, both reported ISBNs in one call) | No mapping | No mapping | Not tested in this call |
| German National Library SRU (`isbn=…`) | HTTP 200, zero records | HTTP 200, zero records | HTTP 200, zero records |
| French BnF SRU (`bib.isbn all …`) | HTTP 200, zero records | HTTP 200, zero records | HTTP 200, zero records |
| Finna API (exact digit query, AllFields) | HTTP 403 | HTTP 403 | HTTP 403 |

The zero results are observations for these exact requests, not a guarantee about every catalog search variant. DNB/BnF did not return the positive control either; lower priority pending further coverage validation. Finna was inaccessible, not a confirmed absence. Open Library searches took about 3–5 seconds in this environment, so stream TTC and other permitted source hits rather than waiting for every route. The existing Open Library control was successful, so the two misses are not explained by a total API outage. A publisher/retailer permission and exact-ISBN feed is a higher priority than simply adding more international library databases. No production provider enablement or new paid subscription was performed.

Web OCR now uses a pinned Tesseract.js 7.0.0 engine and English language data, served by TTC itself, as a local browser fallback when browser-native text detection is absent or fails. Its approximately 6.8 MiB asset bundle is excluded from service-worker startup precaching and cached on first use. It creates no Firestore reads, API calls per image, or third-party screenshot transmission. Initial downloads still count toward existing hosting bandwidth; native on-device OCR remains preferred. The screen's personal metadata is not persisted until the user reviews and saves the book. The two submitted screenshots are not checked into source control.

Browser QA: loaded the user's selected product-details screenshot into a headless Chromium file picker, forced the normal fallback path, and checked all five expected facts (checksum-valid ISBN, publisher, date, series, page count). A fresh browser loaded only TTC-origin static OCR assets, with no external HTTP requests. The previous raw text test also caught retailer icon OCR noise, and the parser now retains an independent checksum-valid ISBN fragment if decorative text joins the same visual row. The stylized cover image still requires the personal cover crop and user confirmation; it must not be used to invent edition details. The native Android and iOS compiled paths still need physical-device release validation.

Additional one-time tests completed in this follow-up: HathiTrust Bibliographic API (`/api/volumes/brief/isbn/{isbn}.json`) and Sweden's Libris Xsearch (`query=isbn:{isbn}&format=json`) both returned HTTP 200 with zero records for the same two regression ISBNs and the older control. Treat as supplemental future coverage, not a useful fix for these examples. HathiTrust is documented for individual identifier lookups, not blanket full-catalog harvesting (https://www.hathitrust.org/bib_api); Libris provides Linked Data export/update pathways (https://metadatabyran.kb.se/). Australia's Trove documented API is another potential partner source; confirm current access/key, commercial usage and retention permissions before attempting integration (https://trove.nla.gov.au/). The Library of Congress formally documents SRU access at an HTTP port-210 endpoint; a secure compatible direct route is not yet established. Avoid adding more slow/untested sources just to enlarge the list.

## Pagination consistency and performance

The existing Library numbered pager is now the shared component for Library, Add results, Missing & Found Covers, other Collection Health review lists, and Insurance. Known pages are centered with the same numbered controls, current-page indicator and range text; remote/incremental results say Loaded rather than inventing a total. Add results stay above the scroll view; Missing & Found Covers and insurance retain a fixed footer; the health popup pager remains above scrolling content. Navigation within already loaded pages uses existing local state. The private legacy admin and presently disabled catalog-submission cursor queues are not enabled or reworked by this change. Existing 20-book cover pagination, saved route page, in-place editing, 25-book library/insurance and 10-result lookup chunking are unchanged. The explicit Add navigation test now uses the Library-style accessibility labels rather than old text buttons; its result assertions are retained.

Browser QA exposed an unrelated eagerly initialized Expo Camera QR worker trying to download a CDN script at startup despite no camera action. The profile/selfie camera now loads only when Take Selfie is pressed; this avoids that request during normal startup, and preserves native camera permission and capture flow. OCR module discovery is also lazy, so importing the App never initializes optional native OCR. The exact existing signed app and physical-device startup/capture checks still require candidate-stage validation. No release branch identity or live production provider settings were changed.

### Development validation, not a release approval

- PASS clean exact-lockfile npm installation (`npm ci --legacy-peer-deps --ignore-scripts`, followed by existing Expo tar patch); 62 registered convention-named tests and the full `npm test` suite on Node 24.24.0. The first complete run reproduced an eager optional-module initialization failure; lazy discovery corrected it. A second run identified the expected Add button-label change; the full UI test now exercises the shared Next/Previous Page controls. The final complete suite passed, including existing cover crop, startup/cache, search streaming, editor and pagination checks.
- PASS `npm audit --json`: zero reported advisories at the time of the test; existing package versions unchanged. PASS actual Expo review web export and release-packager test with existing source build 130, no publication. Fresh local Chromium review sign-in rendered with external network blocked, zero uncaught exceptions, zero OCR asset requests before user selection. The first smoke exposed an existing eager third-party QR worker import; lazy selfie camera loading corrected the startup path.
- PASS Android and iOS local unsigned Expo project generation (`--no-install`), both OCR modules found by Expo module autolinking; Android Gradle project and iOS Podfile exist. These checks are not native compilation, signing, or device OCR testing. Actual native signed binaries, physical-device upgrade/startup/camera tests, store verification and reusable workflow gates have not been performed on this feature branch. No live data, production hosting, provider flags, update policy, distribution track, or new paid service was changed.

### ISBNLab public lookup follow-up

After validating the free-tier terms, I manually entered both test ISBNs in ISBNLab's free public Search Tool (https://www.isbnlab.com/isbn/tools/isbn-search). Both returned an explicit edition-not-found message and indicated valid missing ISBNs may be added later. This is evidence from the public website, not an authenticated API test; no account/token was created. Although the 1,000-daily-call free plan is promising, it does not currently solve either reported exact-edition gap. Move publisher and retailer licensed metadata feeds ahead of an ISBNLab integration for this problem; trial ISBNLab later against a broader sample if desired. No fees or paid plans are authorized.
