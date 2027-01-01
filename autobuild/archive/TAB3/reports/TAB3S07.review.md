# TAB3S07 review: the guard (TAB3S02a to S06b and S07)

Model: fable
Own fault: in packages/server/src/experiments/guard-run.ts the check of a drawn version asked `heldTo(test, 'a')` instead of `heldTo(test, what)`, so every challenger was treated as the version in use and passed a staff limit without a value. 19 cases failed: `TAB3 attack 6` (14 cases), `TAB3 attack 10` (3 cases) and story GS18 in both homes. Taken back; `git diff` of that file is empty.
Verify: exit 0 in 1657 s

The independent review of the guard by point 3 of `autobuild/COORDINATION.md` section 13. I did not see the work. First pass: design 5.1, 5.5, 5.7 and the product code as it is; second pass: the briefs, Q43.301 to Q43.307, the deviations of every report, and tests only where a question was open.

No finding is high. One medium fault is repaired with a case that failed before. Three conditions of rules that stood outside `packages/experiment-rules` are moved there or ask the rule now. Five low findings stay open and are named for later steps.

## What I changed

1. **Medium, repaired.** A save of the staff's list held what is in use only to the acts the kind lists in `acts`. The act `use` is asked of every kind (the gates add it themselves), so a kind with `acts: ['charge']` let staff save a floor above the version in use, and every ask for `use` then ended at `none`. Design 5.1 calls that impossible by construction. No real kind exists yet, so nothing was reached.
   Repair: `broken` in packages/server-admin/src/experiments/policy.ts asks every act that a limit of the kind names, beside the kind's own. An act no limit names stays as it was (six cases of policy.test.ts pin that).
   Case: `TAB3 attack 17` in packages/server-admin/test/experiments/guard-attacks.test.ts. Without the repair it fails with "it was not refused".
2. **MUST (TAB3-common.md, a rule outside the package), repaired, no answer changes for a test as the types allow it.**
   - packages/server/src/experiments/gates.ts, `versionRefusal`: `key === 'a' ? 'skip' : { waived }` was a second copy of `heldTo`. It asks `heldTo` now.
   - packages/server-admin/src/experiments/policy.ts, `versionsInUse`: "`a`, or the winner while it is watched" was a second copy of the same condition. It asks `heldTo` now.
   - gates.ts, `isOfAi`: for whom the engine's two limits hold stood only there. It is the rule `engineLimitsHold` in packages/experiment-rules/src/policy.ts now, exported in index.ts, with three cases in test/policy.test.ts (the table of 16, a kind that watches itself, anything unreadable by fast-check) and its name in test/surface.test.ts. An origin nobody knows is now held to the two limits.
   - After it: `node tools/kpi/experiment-rules.mjs --only KTB6 --gate` exit 0 (0 of 100,000 broken) and `--plant all --gate` exit 0 (24 of 24 found).
3. Two lines `TAB3S07 (review)` at the end of docs/DECISIONS.md. KTB 6 added its reading to autobuild/kpi.json and docs/KPI_LOG.md.

Changed files: packages/experiment-rules/src/{policy,index}.ts, packages/experiment-rules/test/{policy,surface}.test.ts, packages/server/src/experiments/gates.ts, packages/server-admin/src/experiments/policy.ts, packages/server-admin/test/experiments/guard-attacks.test.ts, docs/DECISIONS.md, docs/KPI_LOG.md, autobuild/kpi.json. No migration, no frozen file, no existing case of a test.

## Open findings (all low)

