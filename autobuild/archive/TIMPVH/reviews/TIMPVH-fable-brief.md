# TIMPVH: the independent review of the whole (isolation and sign-in)

The review `docs/REQUIREMENTS.md` section 12 and `autobuild/COORDINATION.md` section 13 ask for before the merge. A read-only agent on Fable at high does it. It saw none
of the work. It changes no file of the repository; its report becomes `autobuild/reviews/TIMPVH-fable-review.md`.

## For the track session: when, and how it fits the run

1. When S06 has closed, take its commit (`git log -1 --format=%H --grep='^TIMPVHS06: '`) and start the reviewer with "For the reviewer" below and that hash. S07 runs beside it.
2. The reviewer reads committed code only: `git show <commit>:<path>`, `git diff <base> <commit>`. S07 puts faults into the working tree. To run a test it uses a clone of its own at that commit.
3. The reviewer writes its file **outside the repository** while a step runs: a failed attempt takes every uncommitted file out of the tree. S07b is issued as soon as S07 closes and stops when the file
   is missing. So run `node autobuild/ab.mjs pause` before S07's last gate, then that gate; when the review is in, copy it to `autobuild/reviews/TIMPVH-fable-review.md`, commit it, `resume`.
4. Run `pause` before S07b's last gate too. When S07b has closed, give the same reviewer `git diff <reviewed commit> HEAD -- packages` (S07 and all reviews included) and the reports of S07 and S07b. It adds
   the closing lines; commit the file, then `resume`. If it finds something new, plan a further repair step first (`replan`, still paused). S08 refuses to pass without the lines, or when the track's code
   changed after `Final commit:`.
5. If the account's Fable usage of the week is at 70 % or more, or cannot be read, the reviewer runs on Opus at high, the file says so, and `autobuild/FABLE_OWED.md` gets a row that starts
   `| TIMPVH |` (S09's gate asks for it).

## For the reviewer

**Read, in this order:** `docs/design/part-40-sources.md` section 6; `autobuild/SPEC.md`, Q40.220 to Q40.229 and "Changes to the design"; the whole change,
`git diff $(git merge-base origin/main <commit>) <commit> -- packages`, and each touched file whole; the tests of `packages/server/test/connectors/account-cases.ts`. Only after your answers are written:
`autobuild/reviews/TIMPVH-security-reading.md`, the reports, and `docs/THREAT_MODEL.md`, row "OAuth client credentials (track TOAU)".

**Answer each, with file, line and the test that proves it, or the sequence that breaks it:**

1. Can a value of a tenant, a record, a request or an answer name a host outside the connector's constants?
2. Does the platform's client secret, and a platform value, reach only hosts written whole in the connector's constants, in all three forms of `hosts` (`fromSetting` too)?
3. Does a customer's client secret reach only that customer's host?
4. Does the state rule hold at every moment the host, the connector or the connection can change: start, finish, exchange, storing, refresh, revoke? That
   includes a connection removed and made again under its id while the token answer is on its way, for connectors with fixed hosts too.
5. Is the token dropped as design 6.2 says, also under a running refresh, between its read and its claim, and within the 15 minutes after a refusal?
6. Can two tenants with one vendor account share or swap a token, a state or a lease?
7. Is each kept value (client id and secret, refresh token, platform value) out of answers, logs, call records, audit rows, events, scopes, error texts and the connector's code? Can a tenant
   name a platform value in a setting or an input, whole or split? Can anything a tenant types (client id, client secret, setting, input) or a caller's `clean` cut a platform value open while it is cleaned, or make a right guess of
   a part differ from a wrong one: in an answer, a record, a size, a scope, an error or a time?
8. Can a caller other than the import reach an `import_*` operation, and can a vendor's error detail do more than choose a code?
9. Is every old connector unchanged: requests, hosts, lists, kept and dropped secrets, sign-ins open during a deploy? Does any caller end in an unnamed error, also when a box does not open? Does an OAuth call still get its access token?

**The report** (its path is in your start message; gates read these forms, each from the start of a line):

- `Reviewed commit: <40 hex>`
- the nine answers under a heading each;
- one heading per finding, `### F1 · must · <title>` (`must` or `should`), with place, sequence, what goes wrong and the smallest repair; or the line `Findings: none`.

After the repairs, at the end: what of the difference was read, which findings are closed, then `Reviewed on: fable at high` (or `Reviewed on: opus at high`), `Final commit: <40 hex>` and
`Verdict: approved`. The verdict is given only when no `must` is open. Until then the word `approved` stands on no line of its own.

Added after S02: the new members of the sign-in state are in a second sealed box (S03's brief, `autobuild/PLAN_REVIEW.md`, "After S02"). Judge that choice too: stripping, swapping or replaying the second box, a state from before the change, and a connection made again under its id with another connector.
