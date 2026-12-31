STATUS: DONE

# TAB1S09a: the record that staff looked at a tenant's tests

`noteStaffRead` writes the tenant's audit row, the notification to its administrators and the row of the staff audit, each once per staff member, tenant and UTC day, and throws when a part cannot be written.

Verify: exit 0 in 1816 s

## Done when

**The step's tests.** `pnpm test packages/server-admin/test/experiments/staff-read.test.ts packages/server/test/notifications`: 12 files, 193 tests passed, 17 of them in the new file. After the last edit (a comment) the same files ran again with `seams.test.ts` and `experiments/kinds.test.ts`: 240 passed. Also the new file alone, before that comment edit: `pnpm test:split` 17 passed, `LOGS_TEST_FLAG=v2` 17 passed.
- Two reads on one day, one row each, one notification per administrator (two administrators; a member with another role is not told); the next UTC day a new record: `leaves nothing more at the second look of a day, and a new record on the next`.
- 20 at once: `leaves one record for 20 looks at once`, `answers one of 20 calls at once that it added the row`, `writes the missing row of the staff audit once, with 20 looks at once`. Each lock was taken away for a try: without the tenant's lock the first two fail (10 audit rows), without the platform's lock the third fails (4 rows).
- Another staff member, another tenant, a tenant without administrators, a tenant without `notifications.inbox`: a case each under `whose look it is`.
- The tenant's half fails: it throws, nothing in either log and no notification. The staff audit fails: it throws, twice; the next call writes only the missing row.
- 23:59 and 00:01 UTC: two records, days `2026-12-23` and `2026-12-24`.
- The staff process: every call runs under `setDbRole('admin')`, so `tenantAdmins`, `notify` and the queueing run through the admin role. An administrator who chose email at once has a queued `job.notifications.deliver`; the other one is `digest`. The delivery job itself was not run.

**Nothing about the staff member in what the tenant can read.** `shows the tenant no name, address or id of the staff member`: the page of `notifications.list` holds no name, address, staff id or request id; a planted name and address are in no row of the tenant's audit log, outbox or notifications. The functions take no name, address or reason. The audit row holds the staff id. The `dedupe_key` of the notification row holds it too, as the brief says; no procedure returns that column.

**The three phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

**One full `pnpm verify`**: `VERIFY-END exit 0 in 1816 s`, 1,597 files passed (26 skipped), 62,968 tests passed (48 skipped). An earlier full run ended with exit 1 and two failures:
- `packages/db/test/tenant/seams.test.ts`: mine. Its rule against writable transactions looks for the words "read write" next to each other, and a comment of mine had "read writes". The code opens no such transaction; I reworded the comment.
- `tools/db/prune-test-tenants.test.ts`: see `Flaky:`.

Flaky: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)": timed out after 120 s in the first full run; alone 40 of 40 passed; passed in the second full run.

Rule 14: nothing generic (an audit record and a notification of this product), so no search and nothing copied.

Settled details:
- The UTC day stands in the detail of both audit rows (`{ day }`) and is what the look-up compares: `at` is the clock of the database, the day is that of `now`.
- In the tenant only audit ids of the last two days (database clock) are searched, so a large log is not read whole. A caller who gives a `now` far from the real time still gets one record, as long as the calls are made within two days of each other.
- A look before the change answers most reads of a day without a walk over the members; the look under the lock decides.
- At most 200 administrators are told (`MAX_RECIPIENTS`, oldest members first), because `notify` refuses more and every read would then fail. No test has more than 200.
- If the process dies between the two halves and the staff member only looks again on a later day, the staff audit stays without a row for the first day; the tenant's log has it.
- The first four are in `docs/DECISIONS.md`.

Deviations:
- `STAFF_READ_ACTION` is exported from `@erp/server/experiments` beside `commitStaffRead`, so both halves use one name. `packages/server/test/experiments/kinds.test.ts` lists the exports of that index, so it got the two names; it is outside "Owns".

Skipped: none.

For later steps:
- TAB1S09: `noteStaffRead(tenantId, { staffId, requestId }, now?)` comes from `../experiments/staff-read.ts` or the index of that folder. It opens the tenant with the role `admin` itself, but `tenantAdmins` uses the role of the process, so a test that calls it needs `setDbRole('admin')`, and `setDbRole('client')` afterwards.
- TAB1S09: for a tenant that does not exist it throws, so check the tenant first to answer `NOT_FOUND`.
- `commitStaffRead` needs a `db` of the role `admin`: the role `client` may not read the audit log.
