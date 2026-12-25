# TS10S (staff side) against TS10B (jobs): do the halves fit?

Read on 24 December 2026: ts10s at `ceffda480`, ts10b at `7d32646e9`. **Everything below is read in the code and the briefs, not run.**

What exists: TS10S has the contract and `rules.ts`; the store and handlers are briefs (S04, S05). TS10B has `decide.ts`, `progress.ts`,
`mirror.ts` and the generated phase; the engine and the jobs `watch` and `run` are briefs (S20 to S27). So most mismatches are between
a brief and built code, and can be repaired before the code is written.

Short names: `S0n` = `ts10s/autobuild/steps/TS10SS0n.md`; `B2n` = `ts10b/autobuild/steps/TS10BS2n.md`; `rules` =
`ts10s/packages/server-admin/src/record-type-moves/rules.ts`; `contract` = `ts10s/packages/api-contract-admin/src/record-type-moves.ts`;
`decide` = `ts10b/packages/records/src/move/decide.ts`; `mirror` = `ts10b/packages/db/src/generated/mirror.ts`; `3300` = the platform migration
(the same in both). r1, r2 = `requested_at`; c1 = `cancel_requested_at`; t1 = `retry_requested_at`.

## Which stored value each request is compared with

| Request | TS10S writes (S04:71-80, clock of the platform database) | TS10B treats it as new when | Same clock? |
| --- | --- | --- | --- |
| prepare | `requested_at`, state `requested` | later than `progress.withdrawn.at` (decide:69) | yes after a cancel (`at` = c1, B24:51); after a refusal B26:81 does not say what `at` is; after a revert it is the operator run's `<now>` (B25:71) |
| cancel | `cancel_requested_at` | flagged: not earlier than r1 (decide:72); planned to ready, failed: later than `progress.answered.cancelAt` **only** (decide:202-207) | yes |
| retry | `retry_requested_at` | later than `progress.answered.retryAt` **only** (decide:226) | yes |
| confirm | `confirmed_at` | later than the placement's `ready_at` (decide:107) | **no**: `ready_at` is the tenant side's |

TS10B never compares with `updated_at` or `reported_at`, so `now()` in the report and `clock_timestamp()` in a request do not disturb each
other. Both sides of a cancel or retry comparison are cut to milliseconds (platform-api.ts:230), so an answered request is not seen as new.

## Mismatches, most serious first

### M1. An old cancel kills every later prepare, again and again (high)

- TS10S: `prepare` on a `cancelled` or `reverted` row changes no other column, so c1 stays (S04:74-76).
- TS10B: planning clears "`emptying`, `withdrawn` and the old answers" (B26:80-81). Then `hasWork` sees state `planned`, c1 set and no
  `answered.cancelAt`: a new cancel (decide:202-207; `WorkRequests`, 132-136, does not even carry `requestedAt`). `run` acts on "a new
  cancel" first (B27:63-64).
- Sequence: prepare r1, planned; cancel c1, `cancelled` with `withdrawn.at` = c1; prepare r2 > c1. The watch: r2 > c1, `planned`, answers
  cleared, run started. The run: c1 is "new", `cancelMove(c1)`, `cancelled`, `withdrawn.at` = c1. Next watch: r2 > c1, planned again. It goes
  round every ten minutes; if the phase makes the table in between, it is still cancelled.
- Keeping the answers is not enough. A cancel that was never answered does the same: (a) c1 accepted while the platform row said `ready`, but
  the type had just moved; later a revert, then prepare r2; (b) c1 taken back before a placement existed: the `withdraw` path sets only
  `withdrawn` (B26:81-82), not `answered`.
- Retry, same root: failed, retry t1, failed, cancel, prepare r2, failed again: t1 looks new and the type is retried without a click.
- The list: flips between `planned` and `cancelled`; staff never learn why.
- Repair: **TS10B**, before S26 and S27 are built. In `decide.ts` a cancel or retry counts only when it is later than its answer **and** not
  earlier than `requestedAt` (as `flagDecision` line 72 already does); `requestedAt` joins `WorkRequests`; the watch (B26:85) and the run
  (B27:64) use that one function; strike "and the old answers" from B26:80.
- Test: `decide.test.ts`, "work and no work, every state": `planned`, no answer, r = an hour ago, c = a day ago gives no work; the same for
  `failed` with an old retry. In `record-type-moves-run.test.ts`: cancel, prepare, watch and run three times: ends `created`, not `cancelled`.
  Today only TS10BS33a ("a cancel during the copy ends cancelled, and prepare starts it anew") would find it, after the whole engine is built.

