# Version 1.24.4 — TTC beta

- Reuse the confirmed library connection when checking new books for duplicates.
- Reduce background checks for shared libraries, sign-in options and unchanged notification registrations.

# Version 1.24.3 — TTC beta

- Preserve a past Year In Books under My Goals. Review your ten most-read genres and open Show More for the full list.
- Find Library Valuation in Insurance Center and collection statistics in Collection Health. See updated home icons, membership badges and sharing controls.
- Start Library with all books, save recommendation choices, and resume metadata review across devices. Corrected percentage and edition checks, removed Condition and adjusted Date Acquired.

# Version 1.24.2 — TTC beta

- Stay on Home while another device changes your collection. Your sliders keep moving and your place on the page stays put. Leave Home and return to see the latest totals and books.
- On a personal Home screen, TTC skips unnecessary connected library checks. Shared access still expires and revocations take effect immediately.
- Wishlist alerts check the book that changed when someone adds to a shared collection.
- If the main Open Library ISBN lookup fails, TTC can still find the exact edition through its alternative search when adding a book, filling shared book details or verifying metadata.
- Search Manage > Icons & Badges. Sections start closed and expand one at a time.
- Includes the recent web startup, profile photo layout, and Reading Journal improvements.

# Version 1.24.1 — TTC beta

- The web app can open while another tab still has the previous library open. If startup stalls, the tester notice offers help and a Retry button.
- Find Icons & Badges in the Manage menu. All sections start closed. Opening one closes the previous section.
- Profile & Appearance centers your photo in the left half and stacks the three photo controls in the right half.

# Version 1.24.0 — TTC beta

- Find books in Recommended for You on Home after marking 20 different books as read. Wishlist and TBR titles can appear if you do not own them and have never read them. Each suggestion has a cover, title and author.
- In Profile & Appearance, choose Recommendations separately from Tiles and Sliders. Both Home goals share the 50% or 100% width selector.
- Scroll Home normally while rearranging it. Press and hold each item before dragging.
- Audiobooks use the Reading label and a headphones icon. The reading log and progress badges use consistent language across formats.
- ISBN lookups try additional cover sources. The TTC catalog can link matching editions across libraries. Book information contributes automatically to the catalog. Personal notes, prices, reading history and personal photos stay out of catalog submissions.
- Verify Book Metadata can merge genres or authors in an editable list.
- Format is part of the Collection Score. Identifier and edition checks depend on format. The ASIN indicator distinguishes confirmed, unconfirmed and malformed entries.
- Add Book, Edit Book and Book Details have revised field spacing and order. This update removes the former Priority field and its saved values.

# Version 1.22.1 — Android Account And Shared Library Startup Recovery

- Retry transient shared-library connection lookup errors immediately on the next automatic refresh instead of throttling the failed startup lookup for a full interval.
- Make Refresh Cloud Library force a fresh connected-library permission and book-cache refresh instead of being silently skipped by the cache interval.
- Refresh Firebase linked sign-in method information when displaying the Account page and when manually refreshing, without changing the account or unlinking any provider.
- Add regression coverage for a failed first shared-library lookup that recovers on the next retry, plus account-refresh and cache-refresh wiring.
- Preserve account isolation, server-verified sharing permissions, existing local records, and current sign-in methods. This fix does not automatically sign in or expose data from other accounts.
- Requires successful web, Android and iOS candidate checks before tester promotion.

# Version 1.21.3 — Insurance Document Camera

- Add private receipt and supporting-document camera capture, photo/PDF selection, preview and existing-photo recropping. Reuse adjustable crop corners/edges, perspective correction, rotation, optional shadow reduction and full-photo selection. Preserve the prior attachment if a retake or crop is canceled. Document crops retain up to 1600 pixels before existing attachment compression and validation; larger originals can still be linked privately. No changes to pricing lookup or authentication.

Release scope: Facebook login is slated for permanent retirement after verifying existing accounts have another usable sign-in method. The shared catalog, Community Rating aggregation, live replacement pricing and production-scale load testing remain unfinished; none is activated by this release.

# Version 1.21.2 — Library And Book Details Refinements

- Place the cover on the left of Book Details, with normal-size Title and Author labels and larger centered values to its right. Move collection badges below the full row and remove the repeated Title and Author(s) from the detail list, which now starts with ISBN when present.
- Slightly reduce horizontal badge padding throughout the app. Make Previous and Next equal compact widths based on Previous, with existing narrow-screen arrow fallback; retain clickable page numbers.

- Remove Reading Status from the fields that contribute to the Collection Health Score. The score now uses Title, Author(s), Valid ISBN, Genre / Categories and Format. Reading Status remains available as an optional field in Add/Edit Book and the reading journal, outside the core information group. Existing statuses and reading behavior are preserved.
- Tighten the vertical spacing around Clear Filters, the sticky page controls and the displayed-book range. Remove the redundant Filters Returned result-count line; the displayed range retains the total. Add directly selectable page numbers with the current page highlighted, showing all pages through seven and a compact window with ellipses for longer lists. Keep one sticky top pager and 25 books per page; the displayed range announces page and filter changes for screen readers.
- Center Enter Book Manually and Add Series / Boxed Set in an evenly spaced action row on the Add page, with wrapping for narrow screens.
- Show a small centered loading spinner immediately after Crop Existing Photo is selected, keep it visible while the image and crop editor prepare, and clear it on readiness, failure or cancellation. Prevent repeated taps and late results from reopening a replaced editor.
- Identify the reader and library on shared-book cards and details. Wishlist matches list every matching owned source from currently accepted connections, with duplicate copies in the same library listed once. Display names come from the authorized connection profile and are not stored in book records.
- Remove the visible View Only labels from shared books and shared Home lists while retaining existing access restrictions.
- Document the proposed shared bibliographic catalog, ISBN-first confirmation flow, evidence-based book linking and optional community-rating contribution in docs/COMMUNITY-CATALOG.md. This is a design record; catalog lookup and rating aggregation are not enabled by this change.

