# TAB3S14c: review of the merge of main 2efc83bb8f

Model: opus
Since TAB3S14b: the merge 8f865705d3 brought `main`'s lines into the eleven reviewed files. Every line of both sides is there; only platform-api.ts, tenant-tables.test.ts and an import of the staff contract were joined by hand, and all three are right. Nothing under the test engine changed.

I did not see the work. I read code only: no test, database command or server was run, because a long run uses this machine. What only a run can prove is listed at the end.

**How I compared.** For each reviewed file I set `main`'s own change (`ac70546eec..2efc83bb8f`) against what the merge changed on the track (`1617ecacfc..8f865705d3`), and the track's change against what the merge adds to `main`. They are the same line for line, except in the limited call of platform-api.ts, the counts of tenant-tables.test.ts and the hash in contract-frozen.json. `git diff f959e0100f 8f865705d3` over the four folders of the test engine is empty.

## 1. platform-api.ts

Verdict: right. No behaviour of either side is lost.

- **Limit and types.** `platformApi` sends a limited call as `conn.unsafe<Row[]>(text, typedTexts(conn, params))` inside `withinLimit` (lines 508 to 513), which is `main`'s line in the track's form. Calls without a limit go as before. `first` takes `limitMs` (554), and the four registry questions pass `REGISTRY_LIMIT_MS` (1706, 1722, 1730, 1741).
- **Parameters.** `typedTexts` types strings and numbers and hands on anything else unchanged, so null, booleans, dates and arrays are sent as they were before `main`'s change. No limited call has one today: the registry questions and `database_touch` send an id; `assistant_mode` and `personal_switch` nothing; `door_count` a text and a number with `$2::int`; `door_count_all` JSON as text; `door_use` an id and a time already made text. Each has a cast in its SQL. A later limited call with another type would still be sent right, but without the promise that a silent server cannot hold it for ever.
- **What `platformApiIn` refuses.** Always: `databases_list`, `database_region`, `database_endpoint`, `dispatch_endpoint` (new with this merge), `database_touch`, `assistant_mode`, `personal_switch`. The three `door_` calls only when a limit is passed.
- **Who gets there.** store.ts calls `experiment_off` alone, which has no limit. policy.ts hands `readerOn(conn)` to `facts`, `currencies`, `current` and `subjects` of a kind. No product code defines a kind, and the engine's own use of `Reader.platform` (goals/revenue.ts) calls `revenue_of` and `revenue_workspaces_of`, without a limit. The only callers of the refused functions are registry.ts, touch.ts, offered.ts, mode.ts and switch.ts, all on `platformApi`. So nothing is refused today.
- **A later kind** (TAB3-R4). The type of `Reader.platform` is the whole `PlatformApi`. A kind whose `facts` asks for a region works on a page (`armFor` gives `platformApi()`) and is refused in a start, an apply or a saved list. There the error is swallowed: gates.ts:144 answers `fact_missing`, policy.ts:274 answers no facts. It fails to the safe side, since nothing is let through, but nobody is told why. The comment of `platformApiIn` names `handoff_staff_allowed` only, and platform-api-in.test.ts has no case for a limited call.

## 2. The counts and the restore rule

Verdict: right.

- tenant-tables.ts holds 82 `keep`, 68 `restore`, 9 `transient`, 7 `guard`, 2 `counter`: 168 tables. I counted the file; the test asks for the same 82 and 68, and 77 is 82 without the two feed tables and the three payment tables.
- All five tables of the engine are `keep` (tenant-tables.ts:213, 226 to 230). A run stages only `restore`, `guard` and `counter` (restore/stage.ts:30 and 44), so none of them is ever rewound.
- The owner function decides by rights (3815, point 4):

| Table | `erp_admin` may delete | Trigger | The function answers | The manifest case asks |
| --- | --- | --- | --- | --- |
| `experiment_applies` | no (4322:65) | none | `refuse` | refused |
| `experiments` | no (4305:8) | yes | `refuse` | refused |
| `experiment_events` | no (4301:141) | yes | `refuse` | refused |
| `experiment_units` | yes | none | `replace` | either |
| `experiment_totals` | yes | none | `replace` | either |

- The last two are no hole: `erp_admin` may write these rows directly, and the function took them before `main`'s rule too. The rule is stricter than before for the other three. No new migration is needed for the track's table.

