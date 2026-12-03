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
