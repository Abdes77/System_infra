# T12I: what to read again, and when

Written 1 January 2027 on main 5a021f0f7, T12H at 2cb2f80cb (17 of 34 steps closed), TWS8 at 51f9e268b, TWS3 at a253f9019, TPREP1 at 291dd4561.

## When T12H is in main: before T12IS04 is issued, one reader (opus, high) goes through this list

| What | Where it is today on T12H's branch | Steps |
| --- | --- | --- |
| `staff_reach.staff_role()`, states A and B, which is the state of the local database | MT/0000_staff_reach.sql:51 | S04, S05 |
| The list of platform functions `erp_ops` may call (six) | DB/ops-reach.ts:38 | S04 |
| Who may write `record_index`, `search_index` and `file_objects` | MT/0111, 0252, 0305 | S03, S05b |
| TWS3's outcomes: who writes one, and does it take the record's row first (order 1555)? Its tables `site_visitors`, `site_visits`, `site_steps`, `site_beacons` (`module:sites` / `none`), `site_consents` (`ids` with a `why`), `site_days` (`none`), and TWS8's `site_entries` (`module:sites` / `none`) need their lines in DB/person-tables.ts; T12H's `platform.staff_tenant_tasks` in `PERSON_ELSEWHERE` | their branches | S04, S08, S08b |
| `getTenantDb` without a role in ticks, `withTickReach` | SA/lifecycle/tick.ts:35-53, DB/reach.ts | S06 |
| `OperationKind`, `createOperation`, `LifecycleRunner`, `SliceContext`, `runOperationInline` (T12HS09b moves them) | SA/lifecycle/operations.ts | S06 |
| One operation slice in a tick; the oldest checkpoint first | SA/lifecycle/tick.ts | S06 |
| Kinds of operations in the staff contract and its texts | packages/api-contract-admin/src/contract.ts:2101, 2235 (main) | S06 |
| No staff request opens a tenant database (T12HS12) | the guard it builds | S06 |
| `LIFECYCLE_RULES`, `LIFECYCLE_ERROR_CODES`, `lifecycle_failed` | SA/lifecycle/alert-rules.ts | S06 |
| `REPLAY_REQUIRED`, the order of locks, place 3, the job that fills the index after a restore | SA/restore/replay.ts:125, swap.ts:65-76 (main), SA/restore/deleted.ts | S05b |
| The newest `rule_of_restore`: it is made again **whole** each time. T12H's last is MT/4588, with `staff_reach.staff_role()` (orders 1517, 1518, 1524). Nobody uses a lower number for it afterwards. A `keep` table with a trigger comes in by a new file with a number behind 4588 that the chain session names, made from the newest body; a file 124x must not hold this function | MT/4588 (main before it: 3816, then 3817, 3818) | S04, S05, S05b |
| `setRetention`, `workspace_end` | SA/procedures/lifecycle.ts:155 (main's body wins), MP/5999 | S12 |
| S/cron.ts, catalogs, isolation/jobs.test.ts (T12HS13) | open | S04, S08 |
| Free numbers: platform 1240 to 1246 and tenant 1240 to 1249 are ours, for new objects only; a function main defines under a higher number, and a right on a table made under a higher number, takes one the chain session names | board, 1 January | S04, S05, S05b, S07, S12 |

The reader corrects paths, names and line numbers in the briefs, changes nothing that is required, writes what it found at the end of this file and runs `node autobuild/ab.mjs validate`.

## Other branches

| Branch | When it is in main | Until then |
| --- | --- | --- |
| TWS8 (`eraseSitePerson` with entries) | S08 and S13 test with an entry, a suspect one and a second lead with the same phone; `entries_moved` is its code | `eraseSitePerson` of main has the line `outcomes` only; S08 repeats the change on the code `entries_moved` all the same |
| TWS3 (visitors, visits) | Read the order of locks: it takes visitor first, TWS8 record, entries, outcomes. Its S11 runs `forgetVisitorsOf` inside `eraseSitePerson`: T12I calls neither it nor `siteVisitors.forget`. On 1 January nothing emptied `tenant.site_steps`: told to the chain session | no line |
| TPREP1 (`privacy/erasers.ts`, `address-hash.ts`) | If it lands first, S08 uses its register as it is and moves the parts that only concern checklists behind it | S08 takes the register from its branch with a review and leaves the checklist parts and the hash out (T12I keeps no hash); TPREP1 merges then |
| TSAL0, TWRK1 (`tenant.redactions`) | If one of them made the table, S05 keeps it and adds the columns `writer`, `walk_id` and the functions | S05 makes it; tenant 5208 stays free |
| TUP2 (`erasePersonalOnRecord`, `personalOnRecord`) | One line in S/privacy/places/index.ts and the fixed sentence in the export | the sentence alone |
| TUI26 (deletion of a workspace) | The new tables are purged with the rest; its tests run | nothing |
| TUI03 (screens) | gets the contract of S08, S10, S11, S12 and the preview | the procedures work without screens |
