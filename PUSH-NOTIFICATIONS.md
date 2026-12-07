# Library notifications

In **Manage → Account & Updates → Notifications**, choose Email, Push, both, or neither for each alert. Choices sync across devices. Push requires permission and registration on each iPhone or Android device. Web users can configure their account choices and receive email.

Existing accounts retain their push preferences. Library connection invitations retain their existing email default. Optional email for other categories and both channels for the new reminders start off. Email verification and password resets have their own delivery paths.

Shared Inventory, TBR and Wishlist additions are grouped by recipient and connection in ten-minute windows. The worker checks that both users still have access and that the connection still includes the affected lists before delivering each digest. Device registration and sign-out continue to use the existing token lifecycle.

## Testing delivery

- Use two approved test accounts and a private shared list. Try Email, Push, both, and neither for each account. Switching devices should preserve the account choices.
- Create and resend a connection invitation after the recipient disables invitation email. It should still appear in the app. Verify that accepting, revoking, and leaving notify the appropriate other user.
- Add several books to a shared list. After its window closes and the scheduler runs, verify that the recipient gets a single summary on the selected channels. Confirm that private list additions and a revoked connection produce no digest.
- Send a device test from a registered iPhone or Android device and check it in foreground and background. Check that signing out or disabling system permission stops notifications on that device.

## Development deployment

Deploy the updated default `libraryConnections` and `notifyAdminIssue` functions before deploying the isolated native-push codebase. The existing secret-bound mail function consumes private `adminEmailIssues/library-alert-{hash}` jobs, resolves the recipient from Firebase Auth and sends a fixed template. The original admin-alert handler continues to process its separate issue types. Notification email uses its own daily budget and stable Resend idempotency keys. A provider acceptance records submission to the provider.

The scheduled GitHub workflow sends a signed, empty POST to `githubLibraryAlertTimer`. The endpoint verifies GitHub’s signing key and the exact audience, repository, workflow and branch before processing due work. It shares a ten-minute Firestore lease with the IAM-private `deliverSharedBookDigests` worker. It flushes due digests and requests retries for optional email with uncertain or temporary provider results. Alert jobs expire after 24 hours. Firestore delivery records and digests are server-only. The code uses the existing registration rules, FCM registration, and mail provider.

Run `node scripts/test-push.cjs`, `node scripts/test-push-client.cjs`, and `npm --prefix functions test`. Verify deployment of the default functions, isolated native-push functions, and the release timer’s authenticated invocation in the development project.
