# Build 089 development

- Profile & Membership: Sign Out uses the same red as Disconnect. Signed-in status remains green; confirmation and behavior are unchanged.
- Appearance & Layout: Home Page Monthly Charts has a separate card for Current Calendar Year and Rolling 12 Months. Existing setting keys and local persistence are unchanged.

- Linked sign-in methods display theme-colored Email envelope and Apple icons, plus multicolored Google G; provider labels and existing actions retained. The full signed-in email and existing Cloud Account card grouping are unchanged.

- Login: reuse account method marks on email and Google sign-in actions and the web Apple action; retain the iOS system Apple button with its built-in logo. No authentication or platform availability changes.
- About: restore direct User Guide, How To Guides, FAQ, Contact & Support, Website Privacy Policy and Website Terms Of Use links. Website routes verified against the website repository; live accessibility was not independently verified. The website policy and terms explicitly cover only the public website; app-specific privacy and terms still require proper approved documentation. Existing Our Story and Icons & Badges stay in About.

- Repeated taps on the selected bottom navigation tab return its root page to scroll position zero; switching tabs and ordinary back/save scroll restoration keep their previous behavior. Added Manage and Goals regression assertions.
- About: moved Icons & Badges to Help & Documentation without changing its in-app reference guide.

- Home sliders: full-size aligned covers in every slot, with the reading/listening progress in the existing header band. The stationary opaque heading masks progress as the strip moves beneath it; all existing slider clock, drag and cached-cover behavior is unchanged. Appearance display preview shows the same full-size cover alignment. Added shape/layout regression checks.

- Owner Admin Panel: beta builds now use explicit confirmed, server-authorized actions for registration (Open / Invite / Closed, matching backend modes), tester preapproval and pending requests, invitations, eligible membership and access, feature settings with revision, and catalog review. Review builds remain draft-only; old local drafts are ignored by live controls. Labeled Refresh replaces the unreadable circular icon. No registration or user data changed in development.

Development only; not compiled, signed or distributed. The Manage profile card membership badge now sits in the profile row to the right of the account labels and just left of the chevron; the separate centered badge row is removed. Applies to every membership tier. Added a render regression assertion. Book Cover Search remains reserved for 089 and has not been implemented here.

Web Build 089 deployed only after backend, regression and browser gates. Follow-up web Build 090: restore account creation on signed-out beta entry, public registration mode gate, existing Firebase email verification, server-side exact preapproved-email claim on missing verified grant and authoritative grant recheck. Replaced account sign-out native alert with cross-platform confirmation, retry and error feedback. No test-created live accounts, no changes to registration or actual tester approvals. Existing native store counters remain as actually published (Android 125006/iOS 88). Native artifacts not yet rebuilt.

Web Build 091 adds standalone /claim route for beta onboarding. Uses existing Firebase sign-in, verification and server-side claim; no library loading/navigation, no approval bypass. Explicit claim after verified email, safe closed/unlisted/suspended feedback. Browser smoke verifies direct route and live Hosting verifies both root and claim marker. Native distribution counters preserved; no real tester accounts created in regression.


### Web Build 092 — account email compatibility
Restores the existing TTC branded verification and password recovery callable; verification is authenticated and recipient-bound, with existing server-side throttling. No test accounts created and no live emails sent by regression tests. Native releases unchanged; confirm real delivery separately after hosting deployment.


### Web Build 093 — new-reader profile setup
Optional profile photo operations cannot disable Continue or Sign Out; cancel remains available during permission, picker and capture work, and late results cannot alter a later operation or completed profile. Remove private-review wording from beta profile setup. New verified reader fixture exercises a stalled camera capture, cancellation, name validation and library creation; no production users created or altered. Web hotfix only; native store build counters unchanged.


### Next native build — remove separate subtitle field
Remove Subtitle from New Book, Edit Book and Book Details. Preserve any previously stored subtitle metadata and existing catalog/search behavior. Regression assertions guard both book-entry routes.