# Version 1.21.1 — Candidate: Interface Fixes And Refinements

- Fix Series and Boxed Set fields carrying over from unrelated planned checklist entries when adding a new book manually or with the scanner. Only an existing saved book can resolve saved checklist memberships; explicit catalog values and legitimate saved links are preserved. Previously saved book records are not changed automatically.
- Hide administrator-disabled login methods from the sign-in screen and Linked Sign-In Methods. Disabling email/password also hides its login, reset and registration controls; enabling a method restores its controls through the existing settings listener. Linked credentials, existing sessions and last-usable-method safeguards are preserved.
- In Linked Sign-In Methods, available Connect actions use green and available Disconnect actions use red, including the password connection form and disconnect confirmation. Unavailable or disabled actions retain their muted theme colors. Account verification, linking, last-method safeguards and confirmations are unchanged.
- Apply the same decision-color policy throughout the app: enabled approvals, accepts and affirmative confirmations are literal green; declines, revocations, disconnections and destructive actions are literal red. Admin tester review, library connections, lending, imports and other commit/remove controls use explicit semantic markers. Disabled actions stay muted; neutral navigation, dismissals and theme controls retain their design.
- Personal Rating displays its score beside the label in Book Details and Add/Edit Book, with two decimal places (for example, 5.00 / 5.00). Quarter-rating controls, Clear Rating and the approved theme colors are retained.
- Book Details shows Community Rating as Not Available Yet and explains that an average will require at least five different readers. Secure aggregation and contribution consent remain pending; no live average or reader count is shown, and personal ratings are not published.
- Regular badges stay together above a separate row of Signed Copy, First Edition and ARC badges in personal libraries, connected libraries and Book Details. Both groups wrap when needed; books without special badges have no empty row. First Edition and ARC gain matching decorative icons, Signed Copy retains its pen, and the lending badge reads Lendable. Existing gold and theme badge colors are retained.
- Library results use 25-book pages across personal, connected and All Accessible Libraries. One Previous/Next bar below the result count stays visible while books scroll, with page and displayed-range information. Filters reset the page; normal refreshes and saved edits preserve it or clamp to available results. Clear Filters has matching space above and below, and shared-book actions stay bound to the displayed page.
- Remove Description from Add/Edit Book, Book Details and connected-book details. Existing descriptions remain stored and survive other edits; personal thoughts, notes and catalog metadata handling are unchanged.
- Prepare fresh v1.21.1 release metadata and Android version code 121011; iOS build numbers continue from the existing workflow counter. Browser validation and both actual native candidate compilations remain required before distribution, with the TestFlight availability regression included in the browser candidate gate. The minimum supported version and existing signing configuration are unchanged.

# Version 1.21.0 — Account Sign-In, Admin Controls And Insurance Center

- Add owner-only Admin Panel switches for email/password, Google, Apple, Facebook and replacement-value lookup. Settings apply to updated clients without another binary release. Email/password, Google and Apple start on; Facebook and live replacement-value lookup start off while their provider setup remains unfinished. Existing signed-in sessions stay signed in.
- Save availability settings with a revision check to prevent overwriting a newer change. Reject changes that would remove an active account's last currently enabled sign-in method, and check available remaining methods before disconnecting one.
- Include Apple and Facebook sign-in paths on web, iOS and Android, alongside Google and email/password. Link and disconnect methods while preserving the existing account and library; conflicting credentials are rejected rather than merged by email. Apple identity association asks for consent, and disconnecting verifies a method that remains.
- Use native provider credentials, Apple/Facebook nonce validation and a scoped Android Apple account bridge. Keep email verification, tester approval, private-library access and persistent-session safeguards. Provider configuration and real sign-in verification are required before claiming a provider ready for all testers; the availability switches do not perform that setup.
- Complete Manage > Insurance Center with owned physical inventory, missing-value search, collectible/evidence filters and paginated review. Borrowed and digital books do not contribute to insurance totals.
- Keep dated valuation history and private purchase receipts, appraisals and signed/collectible supporting records. Preserve covers, signature photographs, existing values and the safe book-record size limit; supporting documents stay out of connected-library projections.
- Generate printable PDF inventories and spreadsheet CSV reports on-device, including valuation sources, history and supporting-record metadata. iOS and Android use the native Save/Share sheet; web downloads the report. No library data is sent to a PDF service.
- Retain the guarded exact-ISBN replacement lookup, including matching condition and quoted shipping. The backend checks the lookup switch before reading the provider key or requesting a quote. Live lookup requires the configured provider key and verified service access before it is enabled. Manual replacement values, saved evidence, history and reports remain available while lookup is off.
- Center Home Add and Customize controls. Preserve the approved About page, Manage heading/menu, green enabled confirmation actions, darker Lavender ratings, lending-history layout, sticky controls and connected-library cache.
- Require both browser validation and unsigned Android/iOS native compilation on the exact candidate SHA before distribution. Preserve signing credentials, the approved iOS SDK floor, version-code rules and minimum supported versions. Android 1.21.0 uses version code 121001; iOS build numbers continue from the existing workflow counter.

# Version 1.20.5 — Confirmation button color correction (development candidate)

- Added Manage > About for every tester, below Feedback & Support and above the owner-only Admin Panel. Includes the origin story, the meaning of the name, the app icon and tagline, installed version, and official website link. Content follows the active theme and existing pinned header layout.

- Prefetch connected libraries after sign-in, regardless of selected page. Reuse authorized projected book snapshots in memory and IndexedDB across screen switches and app restarts; check access periodically, fail closed offline or on grant errors, and clear prior-account data on sign-out. Configured shared Home rows use the same cache where possible. The existing backend still requires paged reads for full refreshes; validate the first page every minute and refresh full snapshots at least every ten minutes while active or on explicit retry.

