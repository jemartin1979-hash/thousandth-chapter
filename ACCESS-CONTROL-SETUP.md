# 1.9.0 development access-control setup

The candidate rules are in firestore.v190.rules. Do not deploy them to production. Existing development rules and hosting workflows are unchanged.

Before activating invitations, export/copy the currently deployed development rules and compare them with this candidate. The candidate preserves owner-only private data and legacy approvedUsers entries, but intentionally does not grant sharedLibraries access; if live development rules include sharing, merge and test those existing clauses before publishing. Do not replace live rules blindly.

Bootstrap one already approved administrator in Firebase Console for project thousandth-chapter-dev: create appAdmins/{existing approved Firebase Auth UID} with enabled boolean true. Never make appAdmins writable by clients. Existing approved users do not need invitations. Admin cannot edit another admin or access another user's books.

Test on emulator before deploying: unauthenticated denial; unverified email denial; wrong email denial; expired/revoked/used invite denial; atomic redemption success; no self-approval; suspended account denial; admin list/invite/suspend; no admin private library access; existing user unchanged. Test email verification on actual devices. Invitation links are manually copied/sent; no email delivery service yet. Account creation may create an unapproved Firebase Auth identity, but no library access is granted without approval. 

## Configurable enrollment (1.9.1 foundation patch)
Missing appConfig/registration defaults to invite. The administrator may set invite, approval, or open via the app after rules activation. Open mode permits only verified identities; approval mode creates one pending request per UID, with atomic admin approval. Existing suspended users cannot self-enroll. Test all mode transitions, rule-denied writes, unverified accounts, duplicate requests, and suspended accounts. Public launch still requires abuse prevention, rate limits, app store compliance, and cost controls. No live rules deployment is performed by this commit.
