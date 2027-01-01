# TAB1S09a: review

No fault found in the code. One missing test added.

## Found

1. **Low, repaired: the cap of 200 administrators had no test.** `commitStaffRead` cuts the list to `MAX_RECIPIENTS`, because `notify` refuses more and every look of the staff at such a tenant would then fail. The builder's report says no test covers it. Added to `packages/server-admin/test/experiments/staff-read.test.ts`: "records the look and tells the first 200" (201 administrators, given by a stand-in for `tenantAdmins` in this one case; the other cases use the real function). With the cap taken away the case fails with `ValidationError`; the source was put back unchanged.
2. **Low, not changed: the look in `platform.staff_audit` reads the whole table.** It has no index but its primary key, and `auditStaffRead` looks by action, target, staff member and day on every look. The table holds staff actions only, so it is small today. TAB1S09 calls this on every read of a tenant's tests; if the table grows, bound the look by the id of the last two days, as the tenant's half does. For TAB1S11 to weigh.

## Checked

- **Once a day:** in both halves the look under the lock is a statement of its own after the lock, so it sees what the call before it committed. `AlreadyNotedError` rolls the change back and is caught outside.
- **No deadlock over the pools:** the holder of the tenant's lock needs a platform connection (`notify` reads `tenant_runtime`), and the transaction that waits on the platform's lock needs no other connection, so there is no circle.
- **Order and failures:** the tenant's half is committed before the staff audit; each failure throws; the next call writes only the missing row.
- **What the tenant can read:** the event holds the day only; `notifications.list` returns neither the staff id nor the `dedupe_key`. The `dedupe_key` column holds the staff id, as the brief says.
- **Interfaces, action, object, target, dedupe key and the kind** are those of the brief. The target has the form of the other staff procedures (`tenant:<id>`).
- **Duplicates, copied files, secrets, frozen files:** no second copy of existing code, nothing copied, no secret, no frozen contract file changed.
- **The builder's run:** `TAB1S09a.verify.json` agrees with the report (exit 0, 1816 s, 63,016 tests with the skipped ones).

## Ran

- `pnpm test packages/server-admin/test/experiments/staff-read.test.ts packages/server/test/notifications packages/server/test/experiments/kinds.test.ts`: 13 files, 236 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run: `TAB1-common.md` ("For every reviewer") leaves it to the next step's full run. Only a test file changed.
