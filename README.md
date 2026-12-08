# The Thousandth Chapter — 1.1

Local-first iPhone PWA. No account required. The library starts empty; catalog real books to count them. Default ownership goal 1,000; annual reading goal 50, editable.

## Publish on GitHub Pages
1. Create a new GitHub repository, e.g. `thousandth-chapter`. On GitHub Free, Pages typically requires a public repository; the code can be public because the book data is not committed to it.
2. Extract the ZIP and upload all files in its root to the repository root. Commit them to `main`.
3. In Settings > Pages, choose Deploy from a branch, `main`, `/ (root)`, then Save.
4. Open the Pages HTTPS URL in Safari on the iPhone. Share > Add to Home Screen. Allow camera access when scanning.
5. Test by searching an ISBN, saving a book, recording a completed reading, exporting a backup, and scanning a physical book.

## Data and limitations
- IndexedDB stores library data and resized personal cover photos on the device and origin. Safari and installed app storage may differ; use export/restore to transfer data. Back up frequently. Clearing website data or removing an app can lose local data. No cloud sync or login yet.
- Google Books and Open Library are queried over the network. Results, metadata, cover URLs and quota availability depend on those providers. Verify editions. Manual entry is available.
- Camera scanning uses BarcodeDetector where available, otherwise ZXing Browser 0.1.5 from jsDelivr. Requires HTTPS, camera permission, and internet for initial decoder loading. Not yet tested on a physical iPhone.
- Offline app shell and locally stored data work after initial cache setup; remote covers and lookups may require internet. Updates are fetched when online.
- Annual goals count completed reading sessions by finish date, including rereads. Page totals use the book's page count. Initial finished status records today's completion unless a historical reading is explicitly entered first.
- Full JSON backups include journal and photos; CSV is a subset. Keep backups private.
- Cloud sync, shared read-only accounts, custom collections, loans, and shareable recap graphics are future work.

## Version 1.1 update
Upload all files to the existing repository root, replacing matching files. Do not delete website data: the IndexedDB database name and backup format are unchanged. Export a backup before updating. Signed-copy details and photographs are stored locally. Firebase sync is not configured; a registered web app configuration and secure database setup are still required.

### Offline additions and optional goals (1.13.2)

After signing in and opening the library online once on a device, existing approved users can reopen their cached library and add new books without cellular service or Wi-Fi. Use manual entry or scan the ISBN and enter the details manually if online metadata lookup is unavailable. New records (including locally captured photographs) are acknowledged only after the account-specific IndexedDB outbox is committed. Reconnect with the app open or return to the app; it retries automatically and does not remove a pending record until the cloud transaction succeeds. Existing synced book edits, settings, imports and account operations still require a connection.

Potential duplicates are matched by ISBN, ASIN, or title/author/format when identifiers are absent. Review the pending copy and the live cloud copy, then choose Keep Device Copy, Keep Cloud Copy, Merge Copies (choose conflicting values), or Keep Both for separate physical copies. The cloud record is checked again before applying the resolution. Clearing application/browser data or uninstalling before synchronization can remove unsynced books; do not do so while the app reports pending additions.

On the Goals page, use **Show on Home Screen** to choose the Physical Book Collection Goal, the Annual Reading Challenge, both, or neither. Select **Save Goal Preferences** to apply your choices. Both goals, their targets, and their progress are always available on the Goals page.

## Personal profiles (1.13.3)
Complete first and last name at initial online launch; profile picture is optional. Edit under Manage → My Profile. Only authorized accepted library connections and recipients of your unexpired invitations can see your profile through the protected callable. Existing books, goals and preferences remain unchanged.


## Google Books search quota

To track Google Books requests for this app, enable the Books API in your Google Cloud project and configure a Books API-restricted client key as the GitHub Actions repository variable `TTC_GOOGLE_BOOKS_API_KEY`. Local builds accept the same environment variable. The published client includes this public key. Choose application restrictions compatible with each deployed client and verify requests from those clients. Check **Books API → Quotas & System Limits** in Google Cloud for the project's daily and per-minute limits before sizing a public launch. Open Library and the alternate Google Books catalog feed have their own availability and throttling.
