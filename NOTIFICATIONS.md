# TTC notification delivery in the tester project

## Immediate events

| Trigger | Recipient and channel | Delivery path |
| --- | --- | --- |
| Beta website form | Support mailbox | Website worker submits to Resend during the request. A failed submission offers the reader a mail link. |
| Sign-in verification or password reset | Requested verified identity or eligible address | The account callable validates the user and submits a Firebase action link directly. |
| Beta invitation or resend | Address approved by the owner | The invitation callable checks the daily budget and sends directly. |
| Access request or decision, welcome, beta approval, invitation response | Verified applicant, owner or invitation creator | Access and invitation document events trigger the applicable status email. The approval queue uses the private mail handler. New tester requests also trigger the owner's push preference. |
| Feedback, provider or quota problem | Developer | Direct feedback email or admin issue event. Admin notices have a separate budget. |
| Connection invitation, response or disconnection | Other authorized reader | Invitation email runs in the connection callable. The connection event handles push and applicable response email. Server markers identify the recipient of a removal. |
| A new shared book | Approved guest with live access to the collection | Direct push and optional email. Explicit digest selection keeps grouped email. Edits and recreation of a copy are suppressed. |
| A wishlist, inventory, sharing or preference change | Matching guest | Immediate matching with live grant and sharing checks. Notifications omit private titles and use a receipt per wish. |
| Reading or ownership goal reached | Reader | Verify totals from the active library. Baselines avoid retrospective awards. Overlapping checks run again if the data changed. |
| Loan request, response or handover | Authorized participant | The loan transaction creates work that triggers delivery. Check the loan revision and permissions before sending. |
| Test notification | Requesting reader's registered device | Rate-limited direct push. |
| Web Hosting, Play internal or TestFlight readiness | Approved subscribers with an older installation | A signed release workflow signals only its own distribution. The server checks availability, installation versions, current devices and preferences. Email is keyed once per version, push once per eligible device. |

## Timing and recovery

The target for immediate events is under ten seconds to provider submission. Alert records retain trigger and creation times. Push receipts record the attempt and provider outcome. Email jobs have a creation time and the mail handler records the final status and update time. Acceptance does not verify inbox or handset delivery. Avoid logging tokens, personal details or message contents.

Scheduled work handles due and overdue reminders at the reader's local 9 AM, explicit digest windows, outstanding retries and recovery of missed release signals. A reminder already due on creation runs immediately. A late scheduler, cold start or provider outage can delay delivery. The release path has no hourly account delay. Scheduled release checks remember the last completed version per channel and skip subscriber reads for unchanged releases.

The test suite uses simulated accounts and provider responses. It covers opt-outs, grant checks, duplicate events, a failed device alongside a successful one, shared email keys, store delays, overlapping writes, calendar changes and delivery retries. Real notification reception, sound and device state require independent observations on Android, iPhone, iPad and web.


## Recipient opt-out hotfix (December 19, 2026)
The React library shows absent optional notification fields as OFF. The server had interpreted an absent optional push setting as ON and ignored the notification master switch. All consumer optional categories now require an explicit recipient opt-in, including new shared books and wishlist matches. Existing explicit booleans are preserved; required updates retain their default when the master switch is enabled, and the separate owner-only beta approval alert retains its existing default. The current recipient setting is checked again immediately before entering the FCM delivery path. The additional preference read only occurs for an eligible, reserved push; disabled recipients avoid provider/device work. Email queuing follows the same dispatcher preference check; previously accepted provider messages cannot be recalled. No individual user records or device tokens need to be modified. Unit tests cover missing/false preferences, master disable, replay/digest suppression, edits, mid-dispatch opt-out, explicit opt-in and required updates. Physical-device receipt verification remains outstanding.