## 3. delete.ts

Verdict: right. `main` changed only the lost files of posted documents and how a stopped file is left; none of its lines is inside `deleteTenant`.

The order stands: `lockTenant` first, then what names the tenant, then the row of `platform.tenants` (487), then `experiment_index`, `experiment_switches` and `experiment_touches` (499 to 501), all in one transaction. A touch that was under way is waited for by the lock, and a later one finds no tenant.

export-columns.ts keeps the engine's five tables and its staff columns (83 to 89, 372 to 376) beside `main`'s inbox columns.

## 4. Isolation

Verdict: nothing lost, nothing made less strict in the files named.

- **world.ts**: the planted rows of the engine (1213 to 1272) and their lookups (2920 to 3024) are whole. `main` adds a second lead and a suggestion, and both ids are in the list of what may not leak.
- **client-role.extras.json**: `main` adds three inbox tables. The engine's lines stand, `experiment_applies` still without DELETE.
- **tenancy.md**: 2.5 is `main`'s text, 131 to 137 the track's. The file's hash is the one in tools/contract-frozen.json, and no other frozen hash differs from its side.
- **Beside them**: tenant-restore.test.ts now skips tables the rule refuses in its swap, and tries those same tables in its refusal case, so each is still attacked. platform-api.test.ts compares on one picture and repeats only on 40001. In portal-data.test.ts a refused button answers 404 where it was 403, the same as for an unknown one, which tells an outsider less.

## 5. The rest of main

Verdict: no rule of design 5.7 is broken. I looked at what the four folders import.

| Change of main | What it means for the engine |
| --- | --- |
| Registry questions end after 35 s; a pending one is shared for 30 s | A silent platform ends sooner. The engine's own waits are shorter (`ANSWER_MS` 5 s in walk.ts), so its code `no_answer` and its list of silent databases work as before. Rule 7 holds. |
| `NoAnswerError` and `PlatformTimeout` count as "database not available" | The engine does not ask `isDbUnavailable`. |
| `notify` with `heldBack` | Without it, the rows are the same as before. staff-read.ts does not pass it. |
| records, money, ads-signals | New exports, one wider parameter and type checks of tests. Nothing the engine calls behaves otherwise. |
| Restore: rule, swap, replay | See point 2: the engine's tables are not staged. Rules 2, 3 and 8 hold. |
| Archive, deletion, lost files | They name no table of the engine. |
| Migrations | None of part 43. |

I read the changes of the inbox, scheduling, the client app and the module registry by name only: the engine imports none of them.

**autobuild/kpi.json** (TAB3-R5). K1 to K6 are `main`'s figures; the track's are gone from the file. K1 says 167 of 167 tenant tables, and the merged tree has 168. So no figure for K1 to K6 was measured on what is to be released. The engine's own (KTB1 to KTB4, KTB6 to KTB9) are the track's.

No other document lost a line of either side, and no conflict mark is left.

## Findings

| Id | Severity | Where | Repair |
| --- | --- | --- | --- |
| TAB3-R4 | low | packages/db/src/platform-api.ts:520 (comment), packages/server/src/experiments/kinds.ts:15, packages/db/test/platform-api-in.test.ts | Say in the comment, and in the hand-over for kinds, that a call with a time limit is refused in an open transaction, and name the seven. Add a case to platform-api-in.test.ts that each is refused before anything is sent and that the transaction goes on. Better still, before the first kind: give `Reader.platform` a type without them. |
| TAB3-R5 | low | autobuild/kpi.json, K1 to K6 | Measure them on the merged tree before the release, K1 first: it must say 168 tenant tables. |

Nothing found that attacks code live in `main`, so there is no review-open-points-c.md.

## Tests to run

- packages/db/test/restore/rule.test.ts, packages/db/test/tenant-tables.test.ts
- packages/db/test/platform-api-in.test.ts, packages/db/test/registry/unanswered.test.ts, packages/db/test/door-marks.test.ts
- packages/server/test/isolation (whole folder)
- packages/server-admin/test/experiments, packages/server/test/experiments
- packages/server-admin/test/lifecycle, packages/server-admin/test/restore, packages/server-admin/test/export-delete
- then `pnpm verify` and K1 to K6 on the merged tree

Verdict: pass