- Lavender open-book ratings use the deeper purple (#69528e) instead of the light accent. Other themes are unchanged.
- Borrowing & Lending Refresh and Clear History appear side by side, equally sized, centered and evenly spaced; More History remains a separate pagination action. Clear History retains its destructive styling and confirmation.

- Rename Library Tools to Manage and show the active submenu in the pinned page heading, e.g. Manage > Account & Updates. The heading updates on section selection and wraps on narrow screens without overlapping the dropdown.

- Enabled Save, Apply and OK buttons (including longer labels) use literal green #217a3d with white contrasting text, independent of the theme. Disabled buttons retain the muted theme palette and turn green only when enabled.
- Preserve existing sticky action controls, placement, spacing and handlers. Other actions and destructive colors remain unchanged.
- Browser validation checks all built-in themes and a custom theme, enabled/disabled transitions and inherited disabled fieldsets.

# Version 1.20.4 — Consistent collection badges (development candidate)

- Keep the branded main header visible while regular page content scrolls on Android, iOS and web; pin the Manage heading immediately beneath it. Full-screen modal editors and the startup notice retain their dedicated layouts.

- Manage dropdown closes when tapping or clicking outside the menu or pressing Escape, without changing the active section.

- Restored filled, theme-specific oval collection labels with contrasting text on the library list, Book Details and shared book cards.
- Personal book cards and details now use one shared badge renderer, including Currently Reading, format, and special signed/ARC styling.
- Retained cream Midnight labels and standardized gold badges for Signed Copy, First Edition and ARC, including shared libraries. Browser checks cover shape, contrast, matching labels and collectible colors.
- Corrected Notifications Restore Default Settings and Apply: equal-width, equal-height buttons on one centered row, including narrow mobile layouts.
- Enabled primary confirmation actions use the active theme's primary (green-token) fill and contrasting text; disabled actions remain visibly disabled. Save & Finish uses primary styling.

# Version 1.20.3 — Manage menu correction (beta candidate)

- Manage menu opens as one compact themed dropdown, anchored beneath the right-aligned Menu button. Its width is determined by the longest menu label, not the page.
- Centered compact text and contiguous menu rows within a single panel; no separate outlined buttons. Active selection is highlighted.
- Menu overlays the underlying content without shifting it. The existing sticky header, permissions, section navigation and unsaved-change protections remain unchanged.
- Corrected open-book rating colors to retain the active theme accent, with minimal hue-preserving contrast adjustment and matching page lines.
- Added Android bundle asset parity validation before signing and uploading.
- Added Chromium/WebKit browser assertions for right alignment, content-sized width, centered rows, unified panel and unchanged content position. Store delivery requires passing candidate checks.

# Version 1.20.2 — Book editor and collection health refinements (beta candidate)

- Reorganized Add/Edit Book around a compact multi-select Collections dropdown and six core fields: Title, Author, ISBN, Genre, Format and Reading Status. Valid ISBN contributes to Collection Health but is not required to save.
- Added Currently Reading selection synchronized with Reading Status, and mutually exclusive ownership/wishlist transitions. Separate copies can have separate records.
- Replaced personal star ratings with theme-aware open-book icons, retained quarter ratings and added a clear action.
- Added anchored publication date picker supporting year, month/year, full date and unknown, preserving legacy date strings.
- Corrected series/volume applicability in the field-level audit without adding them to the score.
- Improved Midnight status-label and goal progress contrast; updated Kindle+ terminology.
- Automatically recheck email verification when the verification screen regains focus or visibility; manual check remains available. Native email deep links are not included in this build.
- Community Rating is not included: secure aggregate storage, consent and privacy controls remain pending.
- Candidate validation and store availability must be confirmed independently; existing beta access and distribution restrictions remain.

# Version 1.19.2 — Unified Compact Buttons (beta candidate)

- Actual button elements now render their own compact border and fill, replacing the inset pseudo-element face and oversized tap rectangle.
- Pressed and keyboard focus feedback stays within the visible button; existing button spacing and editor controls are retained.
- Development browser and compilation tests passed; final candidate validation and physical-device verification are required before confirming distribution. Compact touch targets should be evaluated on mobile devices.
- Crop Existing Photo and revised cover-editor layout remain queued for a subsequent v1.19.x update. Account/subscription work and the remaining app-wide interface audit are not included in this increment.

# Version 1.19.1 — Compact And Refined (incremental beta)

- Compact 14 px action labels, inset outlined button faces, theme-aware colors and separate mobile touch targets.
- Improved spacing and visual density; preserve navigation and specialized controls.
- Pinned actions for collection/shelf assignments, series checklists, sharing editors and rapid scanning; existing book/photo/profile controls retained.
- Remove themed backgrounds behind available cover images; preserve proportional display and existing crop processing.
- Full UI audit, account authentication and subscriptions remain in development.

# Version 1.19.0 — Profile & Appearance refinements (incremental beta)

- Unified Profile, Appearance and Customize Home editor, with goal visibility checkboxes directly on the page.
- Separate Home Tiles and Home Book Rows popups, one Library Source selector, checkboxes, ordering, Apply and Cancel.
- Persistent Save and Close, draft changes, unsaved-change warning, and success/failure feedback for this editor.
- Improved theme-aware contrast for Home customization and profile action buttons.
- Existing account methods and beta access rules are unchanged. Apple and Facebook Login, account/subscription work, broader UI audit and Insurance Center are not included in this incremental build.

# Version 1.18.0 — Virtual Bookshelf & Collections (beta candidate)

- Customizable Home tiles and book rows; defaults remain unchanged.
- Named shelves, custom collections, series/boxed set checklists and possible duplicate review.
- Cover management dialog and conservative automatic cropping.
- Connected-library rows require explicitly authorized scopes and verified backend deployment.
- Replacement pricing requires BooksRun API configuration; manual values remain available.

# Version 1.17.3 candidate — Replacement value lookup

- In Edit Book, tap **Get Estimated Replacement Value** to check the current price of a physical copy with the same ISBN and a matching condition. The estimate includes the seller’s quoted U.S. standard shipping, before tax.
- A quote fills an empty field. If the book already has an estimate, review the new amount and choose whether to use it. Tap **Save** to keep the amount and its dated price breakdown.
- When there is no comparable offer with known shipping, the existing estimate stays available for manual editing.

Live pricing requires a BooksRun key and a verified lookup through the deployed pricing service before tester rollout. [Pricing setup](PRICING-FUNCTION.md) · [Backend rollout](https://github.com/jemartin1979-hash/thousandth-chapter/pull/28)

# Version 1.17.2 — Android keyboard, beta feedback and catalog improvements

Approved for beta distribution. Supplemental provider improvements are included; the proposed independent primary catalog is a separate unfinished feature.

- Find books by title, title and author, or ISBN. Search can recover from a catalog outage and ranks closer matches first. Separate editions can be selected even when some details are missing.
- Select a search result to look for a higher-resolution cover for that edition. Readers can replace the cover in the editor.
- The tester welcome screen and Feedback & Support explain how to send a screenshot from the iOS beta.
- The TestFlight workflow now uses a branch named for the release version, selects Xcode 27.1, and verifies the SDK and signed archive before upload.
- Android measures the visible area above the keyboard and scrolls focused inputs into view while keeping book actions visible. Physical Android device verification is still required.
- TestFlight feedback instructions are gated to the beta distribution; public iOS builds omit the testing notice and beta screenshot tips.

# Version 1.17.0 — Borrowing & Lending

- Mark an owned physical copy as lendable. A connected reader with permission to view the inventory can request that copy. Signed copies and first editions are not automatically offered.
- The lender approves or declines; either participant can cancel before handover. The lender confirms handover and can optionally set or update a return date. The borrower reports a return; the lender confirms receipt and releases the reservation. Loan history remains after closing or disconnecting.
- Library → Borrowing & Lending provides separate borrowing and lending views, status, due dates, overdue indicators and history. The lender retains ownership; connected loans are tracked separately from manually cataloged borrowed books.
- Server transactions prevent multiple open requests for a copy. Unanswered requests expire after seven days. Optional email and native push alerts cover requests, status updates, due-day and overdue reminders.

- Fixed insurance CSV export so formula-like leading characters are escaped without changing the original text. The 1.16.1 UI and administration changes are included.

# Version 1.16.1 — Tester administration and interface refinements

- Preserve each saved annual reading target and its dated reading history. Home displays the current year, with a setup prompt if no target has been saved. Past years remain accessible, including years with zero completions.
- Hide the normal Cloud synced footer, retaining meaningful sync warnings. Reduce unnecessary bottom clearance.
- Collection Statistics appears before Library Valuation under Statistics & Value. Profile & Appearance combines profile, library naming and themes.
- Owner-only Admin Panel includes pending verified access requests, approved tester emails, and member access management. Unapproved verified readers receive an approval-pending notice and can check status. The backend sends owner push alerts for new pending requests and approval emails.

# Version 1.16.0 — Connected Library Discovery

- The testing splash is visible on every cold launch, even if previously acknowledged. It stays until the reader taps I understand, then remains visible with Opening… until the destination is ready. Background resume does not show a second notice.

- Add permitted bibliographic details from a view-only shared book to your own TBR or Wishlist without copying ownership or private data. Existing matching personal records retain their own data.
- Find Wishlist Matches across connected inventories, distinguishing exact ISBN matches from title-and-author matches.
- Edit Shared Lists on accepted outgoing connections without a new invitation. Only the owner can change shared scopes.
- Opt-in email and native push wishlist match alerts are available in the notification preferences.

# Version 1.15.0 — Goals, account setup and notification choices

- On Goals, select which goal cards appear on Home. Both targets and all reading history stay available on Goals.
- Library Tools, the Manage tabs and their horizontal slider stay in reach as you scroll. Apple and Facebook sign-in and linking display Unavailable on all platforms.
- Approved testers can choose Create Account and verify their approved email. The owner can approve a tester’s email before an account exists. Signing up does not send an app invitation. Invitations to share a private library still work.
- Under Manage → Account & Updates → Notifications, choose email, native push, both, or neither separately for each optional alert. Previous push choices carry forward.
- New opt-in alerts cover required updates available for a tester’s distribution, annual reading and physical collection milestones, and borrowed books with a return date. Shared book additions are grouped into summaries.
- Enter an optional Return Due Date on a borrowed book to enable a due-day alert around 9 a.m. in the time zone where you entered the date.
- Cover auto-crop looks for the book’s four outer edges on colored or textured surfaces and checks for cast shadows and inset artwork. You can adjust the suggested outline or keep the full photo.
- Add and Edit Book now offer Take Cover Photo and Choose Cover Photo side by side. The link field reads “Or Paste a Cover Image URL”.

# Version 1.14.2 — First-launch testing notice

- The testing notice replaces the in-app splash screen. Choose I understand to continue directly into the app. Future launches skip the notice, including for testers who already acknowledged it in 1.14.1.

# Version 1.14.1 — Take and review book photos

- On first launch, testers acknowledge a notice about early testing and frequent required updates. It points to Manage → Feedback & Support for bug reports and feature requests. The app remembers the acknowledgment on that installation or browser.
- Take Cover Photo and Take Signature Photo open the system camera on Android and iOS. Choose an existing picture to use the photo library.
- Review the full picture with the suggested crop outlined and the area outside the crop lightly shaded. Move a corner or edge, rotate the picture, or choose Use Full Photo. Cancel preserves the current photo.
- Add a Book accepts supported book links and ASINs in Automatic Search. When Open Library supplies an exact edition cross-reference, the app fills the available metadata from that edition. Add a Book no longer displays retailer links or names.

# Version 1.14.0 — Beta management, notification settings and book photos

- The verified owner can manage beta registration, send platform-specific invitations and review, suspend or restore tester access in Manage → Beta Management. Invitations identify the separate Google Play and TestFlight enrollment steps.
- Choose invitation, connection and shared-book alerts per account. Preferences sync across signed-in devices. Device permission, registration and test delivery remain independent.
- Photograph covers and signatures with automatic framing, editable corners, perspective correction and optional shadow reduction. Compatible rear cameras support continuous focus and automatic or manual lighting.
- Check for Updates sits beside the installed version. On Android, Open Google Play appears after Play confirms an available update.
- This release uses the existing beta update policy and existing account and library records.

# Version 1.13.5 — Update button visibility
- Give the required update action a full-width, high-visibility themed button with gold border. Make the optional update action clearly bordered too. Update behavior unchanged.

# Version 1.13.4 — Profile button layout
- Place Continue and Sign Out side by side with equal widths, clear themed borders and accessible touch targets. No profile data or authentication changes.

# Version 1.13.3 — Personal profiles and connection notifications
- First and last names are required during initial approved account setup, including the first online launch for existing users. Photo is optional; use an existing photo or the device photo picker. Manage → My Profile allows changes later.
- Profile names and optional avatars appear in accepted shared-library connections and on incoming, unexpired invitations. The server projects only those fields to authorized, approved accounts; no public profile search. Names are prefilled from the sign-in account when available, and Google photos can be explicitly selected when accessible.
- Revoke sends a notification to the former viewer; leaving sends a notification to the library owner. The initiating user gets only the normal in-app confirmation. Legacy client deletions without a verified actor are intentionally silent rather than potentially self-directed.
- Profile setup preserves libraries, preferences, goals, offline additions, and connections; an existing offline library remains accessible until the next online setup opportunity.
- Deploy the isolated native-push backend first, then the optional Android, iOS and development web update (minimum supported 1.12.4).

# Version 1.13.2 — Offline cataloging and personalized goals
- Save new books offline after opening your signed-in library online; queued additions persist on-device and sync automatically when service returns.
- Review duplicate books and choose the device copy, cloud copy, merged fields, or separate copies before syncing. Pending entries are removed only after cloud confirmation.
- Independently hide the physical collection goal and annual reading challenge under Manage → Appearance without resetting historical totals.
- Show a green confirmation when saving appearance settings; remove obsolete iPhone Safari installation instructions and suppress routine startup activity messages.
- Include the confirmed iOS export-compliance declaration in signed builds. Optional update; minimum supported version remains 1.12.4.
- Real-device offline recovery, duplicate resolution, goal visibility and store installation checks are required.

# Version 1.13.1 — Notification reliability
- Android foreground notifications display native alerts with event-specific text, a dedicated Library Notifications channel and tap-to-sharing support. Android push delivery uses high priority for these visible alerts.
- When accepted shared-library access ends, the former viewer receives a privacy-safe notification (whether the owner revoked access or the viewer left). Duplicate and stale deletion events are suppressed. Existing iOS notification presentation is unchanged.
- Notify connected viewers when a book is added to Inventory, TBR or Wishlist that is actually shared with them, including when an existing book joins a newly shared list. No private book details appear in the alert.
- Optional beta update; minimum supported version remains 1.12.4. Real-device foreground/background tests required.

# Version 1.13.0 — Native push notifications and Manage

- Rename More to Manage and replace the navigation icon with themed sliders.
- Opt-in native Android and iOS notifications for incoming and accepted library connections, with an enable/disable control and test notification under Manage → Account & Updates → Notifications. Existing email and in-app sharing remain available.
- Server-only push device registration and generic lock-screen messages protect private library details. Web push is not included.
- The isolated native-push codebase deployed successfully via keyless GitHub Actions. Existing email functions, Firestore rules, and library records are untouched.
- Optional beta update (minimum supported 1.12.4). Android and iOS signed candidate builds passed; real-device notification and account-switch testing are required.

# Version 1.12.5 — iOS layout and book search

- Native iOS layout respects the top and bottom safe areas, with less unused space below navigation. Book details and editing dialogs stay within the visible screen and their controls remain above the scrollable content.
- Google Books and Open Library searches now show ten results per page, with previous, next and numbered page navigation. Provider results are deduplicated; failed searches can be retried. An independently verified paperback ISBN/catalog reference covers the reported Dead Med search case.
- Optional internal beta update; minimum supported version remains 1.12.4. No Firebase rules, functions, login or data changes. iOS device checks and real-world search tests are still required.
- Camera scanning overhaul and push notifications are separate upcoming releases.

# Version 1.10.1 — private sharing and library browsing

- Retire all public snapshot links; the development rules must be deployed to block legacy URLs and old clients. Existing private connections and own books remain unchanged.
- Library name selector: own collection, individual accepted connections, or All Accessible Libraries. Search, sort and combined filters; connected records are read-only and labeled by source, and never stored in the editable collection or backups. Private reading status/rating filters remain own-library only.
- New invitations target verified approved members. Automatically attempt an email using the existing Resend secret and global email budget; pending invitations survive mail failure. Resend is limited and only available to the sender. An email link opens the normal signed-in Sharing page; it grants no access.
- Keep signup invitations separate pending broader invitation redesign. Push notification support is a later release.
- Run Deploy-Private-Sharing.bat in development only after security validation; confirm rules and function deployment. Real-device and actual email delivery testing required.

# Version 1.10.0 — development release

- Sharing dialog with Inventory/TBR/Wishlist independent checkboxes, optional expiry, secure development HTTPS links, restricted snapshots and revocation. Requires reviewed development-only sharing rules.
- Connected Libraries: one-way private invitations to verified email, accept/decline, read-only live paginated browsing, leave/revoke. Requires new libraryConnections callable. No changes to private data or sign-in providers.
- Development web and Android sideload releases only; Google Play internal testing uses the existing signed AAB workflow. Production remains unchanged. Deploy the libraryConnections callable before testing Connected Libraries.
- Follow SHARING-V2.md and CONNECTED-LIBRARIES.md.

## 1.9.10 — Update status and More navigation consistency
- Google Play update banner and Account & Updates share one live update state; opening the account tab refreshes stale or unknown status.
- More heading and tab rail are always inserted above all cards, including the cloud account.
- The themed tab scrollbar now supports mouse/touch dragging, track clicks, keyboard arrows and mouse-wheel scrolling; touch swiping remains intact.
- No Firebase, account or data changes. Development web hosting and Android internal testing only.

## 1.9.9 — Internal testing stability
- Linked sign-in methods and provider actions are displayed separately, one per row, with aligned disconnect buttons.
- The sideload development APK has a visible DEV badge on both standard and round launcher artwork. Google Play and web icons retain the approved original branding. Existing development users must update the separate APK to see this badge.
- Feedback delivery was verified on 1.9.8 after cloud function deployment; no backend or rule changes in this release.
- Google Play internal test update from 1.9.8 to 1.9.9 (109091) provides a candidate for testing the automatic update notification. Account unlink/relink still requires a real-device test.
- Preserve package IDs, signing keys, existing Firebase configuration, account and library records. Internal testing only.

## 1.9.8 — Play update prompts, development identity and account controls
- Google Play build queries Play's update availability at startup and after returning to the foreground (five-minute cooldown), or manually in More. Dismissible Update now / Later prompt opens official Play listing; actual installation is managed by Google Play.
- The sideload Android development app uses a DEV launcher label and small in-app DEV badge. Play title, app icon, package, account and library data remain unchanged.
- Connected sign-in methods can be disconnected only after reauthenticating with a different usable method on the same account; final method cannot be removed through the app. No library deletion or account merging.
- Incorrect email/password credentials show a prominent red alert, with neutral guidance to check both email and password. Other authentication errors are retained.
- Feedback & Support in More sends approved verified users’ messages to the private developer mailbox via the existing Resend service. Fixed recipient, daily quotas, server-only submission records and delivery status. Deploy submitFeedback in development before testing; existing rules are unchanged. No passwords or library contents are collected automatically.
- Existing Google sign-in flow and Firebase rules unchanged. Use refreshed Firebase configuration containing all registered Play signing fingerprints. Native update availability and UI require testing on a Play-installed device with a newer internal release available.

## 1.9.7 — Google Play internal testing authentication configuration
- Preserve Play package com.thethousandthchapter.app, development Firebase project, upload key and existing account/library records. Play version code 109071.
- Require a refreshed Google Services configuration with multiple distinct certificate-specific Android OAuth clients for the Play package and a web OAuth client before building. The old upload-key-only configuration fails with actionable guidance. No credentials, Firestore rules, authentication providers or production backend changes.
- Build and sign with the existing Windows Play build workflow, then update the internal testing track. Device verification of Google sign-in and data retention remains required.

## 1.9.6 — Development administrator email configuration
- Fixed private destination admin@thethousandthchapter.com, sender notifications@thethousandthchapter.com. Alerts for verified access requests, email submission problems, unexpected account email errors and global transactional email cap. No personal account information, credentials or action codes in alerts. Five admin alerts per UTC day, independently of the 80 transactional email cap; duplicate suppression and server-only delivery records.
- Provider acceptance is not inbox delivery. Bounces and broader infrastructure outages remain visible in Resend/Cloud Logging; no bounce webhook or independent monitoring service is configured. Admin alerts using Resend cannot guarantee delivery if Resend itself is unavailable.
- Backend-only update; no app version or Firestore rules change. Deploy functions: sendInvitation, sendAccountEmail, notifyAccessRequest, notifyAccountApproval, notifyInvitationResponse, notifyAdminIssue, notifyAdminEmailLimit in development only.

## 1.9.6 — Account lifecycle email audit
- All currently implemented transactional emails use the verified root domain through Resend: invitations, verification, password reset, access request receipt, account approval, access decline, welcome, and invitation accepted/declined notices.
- Firestore event handlers send fixed messages to verified account owners or the original approved inviter, without exposing a global user directory. Status email attempts are recorded in server-only statusEmailDeliveries with duplicate-event protection and the shared daily send cap. Failed or uncertain delivery requires developer review; no automatic retry queue yet.
- Developer approval is an enabled approvedUsers document; approval-mode access requests are received via accessRequests and declined by setting status to declined. No administrator email recipient is configured; developer checks Firebase Console. Borrowing and sharing email alerts will be added with their features.
- Deploy: npx firebase-tools deploy --only functions:sendInvitation,functions:sendAccountEmail,functions:notifyAccessRequest,functions:notifyAccountApproval,functions:notifyInvitationResponse --project thousandth-chapter-dev. No rules changes. Do not deploy to production. Verify Firebase Authentication action handler and root-domain DNS/Resend sender before end-to-end tests. Development links remain on Firebase Hosting.

## 1.9.5 — Branded account emails
- Invitations use invitations@thethousandthchapter.com; verification and password reset use accounts@thethousandthchapter.com. Firebase Admin SDK generates the single-use action links; Resend transports them. Existing Firebase action handler remains in place.
- Verification recipient is derived from authenticated identity and checked against current Firebase account. Password reset returns a generic response. Server-side daily and recipient limits share the project invitation email budget. Development only; assess abuse protection and email deliverability before public launch.
- Deploy both functions: npx firebase-tools deploy --only functions:sendInvitation,functions:sendAccountEmail --project thousandth-chapter-dev. Existing v1.9.4 Firestore rules remain unchanged. Test root-domain key and delivery, verification, reset and account isolation before promoting.

## 1.9.4 — Automated invitation email
- Callable development-only Firebase function sends fixed-template invitations through Resend using Secret Manager RESEND_API_KEY. Verified approved users only; ownership checks, ten-minute per-recipient cooldown, ten requests per user and 80 project-wide per UTC day, provider idempotency key. No client API key or arbitrary message body. Provider acceptance is not inbox delivery; no webhook yet.
- Send and resend pending invitations, show provider acceptance, failure or uncertainty. Existing invitation history preserved. Direct Firestore invitation creation disabled by candidate rules after function deployment.
- Deployment requires manual developer action: npm install --prefix functions; npx firebase-tools login; npx firebase-tools deploy --only functions:sendInvitation --project thousandth-chapter-dev. Then publish firestore.v1.9.4.rules in development only. Do not deploy to production. Mock tests: npm --prefix functions test.

## 1.9.3 — Private invitations and verification
- Removed application-wide account lists, suspension and registration-mode controls from all app clients. Developer management remains in Firebase Console.
- My Invitations queries only the signed-in sender's invitations. Approved verified users can create join invitations, copy links or open email drafts, cancel invitations; recipients can decline after verifying. Automatic server email delivery is not configured. Joining does not share a library.
- Dedicated verification screen, explicit resend and status feedback, 60-second resend cooldown, refresh verification, sign out to correct address. No automatic resend on login.
- Review and manually publish firestore.v1.9.3.rules in the development project before testing. This candidate removes global list permissions and preserves existing user-owned data and registration modes; public sharing rules are not included because sharing activation is deferred. No rules or production changes are automatically deployed.

## 1.9.2 — Registration and onboarding
- Matching password confirmation, minimum eight characters, show/hide and live validation for registration and custom reset.
- New accounts choose display name, library name, theme and goals or skip; default My Personal Library, never email-derived. Cloud onboarding flag, existing libraries unchanged.
- Custom email action handler supports resetPassword and verifyEmail. Configure development Firebase Authentication email template action URL to https://thousandth-chapter-dev.web.app/ after deployment; existing hosted Firebase reset flow remains until configured. Test verification and reset links after switching. Optional profile picture remains deferred.
- Production and Firestore rules unchanged.

## 1.9.1 — Configurable registration foundation
- Add administrator-controlled invitation-only, approval-required and open registration modes (default private).
- Verified accounts can request access; administrators can approve or decline. Open mode permits verified self-enrollment under candidate rules.
- Existing approval and suspension records retain precedence. Candidate rules require review and activation; no automatic rules deployment. Full onboarding wizard remains pending.

## 1.9.0 — Account and invitation foundation
- Add profile, admin-only invitation creation and account suspension controls; verified-email atomic invitation redemption.
- Candidate security rules and activation instructions provided separately; no automatic database rule deployment. Sharing, one-click TBR/wishlist, lending and push notifications remain later stages.

## 1.8.9 — ARC tracking and final interface refinements
- Fit watermark inside compact header and match library name to tagline typography.
- Hide subtitle and session-note inputs and corresponding audit entries; retain existing data.
- Add ARC checkbox to full editor and rapid review, owned ARC dashboard count/filter, badge, statistics, physical valuation subtotal, CSV and optional audit. JSON backups retain all book properties.
- Shared display uses existing permitted edition metadata for ARC designation, avoiding a security-rule deployment. Live sharing must be tested separately.

## 1.8.8 — Library interface and restoration
- Compact Great Vibes title, themed watermark and retained books.
- Batched backup restore with conflict checks, recovery export and progress; sharing access preserved. Restore is not atomic across batches.
- Normalized genre statistics and clickable filters; preserve original imported subjects and manual genre edits.
- Show actual core health fields and counts without changing the five-field scoring definition.
- Simplified covers and scanner layout, recent books above valuation.

## 1.8.7 — Status bar and interface refinements
- Use native Android insets and theme header color behind the status bar; choose icon contrast from background luminance.
- Remove redundant Home sharing shortcut. Keep sharing tools in More and preserve existing restricted-link guest identity without exposing manual UID entry.
- Replace More arrows and hint with a subtle, theme-accented proportional scroll indicator.
- Include current year plus ten future years and all existing goal/history years.
- Preserve verified signing identity, cloud data and existing access settings. Phone testing pending.

## 1.8.6 — Remember theme and verify in-place updates
- Cache the last authenticated user's saved theme colors locally on each device; apply before first paint and on sign-out. Cloud theme remains authoritative after sign-in.
- Preserve named and custom themes, including Midnight color scheme. Guest library appearance does not overwrite the local owner preference.
- Keep the verified 1.8.5 signing key, package identity and lavender launcher resources unchanged; increment Android build number to 10806.
- In-place installation and theme behavior require phone testing.

## 1.8.5 — Android signing and launcher reliability
- Explicitly select the existing persistent debug signing keystore in Gradle.
- Require matching Android OAuth package and SHA-1 plus web client in development Firebase configuration.
- Remove default adaptive launcher overrides and use approved lavender artwork across density variants.
- Verify final APK signing SHA-256, package, version code, and packaged launcher artwork before publication.
- Explain Google developer error 10. Device authentication and in-place update testing still required; older APKs may require a one-time reinstall if signed differently.

## 1.8.4 — Lavender branding and bookshelf refinement
- Approved lavender-and-gold icon with transparent outer corners, in 192px and 512px sizes.
- Illustrated leather-bound bookshelf header with varied spine colors, gilt rules and ornaments.
- Build and deployment verify exact approved artwork before publication.
- First Android in-app update from 1.8.3 requires device verification.

## 1.8.3 — Android development updater
- Check published Android development prereleases at startup and on demand.
- Display available version and release notes; open direct APK download in Android browser. User opens APK and confirms installation.
- Publish signed development APK only after successful build; never promote prereleases to production.
- Device installation and update verification pending; icon integration remains pending.

## 1.8.2 — Android stability and usability
- Apply library theme at sign-in and correct default contrast and input text.
- Hide empty navigation, add safe-area scrolling space, and add More tab navigation arrows and hint.
- Use alternative native Google sign-in flow; declare Android camera permission for WebView capture.
- Android device verification pending.

# 1.8.1 — Patch release

- Fix Android CI icon generation by installing the missing Pillow Python dependency before processing icons.
- Increment native build number to 10801. No changes to authentication or stored library data.

# 1.8.0 — Feature release

- Android native Google credential flow, linked to existing Firebase JS identity.
- Android debug build requires persistent signing key and development Firebase Android configuration.
- Existing web authentication and development hosting retained.
- iOS foundation builds manually triggered until iOS configuration is ready.
- Native sign-in and synchronization require device testing.

# 1.7.3 — Patch release

- Automatic Firebase Hosting deployment on development-branch pushes, after JavaScript validation and web build.
- Explicit development project target; no production hosting or database deployment.
- Requires a dedicated Hosting deployment service account in the GitHub Actions secret FIREBASE_SERVICE_ACCOUNT_THOUSANDTH_CHAPTER_DEV.
- Native builds remain independent of web deployment.

## v1.11.0 — December 5, 2026
- Sharing & Invitations are now together in More. Connections automatically load on entry, on focus, and approximately every 30 seconds while the tab is visible. No manual connection refresh is required. Library book refresh remains available separately.
- Share My Library Back pre-fills the recipient's registered email and asks which collections to share. It disappears while an outgoing invitation or accepted share exists. All existing private sharing rules still apply.
- Shared lists, email, library title, and connection status are separated; Connected/Accepted are green and Disconnected is red. View Only appears separately on shared book details and is omitted from the native dropdown to prevent broken text.
- App-wide UI heading/label capitalization pass; stored book data and enum values are unchanged. Prominent Save & Scan Next and Send Connection Invitation buttons.
- Scanner: rear-camera preference, continuous autofocus and single-shot refocus/flashlight when supported, red guide turns green on valid ISBN detection, vibration where available, single scan lock, and retained rapid-cataloging session. Safari controls permission persistence and autofocus capabilities; use the site's Camera: Allow setting. Device testing is required.
- Import chooser with Goodreads, StoryGraph CSV, LibraryThing tab-delimited text, and other CSV sources. Goodreads retains its existing merge controls. New sources preview and safely skip existing/ambiguous books; ownership is opt-in and requires a recognized format. Unknown formats and unsupported fields need review. Only tested fixture formats are guaranteed; real exports should be tested before relying on them.
- Web feedback toast flows in the document rather than covering scrolling content.
- No new Firestore rules or Cloud Functions deployment is needed if v1.10.1 private sharing is already deployed. Push notifications, branded domain/permission address, wider import formats and native iOS device testing remain separate work.

## v1.12.0 — December 6, 2026

- Book details open read-only, with sticky Edit/Close and Save/Close controls.
- Improved mobile keyboard visibility and scrolling in the book editor.
- Already Read, Book Club and Borrowed selections (with optional borrowing source); ownership is unchecked by default, including rapid scanning. Finished dates are optional; dated completions count toward annual totals.
- Owned digital books are separate from physical inventory and the physical collection goal. New library filters for Read, Borrowed and Book Club.
- Cover preview zoom and alignment controls, including external image URLs; the original image is retained and adjustments are saved on the personal record.
- Audiobook hours/minutes entry with increment controls, quarter-star ratings, searchable genre suggestions with custom entry, default English for new manual records.
- Annual Pages Read and genre distribution chart; missing page counts clearly indicated.
- Expanded Google Books/Open Library metadata when available; direct Goodreads and Amazon research links. Automated Goodreads/Amazon integration requires authorized API access and is not included.
- ISBN and ASIN remain separate. No new backend/rules changes.

## v1.12.1 — December 6, 2026

**Classification: Required beta update.** All confirmed available beta updates are required on supported distributions, starting with clients running this version. Optional releases after beta can use a per-platform minimum supported version in the hosted update policy. Store availability must be confirmed before locking a client; do not raise the minimum for an unavailable platform. Clients prior to this version cannot enforce the new policy and server-side minimum-version enforcement is not yet implemented.

- Book Details and Edit Book use a separate scroll body beneath fixed action headers.
- Large five-star tap controls cycle full, ¾, ½, ¼, empty; no visible numerical fraction or dropdown.
- Searchable multi-select genre master list, custom tags and filters; annual charts divide each book's contribution between selected genres.
- Cover camera/gallery photos offer suggested corners, manual adjustment, perspective correction, preview, original/retake options. Detection is best effort and should be checked before accepting.
- Single sign-in method row for each provider, with Connect/Disconnect actions, status, and last-method protection. Native Apple/Facebook connections still require configuration.
- Reduced app-wide mobile margins; emails use single-line ellipsis and tap to reveal full address.
- iOS project generation prepares the approved icon, release version, camera/photo descriptions. It is unsigned and still needs Apple signing and a TestFlight build.

## v1.12.2 — December 6, 2026

**Classification: Required beta update.** No backend schema, rules or functions changes.

- Home collection tile labels use consistent title capitalization and ownership wording: Owned Physical Books, Owned Digital Books, Owned eBooks and Owned Audiobooks.
- Each of the thirteen tiles has a unique gold-outline icon; counts and collection definitions are unchanged.
- Android system Back closes the current dialog, returns existing-book edits to details after discard confirmation, or returns to the previous page with supported filters and scroll position restored. A double press at Home exits; mandatory update dialogs cannot be dismissed by Back.
- Android's app navigation uses less vertical padding, relying on the existing native system-inset configuration for safe placement. Actual device layout should be verified.

## 1.12.3 — Recovery update

- Restore the v1.12.1 navigation and bottom bar; remove the new native Capacitor App dependency while investigating the v1.12.2 blank-screen report.
- Retain consistent Home tile names and distinct collection icons.
- Isolate optional native theme and update initialization failures from the library's startup. Display a startup status and a retry message if initialization fails.
- Preserve the corrected Windows AAB staging and all library data, account, sharing and Firebase configuration. No migration or backend changes.
- Test full-script web and Play startup with a simulated native failure. Real-device confirmation remains required.

## 1.12.4 — Home dashboard polish

- Keep the original order of the two goal panels, then collection tiles and Recently Added.
- Twelve slightly larger collection tiles in four rows of three; the four ownership labels put Owned on its own line.
- Remove Favorites from Home only, retaining its Library filter.
- Remove Library Valuation from Home only, retaining valuation and insurance tools under More.
- Preserve the 1.12.3 startup recovery. No changes to native Back navigation, push notifications, data, auth, rules or Functions.
