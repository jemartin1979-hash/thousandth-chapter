# TTC release acceptance standard

Every release must review database use, quantify changes relative to the preceding
released version, and seek further reduction without weakening security or
correctness. Treat these as gates, not merely feature ideas.

* Under 20 users: target routine daily reads below 5,000, warning at 7,500,
  investigate/block release plans at 10,000. Actual daily metrics after deployment
  are required; a synthetic fixture is not billing data.
* Replay the same 35-add, 40-edit heavy morning (plus a typical day), 20 mixed
  users and 50 simultaneous one-book adds. Compare cold and warm reads, writes,
  deletes, call counts, dependency/rule reads when available, latency, and idle
  activity. Record assumptions, prior and new measured results and regressions.
* Zero scheduled membership checks while idle; verified lifetime use remains
  signal-driven. Never extend permission leases or bypass live server checks to
  save reads. Verify session isolation, access revocation, entitlement expiry,
  shared data permissions, offline/resume, user switching and concurrent edits.
* Own data loads from account-bound cache; changes sync incrementally.
  Home/Library navigation, local filters and reading history are local work.
* Record signed Android and iOS builds, web identity and deployed backend/rules
  source revisions. Release only after all automated tests and device/runtime
  checks have passed; optional/recommended unless a verified security, safety,
  data-integrity or compatibility issue justifies mandatory.
* Every modal must keep its close and primary action controls outside its
  scrollable content, inside the safe area, including keyboard and short
  screen/landscape states. Menus whose rows are actions keep their selection
  list scrollable and have a fixed dismissal control.