- **A key `automation:…` registered with another family.** `modeKeyOf` takes the family from the prefix, registered or not, so that a process that does not know the kind answers the same; packages/server/test/experiments/policy.test.ts pins it ("an automation, registered or not, is of the family automation"). `defineTestKind` does not refuse the mismatch, so such a kind would have `ai_applies` by default once its list is complete. No such kind exists. The refusal belongs in `defineTestKind`, and needs that pinned case's kind changed, which this step may not do.
- **10 seconds twice.** A reading is kept for 10 seconds (`KEPT_MS`) and is stale after 10 seconds (`MAX_READ_AGE_MS`). An ask that begins just under 10 seconds and takes longer than what is left ends `paused`: the unit of a challenger gets `a` for that one act. `TAB3 attack 16` pins it as wanted. The share of asks is about the length of an ask divided by 10 seconds. No limit is passed. Reading again a moment before the rules call it stale would end it, and changes what "10 seconds" means in kept.ts and its tests.
- **`experiment_touch` without a tenant** (4323) does not refuse a test id the index holds for a tenant, or a tenant's own id. A lying caller of the client role can put a platform count under a tenant's test; that tenant's count for the same row and day then answers `TEST_TAKEN`. The tenant's drop is committed before its count, so the brake holds (`TAB3 attack 8`), and `reportTouch` refuses it in TypeScript. Only a count is lost, so I wrote no migration.
- **A late note.** Without `fresh`, a draw that runs past its time ends the ask at `a`, `paused`, uncounted, while the unit's row may still be written with a challenger. From the next ask on the unit has that version. No limit is passed and no dropped version is given.
- **Two conditions stay outside the package, on purpose:** `limitsOf` in packages/server/src/experiments/policy.ts (which codes a kind's list has: none of the engine for a kind that watches itself), and "a version the test does not have is only counted" in touch.ts (`effectOn`) and in 4323, which is a look at the data before `touchEffect` is asked and is compared by touch-parity.test.ts. `isConfirmed` and `isInUse` of gates.ts compare what the caller saw with what is there; the brief of TAB3S04 puts them in the gate.

The builder's open findings 5, 6 and 9 stand as rated. Finding 5 (a list that stops the old version `a` of a tenant while the winner is watched) is a decision about the rules: after the recheck the units of `a`, one in ten, get nothing for the rest of the 14 days. I agree it is not this step's to change.

## First pass: which line holds each of the eight rules

1. No act passes a limit: `chooseVersion` asks `input.check(key)` for whatever line chose (packages/experiment-rules/src/guard.ts 52); the check is `checkFacts` with `heldTo` (guard-run.ts 229); at the start gates.ts 137; an act no limit names is refused (limits.ts 119).
2. Dropped, returned, unchecked: guard.ts 42 (dropped), 34 (return wanted), 35 with 24 (the test's `limitsRev` must be the list's); the drop itself is 4323 lines 159 to 198 and `dropMove`.
3. One version per unit: the stored row wins (`experiment_unit_note` of 4304, step 1; tenant-units.ts 104, `on conflict do nothing`, then `stored`).
4. Only staff apply in *show staff first* or with an incomplete list: `modeInForce` (rules policy.ts 34) and `applyRefusal` (232). Nothing applies before TAB3S08a.
5. A test writes no limit, mode, goal or version: the one writer is packages/server-admin/src/experiments/policy.ts; the client role has no right on the tables (4320, 142 to 144 for what staff keep); after the start moves.ts sets only `droppedAt` and `dropCode` on a version and `limitsRev` by the recheck.
6. Two processes: the row is locked and written with `rev = $2` (store.ts 79) or `rev = $3` (tenant-store.ts 89).
7. What is in use goes on: limits.ts 98 (`'skip'`), `heldTo`, and guard-run.ts 146 and 149 (a list that was read holds, anything unread pauses).
8. After an undo: no code of these steps. `hasApply` in store.ts answers false until TAB3S08a.

## The questions of the brief

**Rules outside the package, SQL against TypeScript.** Found and repaired as above. 4323 says `touchEffect` a second time; I compared them line by line: state, watcher, `a`, a version the test has, the winner while watching, a return that is wanted already, a version dropped before, `waits` taken as `running`. They agree, and touch-parity.test.ts compares them.

**guard-run.ts.** Four rounds are enough in every order I could build: draw, the drawn version's facts, the facts of `a`, the answer; a failed load pauses and costs no round more. A check is kept under the version it was made for and never asked for another. After a report the rules are asked again with the time as it is then, with the same draw and the same checks. A draw made and not answered: only the late note above.

**The transaction of the start.** Locked: the subject (advisory), the test's row, in a tenant the starts of the AI, then the rows of the list in the order of their keys: the one order of TAB3-common.md, never back up. At `read committed` the one that waited sees what the other committed: a start that waited for a save reads the new list, a save that waited for a start reads the open test. The tenant's start locks nothing on the platform and reads the list now; a save in between leaves the test one revision behind, which pauses it until the recheck (`TAB3 attack 1`, the tenant's case, proves it). Inside a platform transaction everything goes over `tx`: `readerOn(tx)` for `current`, `facts`, `amounts`, `currencies`, and `platformApiIn(tx)` for the switch and the list; `withConfirmation` too. `policyOf`, `armFor`, `tenantArmFor` and `reportTouch` have no caller inside a transaction. No change opens inside a change.

**Visitor and person at the same moment.** Still harmless for the guard: two rows that both count, the person with a draw of its own. In that race the person can get another version than the visitor saw. No limit is passed and no dropped version is given.

**The three functions.** `security definer`, `search_path = pg_catalog, platform, pg_temp`, every type qualified, granted by name, `public` revoked. Nulls: a null kind, code, version or `never` is `INVALID_TOUCH`; a null test counts under the tenant or the nil uuid. Lengths: kind and code at most 80, checked before anything is written. At worst a caller of the client role brings back the version in use of any platform test (stated in the function, the contract and CF-8), inflates counts, which can blunt the rule that takes a version out for being refused far more often than `a` while each act is still refused, and adds rows without end. Adding `experiment_policy`, `experiment_touch_counts` and `experiment_touch` to the frozen list is right: all three are called by the tenant's process and admitted under CF-8. The rows of the table in `docs/contracts/tenancy.md` §3 say what the functions do; I read them against 4321 and 4323. The frozen files TAB3S02a and TAB3S02c changed, each with its record line: `packages/db/test/contract/platform-api.test.ts` and `docs/contracts/tenancy.md`.

**Every way a challenger is given.**

| Way | A missing member | A thrown error | A late read |
| --- | --- | --- | --- |
| `armFor`, drawn | `off`, `returnWanted`, `takesPart` are asked as `=== false` or `=== true`; a `limitsRev` that is no count pauses | `none`, `paused` | `a`, `paused`; with `fresh` `none` |
| `armFor`, nobody known, winner watched | a winner that is no key gives `a` | `none` | `a` |
| `tenantArmFor` | as `armFor` | as `armFor` | as `armFor` |
| `tenantArmsFor` and `pageArm` | a `validUntil` that cannot be read is over | `allowed` empty | `validUntil` is now, the page asks again |
| `startGate` | facts that are missing refuse | nothing starts | the list is read under its lock, in a tenant now |
| `stageGate` | as the start | nothing is written | as the start |

**`modeKeyOf` (TAB3S03c).** Right. `ai_applies` comes out in three ways: the mode stored for the end of the chain, the mode stored for its family, or the default of the family automation. The first two are words of staff, written only by `setMode`, which refuses every origin but staff. All three need the kind's own list complete, which needs a confirmation by staff. An end that is not registered and no automation takes its stored mode alone, never a family or a default. docs/DECISIONS.md still holds the old sentence in the TAB3S03b line; the TAB3S03c line right after it says it replaces that half. The file takes new lines only, so it stands.

**GS12 in a tenant.** The story still proves its title: codes without a value are waived, and a code that got a value is not. It does not prove a limit per currency in a tenant, which no kind can have. The home renames `floor_each.EUR` to `floor_each:EUR` on the way out; the `waived` it shows is the row's.

**The two cases of gates.test.ts.** They tested the back door `passGatesForTests`, which the brief removed. What they proved is proved more strongly now: the gates answer the same outside a software test and export three names, and `git grep passGatesForTests` finds nothing. Not weakened. In TAB1's store.test.ts no case and no assertion went.

## One section per step

- **TAB3S02a (tables, the two read functions): passes.** Deviations judged: the tenant-deletion case stands where `deleteTenant` can be imported; the row CF-8 names the functions. Rights and checks as Q43.301 says.
- **TAB3S02c (the touch): passes.** One low finding (a count under a false owner, above). Stage numbers, the clock after the locks and the lock order are right.
- **TAB3S03a (rules): passes.** No deviation.
- **TAB3S03b (policy in every process): passes.** One low finding (the prefix `automation:`).
- **TAB3S03c (the staff's list and modes): passes after repair 1.** The change of `modeKeyOf` is right. Locks in the order of the keys; a save reads tests before what is in use.
- **TAB3S04 (the gates): passes after repair 2.** Lock order, compare-and-set on `rev`, the AI's count under the lock, origin `ai` after a rewrite or a start by the AI: all hold.
- **TAB3S05 (touches in both homes, recheck): passes.** `recheckEffect` in the package is right. The recheck lists tests before it reads the list and writes only on the `rev` it read.
- **TAB3S06a (`armFor`): passes.** The split of the 1.5 seconds is right: without it a draw that hangs ends at `none`.
- **TAB3S06b (`tenantArmFor`, `tenantArmsFor`): passes.** `newUnitsUntil` is needed. A page and the server differ for a tenant without the feature until the tick closes the test; decided and recorded.
- **TAB3S07 (attacks and repairs): passes.** The four repairs are right and each case fails without its repair as the report says for the one I tried (attack 17 is mine). `Confirm.amounts` is optional, so finding 1 is closed only for callers that send them; the brief of TAB3S10a demands them now. The cases are honest: real rows, real locks, both orders.

## Checks run

- `node autobuild/steps/tab3-checks.mjs attacks 1 12 …/guard-attacks.test.ts`: attacks 1 to 12 each have a passed case
- `told platform list,start,arm,touch`: 33 stories passed; `told tenant start,arm,touch`: 23 stories passed
- `pnpm test packages/experiment-rules packages/db packages/server/test/experiments packages/server-admin/test/experiments`: 159 files, 4,556 tests passed
- KTB 6 gate and its 24 planted faults: exit 0 each
- typecheck, lint, check: exit 0 each
- one full verify after the last change: `bash autobuild/steps/tab3-verify.sh start TAB3S07.review`, exit 0 in 1657 s, 1,664 files, 64,372 tests

Not done: I did not plant the builder's ten faults again, and I read the frozen stories only where a deviation named one.

Rule 14 and reviewer rule 7: nothing generic, no new package, no copied file; THIRD_PARTY.md is unchanged.

## Plan changes needed

- TAB3S16: ARCHITECTURE and HOWTO name `engineLimitsHold` among the rules, and that a save of a list asks every act a limit names.
- TAB3S09a or S09b (the watch): decide the builder's finding 5. My suggestion: a watched test whose `a` breaks the list ends with the winner kept, so that nobody is left with nothing.
- TAB3S14 (the whole review): the two low findings on `automation:` keys and on the 10 seconds, if the owner of kinds (TAB5, TAB6, part 44) or of kept.ts takes them.
- The kinds of TAB5 and TAB6: a key that begins `automation:` is of the family automation whatever `family` says.
