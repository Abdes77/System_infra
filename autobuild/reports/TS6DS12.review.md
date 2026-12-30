# TS6DS12: review

Reviewed: `git diff 3c70b860f1 8aa6333862`, the brief, and the code around the diff (`copy/{preflight,bulk,purge,clean}.ts`,
`tenant-db.ts`, `hosting/{notice-sweep,move-notice}.ts`, migrations `3030` and `3110`, `whole.ts`, `world.ts`).
I changed one source file (a comment), so the coordinator runs the full verify on this tree and adds its line.

## Found and changed

1. **Trivial.** `packages/db/src/platform-api.ts`: the new `dueMoveNoticeOf` stood between the comment of `experimentOf` and
   that function, so each was described wrongly. The comment is back in its place and the new function has its own. No behaviour
   changed, so there is no new test.

No fault of correctness, security or honesty of the tests was found.

## The frozen contract: approved

Changed frozen file: `docs/contracts/tenancy.md` (section 3, one row added: `tenant_moves_due_notices_region(region text, lim int)`;
no other line). This is its independent review; the record line in `docs/DECISIONS.md` names this report, and its hash is that of
the file and of `tools/contract-frozen.json`.

**Verdict: the row is right and may stay.** The function does what it says: the conditions, order, limit and refusal of
`tenant_moves_due_notices`, less the tenants another region serves. "As in `sweep_region_tenants`" is about which region serves a
tenant: like the old function, and unlike that sweep, it does not ask that the tenant is active.

## The four questions

**1. Does each attack case fail when its protection goes? Yes.** I took these out one at a time, with changes of my own, and put
each back:

| Case | Taken out | Failed |
| --- | --- | --- |
| 1 | the look by the primary key in the checks before a move | case 1 (6 rows read instead of 0) |
| 2 | forced row-level security, on every copied table of `main` | case 2, for all 152 tables: no other cause gives `42501` |
| 3 | the write flag of `hosting.enter` | four of the six slices and both other cases 3 |
| 4 | the `incoming` state in the target | case 4 |
| 5 | the `moved` state in the source; the second attempt, for the old process only | case 5, both times |
| 6 | the purge of an abort; both conditions of the purge | case 6 "after an abort"; case 6 "moved back" |
| 8 | the window of the event | case 8 |
| 9 | the move's own tenant | case 9 |
| region | the new function in the sweep (the old one called) | "fifty nearer moves of another region …" |

Not repeated by me: case 7 (the handler takes the tenant of the request and has no other input; read) and the cleaning of case 6
(read; the builder's report has it). Case 10: the tests it names exist and hold the four procedures. In case 3 the generated list is
called with `{}`, so many changes are refused for their input before they reach the database, as in `hosting.test.ts`; the case
with valid inputs proves the refusal itself.

**2. Does the function of `3031` answer anything it should not, or to a role that should not call it? No.** Read in the migrated
databases: owner `erp_migrator`, security definer, `pg_temp` last, nothing for `public`; besides the owner and superusers only
`erp_client` and `erp_admin` may execute it, as the old one. It answers the same four columns and never more rows than the old one,
which stays for a release that still runs. An unknown region, a region served by another one and null answer nothing. The switch of a move
writes the tenant's region and database together, so the filter and the check before a connection is opened agree. On a new
database the file runs before `3110`; what `3110` makes is looked up at the call only.

**3. Does the changed preflight refuse every tenant it refused before? Yes.** The setting changes how the server looks, not what it finds:
the conditions, the offset and the list of tables are the same, a table without a fitting index is still read whole, and the setting
ends with the transaction, which is a read of its own. `packages/db/test/copy` passes with it, among it the case that refuses a
move when a neighbour's generated table holds a row of the tenant, on either side.

**4. Is the row of B with the state `aborted` enough for the fingerprint? Yes.** The entry compares the whole row, whatever its
state, and the one function through which `erp_client` can write there asks for no state. Shown with a test file that was removed
again: two fingerprints are equal, and after `tenant_move_notice_sent` as the client `changed` answers `['platform.tenant_moves']`. The
reason for the other state is true: the case `CF-TS6D-1 admitted` gives the same B an open move, and a tenant has one at most. What an open
move of B answers is covered by that case. The rows left in the shared test database go with their tenants: I deleted one such
tenant with the clean-up of the setup, and its move went too.

## Run

- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each, after the change.
- One run, exit 0, 105 files, 4,690 tests: `packages/db/test/{copy,contract,write-path,regions}`, `packages/server/test/{hosting,regions}`,
  `packages/server/test/isolation/{platform-api,client-functions,client-role,hosting-move,hosting}.test.ts`,
  `packages/server-admin/test/{reporting-status,coverage,moves}.test.ts`, `fleet/asleep.test.ts` and `cron/parts.test.ts` there,
  `packages/api-contract-admin/test/contract.test.ts`, `tools/checks`, `tools/test`.
- Not run again: `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `jobs.test.ts` (the builder's report has them); the full verify is the coordinator's.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No vitest process runs and no database `erp_ts6d_*` is left.

## The full verify, run by the coordinator

Verify: exit 0

Verify time: 8424 s

In parts, once on the reviewed code (the review of this step ran first, `docs/DECISIONS.md`, line "TS6D, 30 December 2026"), commit
a652ee095a, 30 December 14:21 to 16:41 UTC:

- typecheck exit 0 0 s
- lint exit 0 43 s
- check exit 0 134 s
- shard1 exit 0 1009 s Test Files 435 passed | 6 skipped (441) Tests 18569 passed | 9 skipped (18578)
- shard2 exit 0 1508 s Test Files 436 passed | 5 skipped (441) Tests 24172 passed | 9 skipped (24181)
- shard3 exit 0 990 s Test Files 437 passed | 4 skipped (441) Tests 19319 passed | 8 skipped (19327)
- shard4 exit 0 958 s Test Files 437 passed | 5 skipped (442) Tests 18364 passed | 8 skipped (18372)
- shard5 exit 0 1113 s Test Files 437 passed | 5 skipped (442) Tests 15881 passed | 9 skipped (15890)
- shard6 exit 0 922 s Test Files 438 passed | 5 skipped (443) Tests 16344 passed | 20 skipped (16364)
- shard7 exit 0 872 s Test Files 437 passed | 5 skipped (442) Tests 18506 passed | 18 skipped (18524)
- shard8 exit 0 1052 s Test Files 436 passed | 6 skipped (442) Tests 22194 passed | 8 skipped (22202)
