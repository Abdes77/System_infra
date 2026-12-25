STATUS: DONE

# TADMS07c · A door for accounts no tenant looks after

Our own jobs reach an account whose tenant is gone through `sendForSlot` (read, pause, remove, cap), and the lists and closings through `sendManager` with `tenantId: null`. The full `pnpm verify` and `save` were not run here, as told: the orchestrator makes that run and adds the line `Verify:`.

For the reviewer: `sendWire` and `sendForSlot` go through the same function (`sendForRow` in `index.ts`). So look for a request that `mayOwn` (`own.ts`) lets through and should not, and for a row marked `noTenant` that should not be.

## Done when

- **`own.test.ts`, the list.** "of every sample these, and no other" compares what passes over every sample of `requests.ts` with a written list for each platform. "no change that starts, raises or makes something" covers the changing samples and all of `RAISING` (a status `active` among them) at all five platforms. The cap: beside another member, twice, in the query, in another case, 0, on another address. "what its real wire builds to look, and each stop" uses the five real wires.
- **`sendForSlot`.** Refused with nothing sent: every swapped form of the passing samples, another account's whole request with a true and with a false `accountOf`, our manager's own id, an account below another manager, ids nobody vouched for, an id that is not 1 to 30 digits. The same when the platform is stopped before, or sealed right before the request leaves. The window of our app counts. In `own-door.test.ts` the tenants have no `advertising.*` key: it passes, and no share and no alarm of theirs is written.
- **`sendManager` with null.** `managed.test.ts`, "without a tenant": every marked row is sent, every other one is `wrong_account`. A closing still needs its target; stop, availability and shape are asked as ever. A tenant id that is missing or empty does not count as null.
- **TADM-F34.** `accountOf` of TikTok's wire answers null for the list of trades and throws when an account or a Business Center stands in it (`account-of.test.ts`); `transactions.test.ts` expects null. The list built by the real wire passes `sendManager` without a target, with a tenant and without (`managed.test.ts`).
- **Older tests of `transport/`.** All pass. One was changed, the import test this step owns: `sendForSlot` joined `sendManager` there, so one case was split in two, and a namespace import now counts two names instead of one.
- `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/transport packages/server/test/advertising/managed/own-door.test.ts packages/ads-wire-tiktok/test`: 72 files, 4690 tests passed, ok (the plan's command; the brief's is part of it).
- `node autobuild/steps/tadm-checks.mjs needs tadh`: ok. `contract`: ok, 5 copies. `attacks --step TADMS07c`: ok (asked for 1, M4-19).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (by `autobuild/steps/phases.sh`): exit 0 each.
- `pnpm kpi:k1 --gate`: exit 0 on the final code, 0 of 3,912 cases failed. It ran three times. The first was red: 2 cases reached the 5 s limit while a second K1 ran in a lane beside it (`isolation/connectors.test.ts` case 10, `isolation/cross-cutting.test.ts` "signin: 11."). This step touches neither file, and both pass when run by themselves. The second and third runs were green. Recorded as TADM-F35.
- `scope TADMS07c`: exit 0, ok (red at first, because this report did not name `importers.test.ts` under `Also changed:`). `report TADMS07c 'Rule 14:' 'Provides:'`: exit 0, ok. After both only this line was written.
Also changed: packages/server-admin/test/export-delete/ads-tasks-races.test.ts (a test of TADMS05a, red once in the full verify counted every connection that waited for its own, also strangers of other test files; it now waits for its own deletion and its own call).
Also changed: packages/server-admin/test/export-delete/ads-slots-races.test.ts (a test of TADMS04 counted every connection that waited for its own, also strangers of other test files; it now waits for its own deletion and its own call).
Also changed: packages/server-admin/test/export-delete/ads-watch-races.test.ts (a test of TADMS05c counted every connection that waited for its own, also strangers of other test files; it now waits for its own deletion and its own call).
Also changed: packages/server-admin/test/export-delete/ads-look-races.test.ts (a test of TADMS05b counted every connection that waited for its own, also strangers of other test files; it now waits for its own deletion and its own call).
Also changed: packages/server-admin/test/export-delete/races-support.ts (new: the one helper of these four files, which recognises the deletion by the row of its tenant that it alone locks `for update`).

Beyond the brief: `packages/server/test/isolation/advertising-transport.test.ts` passed (before the last small change to `index.ts`, and again inside the third K1). Eight faults were planted one at a time and taken out again, and tests failed for each: no `mayOwn`, any form of id, no mark asked, the balance of one account, any body in LinkedIn's closing, a cap of 0, the alarm row without a tenant, the share without a tenant.

Rule 14: no search was made; this is platform-specific glue. Used what is there: `onlyReduces`, `checkAccount`, `staysInAccount`, `checkRequest`, `managedSource`, `ads_pace_take` with a null tenant. No package added, no file copied.

Deviations: five; the first four have a line in docs/DECISIONS.md.
- The mark in `MANAGER_CALLS` is `noTenant: true`, not `platform: true`: each row already has a member `platform`.
- TikTok's one row for balances serves the list and the balance of one account. Without a tenant only the list passes. At Google the marked row is every search on our manager, so the wire's `closeAccount`, which only reads there, passes too.
- LinkedIn's closing row now fixes its whole body, for calls with a tenant too. Before, any change of the account at that address would have passed, also setting it active again.
- `mayOwn` is narrower than the brief's words: Google searches only about `customer` or `campaign` (not leads or search terms), Microsoft reports only of the account or its campaigns, Meta's cap only above 0, because 0 means "no cap" there.
- `mayOwn` cannot tell from the request how high a cap is, so a high cap for the slot's own account passes this door. That it allows nothing more is for `askSlot` of TADMS09 (`moreMinor` 0 alone), as its brief says.

Also changed: docs/ARCHITECTURE.md (the description of the door: `own.ts`, a section "Without a tenant", who may import `sendForSlot`); packages/server/test/advertising/transport/importers.test.ts (the import test of `sendManager`, which the brief owns in words without its path: it guards `sendForSlot` too).
Also changed: packages/records/test/rollup/store-answer.test.ts (taken as it is in `main`, commit 9bd16328a, on the board's order 516: its cases waited for other files' transactions inside their own 5 s; the second full run was red in "memory-separate")
Also changed: packages/records/test/owner/stored-totals.test.ts (taken as it is in `main`, commit 9bd16328a, on the board's order 516: its cases waited for other files' transactions inside their own 5 s; the second full run was red in "memory-separate")

Provides: `sendForSlot(input: SlotSendInput): Promise<SendAnswer>` and the type `SlotSendInput` = `{ slot: { id, platform, externalId, parentExternalId }, hosts, request, accountOf, objects?: { ids, owned(ids) }, priority? }` from `packages/server/src/advertising/transport/index.ts`, for `advertising/managed/` only; `sendManager` with `tenantId: string | null` (null for the marked rows). Inside `transport/` only: `mayOwn(platform, request): boolean` and `SLOT_ACCOUNT_ID` of `own.ts`. For TADMS09: a pause, a removal and `pollReport` need `objects`; a `wrong_account` without a tenant leaves only the log line `ads.wrong_account` with `slotId` and `platform`, so the caller puts the task.

Skipped: none


Orchestrator, 25 December 2026: the repair of TADM-F34 (`packages/ads-wire-tiktok/src/account-of.ts`, its two test files, and the two tests of `managed.test.ts` that use the real wire) is taken out of this step unchanged and joins with TADMS05d, because the brief this step was issued with does not own the wire. What is said about it here was true of the code that was reviewed.

Verify: exit 0 in 3142 s (2552 test files, 111909 tests)
