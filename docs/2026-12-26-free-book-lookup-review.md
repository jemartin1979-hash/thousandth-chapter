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
