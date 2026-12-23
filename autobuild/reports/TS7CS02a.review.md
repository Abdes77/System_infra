No changes needed.

Checked:

- **Repair M1 (`afterSpent`, `packages/server/src/auth/unavailable.ts`): right and tested.** A refusal after the token or code is spent becomes a reported 500 that neither `hostingRefusal` nor `isDbUnavailable` finds. The text of the new error names the code only, no tenant id. With the old file put back for a moment, its three tests fail.
- **Repair M2 (the mark kept in a `WeakSet`, `packages/db/src/connection-failure.ts`): right and tested.** The driver (`postgres` 4.2.0, `copy` in `connection.js` and `pool.js`) copies every own property of a kept error, so the fault was real. The mark cannot get lost the other way: both helpers mark the very object they throw, after the driver has made its copies, and no code of `packages/db`, `packages/server` or `packages/server-admin` copies an error afterwards. With the old file put back, its test fails.
- **Which 503 wins (item 1):** read in `rpc.ts`, `app.ts`, `portal/rpc.ts`, `portal/app.ts` and the staff `app.ts`. The refusal is first and not reported, then one report, then the lost connection. Both writers of `Retry-After` use `set`, so there is one header.
- **The mark on the second attempt (item 4):** `transactionOn` is the only place of `tenant-db.ts` that marks, and every attempt goes through it with its own start time. A connection refused before `begin`, or while the new pool is opened, stays unmarked. The new tests cover both the move and the refetched credential.
- **Portal sign-in (item 2):** one write transaction for every well-formed request and the floor on every outcome; the new test compares status, headers and body for known and unknown.
- **The merge itself:** the hand-written conflict parts of the second merge in the server packages, read again; no file deleted by either merge. In 17 of the listed files (contract, catalogs, CI, `package.json`, suites, decisions, `packages/db`) no line that either track added is missing.
- **Scope:** no frozen contract file changed, nothing copied, no secret, no test weakened.

Notes, nothing to repair here:

- M3 (low, open) is given to TS7CS09a only in `autobuild/FINDINGS.md`; the brief of TS7CS09a does not name TS7C-F2. For the chain session. The fault can only turn a 503 into a 500. Read, not run.
- M4 to M7 stood in the tracks before the merge and none is critical, so leaving them open follows the brief. M7 (medium) should be repaired before the first hosted standby. I did not reproduce them.
- When a refusal is wrapped in another error, the message of `afterSpent` says `TENANT_MOVING`, or the wrapper's own code, whatever the kind. Only the text of a log is concerned.

Run by the reviewer, on the unchanged code:

- `node autobuild/steps/ts7c-checks.mjs merge TS7C-merge-1`: ok, 22 merged files judged, 7 findings
- `node autobuild/steps/ts7c-checks.mjs tests <the files of the brief>`: ok, 712 tests of 52 files passed, none skipped
- `pnpm verify`: exit 0 in 1555 s; 1570 test files passed, 26 skipped; 59,881 tests passed, 48 skipped
- Not run: `pnpm test:e2e`, `pnpm test:a11y`, `pnpm accept:run`