### M2. A live request is shown as `cancelled`, and staff cannot take it back (high)

- TS10B: `progress.withdrawn` is removed "only when the type is planned anew" (B24:56-57); `wait` at the cap sets only `flagged` and
  `table_cap` (B26:81). The mirror shows a `flagged` placement with `withdrawn` as `cancelled` with the code of `withdrawn` (mirror:155-163).
- TS10S: `cancel` is refused in `cancelled` (rules:22).
- Sequence at the cap: prepare r1, refused `too_small` (or taken back); the type grows; the database is at its cap; prepare r2, row
  `requested`; watch: `wait`; report: `cancelled` with the old `too_small`. `table_cap` is never shown and the alert `record_type_move_capped`
  stays silent (B28a:65). Staff see a refusal; `cancel` answers `invalid_state`. When the cap is raised the type is planned all the same.
- Sequence in a tenant that is not `split`: prepare r1, cancel c1, `cancelled`; prepare r2: `flagDecision` answers `nothing` (decide:75), but
  the placement is reported at every run for seven days (B26:71-73, 90), so the row goes from `requested` back to `cancelled`. Months later the
  tenant becomes `split` and the type is planned.
- Short form (at most ten minutes): prepare while a cancelled type is still being emptied; each slice reports `cancelled` (B27:81).
- Repair: **TS10B**. `wait` clears `withdrawn` (needs M1's repair, else the old c1 withdraws it at once, B26:85). For a tenant that is not
  `split`, and while emptying: do not report a placement whose type has a live request newer than `withdrawn.at`.
- Test: `record-type-moves-watch.test.ts`: refused, then asked again at the cap: the platform row reads `flagged` with `table_cap`, and a
  cancel ends it; not split, asked again after a cancel: the row stays `requested` over two runs and a cancel makes it `cancelled`.

### M3. The list shows a confirmation the job does not accept (medium)

- TS10S: the item has `confirmedAt` and no `readyAt` (contract:26-52); `retry` and `prepare` leave `confirmed_at` (S04:71-76).
- TS10B: only a confirmation later than `ready_at` counts (decide:107), and `ready_at` is set anew each time (B21:62).
- Sequence: ready, confirm, three abandoned windows, `failed`; retry; ready again. The list: `ready`, "confirmed at ...". The job waits for a
  second click for ever (with `auto_switch` off, the default). The same after cancel and prepare.
- Repair: **TS10S**, S04: `retry` and `prepare` set `confirmed_at` and `confirmed_by` to null in the same statement. No other way leads to a
  new `ready_at`, and `mayOpenWindow` takes null. S04:97 ("only the columns named above changed") and one DECISIONS line follow.
- Test: `store.test.ts`: a `failed` row with `confirmed_at`, `retry`: null afterwards; `prepare` on `cancelled` the same. In TS10BS33a: ready,
  confirm, fail, retry, ready: the list has `confirmedAt` null and nothing switches until the next click.

### M4. A closed workspace takes requests nobody answers, and acts on them when it is opened again (medium)

- TS10S: a request looks at the state of the row alone, and the list joins only the tenant's name (S04:61, 71-76; contract:26-52).
- TS10B: no job runs for a closed tenant: `sweep_tenants` gives active ones only (0003_platform_api.sql, `sweep_tenants`; ts10s
  `packages/jobs/src/schedules.ts` `tenantsOf`), and `packages/jobs/src/run.ts:317` skips a closed one. The alerts skip it too (B28a:51).
- Sequence: type `ready`, tenant closed, staff click "Move now": 200 and an audit row. Nothing happens and the list does not say why. Weeks
  later the tenant is opened again and the old confirmation (still later than `ready_at`) opens the window, at any hour.
- Repair: **TS10S**: the write asks for an active tenant in its own `where` (`prepare`: an `insert ... select` from the active tenant), with a
  code of its own; or at least the item carries the tenant's status.
- Test: `store.test.ts`: four requests on a closed tenant change nothing; `prepare` of a new type leaves no row.
- A **deleted** tenant fits: rows go by `on delete cascade`, a late report writes nothing, `prepare` meets the foreign key (S04:82).

### M5. A tenant put back to the old layout keeps `planned` or `failed` for ever (medium, rare)

- TS10B: `db:storage revert` refuses only `created` to `reverting` (B25, "The other way back"), so `planned`, `failed` and a type flagged by
  its size stay. Afterwards the watch looks "only at requests to withdraw" (B26:67), the run has "no work" (B27:84), and `changeMove` refuses
  a tenant that is not `split` (TS10BS20:62-64).
- TS10S accepts `cancel` and `retry` there (rules:20-24).
- Sequence: type `failed`; operator runs `pnpm db:storage revert`; staff cancel: 200, audit row, no answer. The row stays `failed`, and its
  alert open. For a type flagged by size there is no r1, so decide:72 does not catch the cancel either.
- The same rule leaves a request in a tenant that is not `split` at `requested` with no reason (by design it waits); staff can cancel that one.
- Repair: **TS10B**: `cancelMove` works in any layout for `flagged`, `planned` and `failed` (it copies nothing), and the watch looks at every
  new cancel; or the storage revert refuses `planned` and `failed` too. TS10S's runbook (S08) says that `requested` without an error can mean
  "the workspace is not in the split layout yet".
- Test: `record-type-moves-watch.test.ts`: not split, placement `failed`, and one flagged by size: a cancel ends in `cancelled` on the platform row.

### M6. The error of the last move stays on the next one (medium)

- TS10B: planning anew clears three members of `progress` and not `last_error` (B26:79-81); only `retryMove` does (B24:61). The phase takes
  away its own codes alone (ts10b `packages/db/src/generated/apply.ts`, `clearSolved`, line 739).
- Sequence: `failed` with `value_not_castable`; cancel; the value is repaired; prepare. The row shows `planned`, `copying`, `ready`, `moved`,
  each with `value_not_castable` and the old record id, and `record_type_move_failed` is raised in all of them (B28a:54-55).
- S08:48 tells staff the old error stands "until the next report"; it stands longer.
- Repair: **TS10B**: `plan` sets `last_error` null in the same change (B26, point 2).
- Test: `record-type-moves-watch.test.ts`: failed, cancelled, asked again: after the watch the platform row has `last_error` null.

### M7. A cancel or retry that waits is not visible (low)

- The item has `requestedAt` and `confirmedAt`, not `cancelRequestedAt` or `retryRequestedAt` (contract:49-50; design 4.2, line 625, too).
- Sequence: A cancels in `copying`. For up to ten minutes the row is unchanged, so B cannot see it. In `failed`, A cancels and B retries
  afterwards: both get 200, and the cancel wins (B27:63-64). A cancel that comes too late (the window opened): 200, then `moved`, no word.
- Repair: **TS10S**: add the two times to the contract item, `MoveRow` and `moveItemOf`.
- Test: `rules.test.ts` and `store.test.ts`: after `cancel` the item has `cancelRequestedAt`.

### M8. Quiet hours with the same start and end mean "never" (low)

- TS10S allows `quietFrom` = `quietTo` (contract:67); TS10B then never switches (decide:90). Staff who set 0 and 0 for "all day" with
  `autoSwitch` on see it on, and types stay `ready`. No brief tells staff (S08:46-47, B36).
- Repair: **TS10S**: one sentence in the runbook of S08, or `settingsSet` refuses the pair while `autoSwitch` is on.
- Test: with the second repair, `procedures.test.ts`: that input is refused.

### M9. `ready_at` and `confirmed_at` come from different clocks (low)

- decide:107 compares them; the platform and a tenant database can be two servers. With the tenant's clock three seconds ahead, a click in
  the first seconds after `ready` is shown as confirmed and never acted on. The same for `withdrawn.at` after a refusal or a revert.
- Repair: **TS10B**: B26:81 says that `at` is the time of the request that is answered; a DECISIONS line on the seconds after `ready`.
- Test: `decide.test.ts` cannot show it; a case in TS10BS33a with `ready_at` set two seconds ahead.

## The cases

"Fits" means: read on both sides, an answer exists, and the list ends right.

| Case | TS10S | TS10B | Result; is the list true? |
| --- | --- | --- | --- |
| prepare, no row, large json type | S04:74 | decide:78-85, B26:77 | fits; planned within 10 minutes |
| prepare, unknown or no json type | S04:74 | decide:79; B26:81-83 | fits: `cancelled`, `unknown_type`; within the hour (B26:63), not ten minutes |
| prepare, too small | same | decide:80 | fits: `cancelled`, `too_small` |
| prepare on `cancelled` | rules:20 | decide:69; 202-207 | **M1**, **M2**, **M3**, **M6** |
| prepare on `reverted` | rules:20 | B25:71 | fits when no old cancel stands; else **M1** |
| prepare in any other state | refused, rules:20 | no request arrives | fits |
| prepare, tenant not `split` | S04:74 | decide:75 | waits as `requested`, no reason shown (**M5**); after an earlier cancel **M2** |
| cancel on `requested`, no placement | rules:22 | decide:72; B26:81-84; mirror:155-159 | fits, split or not: this is what S04:127-129 asks for |
| cancel on `flagged` (cap) | rules:22 | B26:85; decide:72 | fits; not `split` and flagged by size: **M5** |
| cancel on `planned`, `created`, `copying`, `ready`, `failed` | rules:22 | decide:153-159, 202; B24:48 | fits for the first cancel; not `split`: **M5** |
| cancel between two runs, tenant already `switching` or `moved` | accepted, the row still says `ready` | decide:221-230; B24:58 | does nothing; the list ends `moved`, true; the cancel stays for **M1**; **M7** |
| cancel on `switching`, `moved`, `cancelled`, `reverting`, `reverted` | refused, rules:22 | - | fits |
| cancel arrives between the watch's read and its write | accepted | next run: `answered` empty, c1 later than r1 | fits |
| retry on `failed` | rules:23 | decide:226; B24:61 | fits; an old retry after a new prepare: **M1** |
| retry in any other state | refused | - | fits; `planned` with an error of the phase is tried again by the phase each hour |
| confirm on `ready` | rules:21 | decide:107 | fits; **M3**, **M9** |
| confirm, window abandoned | - | B22: "a confirmation stays valid for the next try" | fits |
| confirm on a stale `ready` (tenant `failed`) | accepted | decide:226 | not acted on; after a retry **M3** |
| a report beside a request | request columns apart, S04:77-80 | 3300, `on conflict` names no request column; mirror:174-187 | fits |
| `auto_switch`, 22 to 4 across midnight | contract:67-73 | decide:89-92 | fits |
| `auto_switch`, time zone | UTC in 3300 and the design | decide:98, 217 (`getUTCHours`) | fits; the staff page has to say UTC (spec Q33.25) |
| `auto_switch`, start = end | allowed | decide:90, never | **M8** |
| `auto_switch` and a cancel in the same run | - | B27:63-64, cancel first | fits |
| cap reached before planning | S04 stores the cap | decide:84; phase: apply.ts:931-934 | fits as `flagged`, `table_cap`; after an earlier refusal **M2** |
| cap reached when the table is made | - | apply.ts:932 | fits: `planned`, `table_cap`, `ddlPending`; tried again each hour |
| cap lowered below the number of tables | allowed | `tables >= cap`; a kept table passes | fits |
| `last_error` shape | rules:103-127 | mirror:28, 66-77; 3300 checks the same pattern | fits; every code of TS10B passes; a value of another shape becomes null, not text |
| old error after a new prepare | S08:48 | B26:79-81 | **M6** |
| two prepares at once | one wins, S04:100 | one r1 | fits |
| two confirms, two cancels, two retries | both succeed, S05:79 | one column, the later time | fits; a second retry that lands after the first was read counts as one more retry after the next failure |
| cancel and confirm | both succeed in `ready` | cancel first | fits; **M7** |
| cancel, then retry | both succeed in `failed` | cancel first | cancel wins over the later click; **M7** |
| closed tenant | accepted | no job runs | **M4** |
| deleted tenant | foreign key, S04:82 | 3300: cascade; a report writes nothing | fits |
| tenant moving to another database | requests are on the platform and wait | B27:88 waits 60 s; answers move with the placement | fits; the list shows the last state. B26 does not say what the watch does on `TenantMovingError`: one line there. I found no tool that moves a tenant in either tree |
| `clock_timestamp()` | S04:77-80 | decide:29-35 | fits and is needed |

## Order of repair

M1, M2, M5, M6 change the briefs of TS10BS26 and TS10BS27 and, for M1, the finished `decide.ts`: best before TS10BS24 is issued. M3, M4 and M7
change TS10SS04 (M7 also the contract of TS10SS02) and are cheapest before the store is built. M3 and M7 differ from design 4.2 as written, M4 adds
a refusal to it: each needs its line in DECISIONS.
