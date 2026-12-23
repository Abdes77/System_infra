# Plan review of track TS7C

The planning agent (opus, high) wrote the plan from `autobuild/SPEC.md` and `docs/design/part-31.md`. Three read-only critics (opus, high) reviewed it on 22 December 2026: architecture (A), step design (S), model, effort and cost (C): 42 findings, 17 of them MUST. Each was checked against the code first (`claude/final-build-ts6a` 9f7967a79, `claude/final-build-ts6b` 6a0b985fd, `claude/final-build-ts7a` b1de598a5, `autobuild/ab.mjs`). All hold; 40 are applied as asked, C3 is applied for TS7CS01 and rejected for the rest, C11 is applied in part.
The plan has 16 steps now: TS7CS05 became 05a and 05b, TS7CS09 became 09a and 09b. Findings name the steps by their new ids.

## A. Completeness and architecture

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| A1 | MUST | After `--resume` the after-commands write to the old primary | Applied, TS7CS09b: the state file records the opened side, `migratorEnv` holds environment pairs only, `standbyEnv` accepts a list without `main`; slow test with a manual target, `--resume`, epoch and pointer on B, unchanged on A |
| A2 | MUST | A new password of `erp_replicator` breaks the other pairs of the server | Applied, TS7CS07 rule 0: the working password of another pair on that server is reused, else refused; test: the first pair still streams after the second is made |
| A3 | MUST | One bad database stops the disaster switch of its region | Applied, TS7CS03 (`purpose`, `lost`, `switched` is no pair) and TS7CS09b (left out and named, only the platform's pair is fatal, planned stays strict); tests for each case |
| A4 | MUST | "An unreachable side is the lost one" can leave the registry on the old side | Applied, TS7CS09b: the side this run opened must answer and say `primary`, else stop with nothing written; exactly that case injected |
| A5 | MUST | The standby's `client` and `admin` credentials are never proven | Applied, TS7CS04 (`checkStandbyLogins`), TS7CS07 (stage `safe` before the standby is closed), TS7CS09b (planned preflight; logins and database id before the commit) |
| A6 | MUST | With the old region gone the two sides of the platform database are not handled | Applied, TS7CS03 (a table of five cases, 5 seconds, both asked at once), TS7CS05a and 05b (`switched` counts for environment pairs), TS7CS09b (commands with old and new variables); tests with a stopped cluster |
| A7 | MUST | TS7A's and TS6B's CI rules exclude each other in main | Applied: the chains agreed on an interim (`standby:migrate --all`, then `db:versions --gate`); TS7CS02 item 2 verifies what was merged, TS7CS05b replaces it from whatever it finds, check `ci` refuses the interim afterwards |
| A8 | SHOULD | The refetch covers a fenced old side, not a dead one | Applied, TS7CS09a: also after no answer, before a transaction, at most once every 5 seconds per database and role, repeated only when the URL changed |
| A9 | SHOULD | The way back needs roles no command gives, and the tests hide it | Applied, TS7CS06: both sides get the rights of both (departs from design 2.13, with its DECISIONS line); TS7CS09b runs a switch back on roles made only by `ensureStandbyRoles` |
| A10 | SHOULD | Missing worker values also pass in a planned switch | Applied, TS7CS08: a planned switch refuses unless `--no-workers` |
| A11 | SHOULD | The nightly copy after a switch is forgotten | Applied, TS7CS09b (line in the report, "has no nightly copy now"), TS7CS14 (RUNBOOK, both ways; the docs check asks for it) |
| A12 | SHOULD | `jobs:rebuild` after a switch is not proven | Applied, TS7CS09b (slow test) and TS7CS10 (part of reading 3 of KSB6): the pointer in `jobs.due` and the epoch on B |
| A13 | SHOULD | The id of a standby target is not defined | Applied, TS7CS05a: its primary's id, results keyed by id and side, no versions row; identity asserted on both sides |

## S. Step design

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| S1 | MUST | TS7CS08 may not touch switch.mjs, which it needs | Applied: out of `protect`, owned for four named spots; cases through `runSwitch` on the report text |
| S2 | MUST | Stop 2 is not held | Applied: pause before the last gate, copy, `replan` while paused (tried on a small run: it answers `paused`), push, resume, next; notes and plan note 4 |
| S3 | MUST | ts7c-checks.mjs is never compared, and its copy is dropped | Applied: item 9 of TS7CS02, the copy loop takes every file, `briefs` runs `node --check`, the reviewer looks for softened rules |
| S4 | MUST | The gate of TS7CS02 cannot fail on a wrong name | Applied: `briefs` looks up every path in "Read", checks and `protect` of each later step, and every script; tried on a tree with the files of all three needs (passes) and with a wrong path and a wrong script (fails) |
| S5 | MUST | TS7CS05 needs TS7CS04 | Applied: TS7CS05a depends on TS7CS04; note 7 corrected |
| S6 | MUST | Nothing reruns the slow suites after the security repairs | Applied: TS7CS12 runs the whole folders with `tools/db`, `tools/neon-mock` and the hosting tests, and the registry rehearsal; `migrate-all` and `hosts` in TS7CS13's strict run and in `suites` |
| S7 | SHOULD | The review record of tenancy.md is first checked too late | Applied: `frozen TS7CS03`, plain in the build phase, `--reviewed` once the review exists |
| S8 | SHOULD | `report` accepts a reviewer's code change without proof | Applied: it reads the pending diff; code needs `Verify: exit 0`, "only texts" passes for comment lines only (tried) |
| S9 | SHOULD | `rehearse:standby --gate` is in no gate | Applied to TS7CS10 and TS7CS09b |
| S10 | SHOULD | The KPI-row check passes on older rows | Applied: `suites` asks for rows of step TS7CS13 (KSB1 to KSB6, K1, K2, K4) |
| S11 | SHOULD | The cleanup with changed sides is untested where it is built | Applied: a `switched` case, both ways round, in TS7CS04's slow test; TS7CS09b may repair cleanup.mjs and setup.mjs |
| S12 | SHOULD | TS7CS09 is two steps | Applied: TS7CS09a (tenant route, needs TS7CS02 only), TS7CS09b (switch and swap) |
| S13 | SHOULD | TS7CS05 is too big | Applied: TS7CS05a (order, command), TS7CS05b (versions, CI) |
| S14 | SHOULD | The install check cannot fail | Applied: `pnpm install --frozen-lockfile` is a check of its own |

## C. Model, effort, cost

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| C1 | MUST | Section 13 is not on this branch, and the files here forbid Fable | Applied: ORCHESTRATOR_NOTES.md names branch and commit, quotes the rule and the 70 % rule, says what it replaces and what still holds, and how the usage is read |
| C2 | MUST | No gate protects the time-budget work | Applied: `suites` compares with main's list (every suite there, command, `minPassed`, `extras` unchanged; a lowered timeout only with a passing run of this step and 1.5 times its time); the caps are in a protected file and checked |
| C3 | MUST | Attempt 2 of a sonnet step stays on sonnet | TS7CS01 is opus/high now. Rejected for TS7CS08, 13 and 14: plan.json has no field for the model of a retry, ORCHESTRATOR.md forbids changing a printed model and ab.mjs is not edited. Attempt 2 runs at high effort with the failure explained, attempt 3 on opus, TS7CS08 has an opus review; 13 and 14 are no build steps. Building TS7CS08 on opus from the start would be dearer than section 13 gives. Written in the notes |
| C4 | MUST | TS7CS01 is on the database | Applied: opus, high |
| C5 | SHOULD | The Fable agent runs on the expensive agent type | Applied: `autobuild-reviewer`; the prompt begins by setting its rules 3, 4 and 6 aside |
| C6 | SHOULD | Fable's scope is wider than the table asks | Applied: migration order and what can stop a disaster switch are two questions for the reviewer of TS7CS11 (opus, high), with their files |
| C7 | SHOULD | Repairs never reach the required reviewer | Applied: stop 4, a second look at the diff only when it touched the isolation path; check `relook` in TS7CS13 fails while one is missing |
| C8 | SHOULD | The Fable fallback is not checked | Applied: `findings` and `relook` read `Model:` and ask for the FABLE_OWED line |
| C9 | SHOULD | No instruction for a failing acceptance suite | Applied: never `retry`, replan with a repair step |
| C10 | SHOULD | A commit of state.json voids hours of records | Applied: the last commit that changed anything outside `autobuild/` counts |
| C11 | SHOULD | Suites run more often than needed | Applied in part: the strict run is the measurement, the timeouts are set from it. The two `--log` runs stay beside it (one to three minutes each), because a suite's command writes no row and is what the acceptance must run |
| C12 | SHOULD | No candidates for making room | Applied: the list with timeout and seconds, read again in docs/acceptance/suites.json; TS7CS02 refreshes it |
| C13 | SHOULD | K1 runs about ten times | Applied: "the gate also runs it; you need not" in TS7CS09a, 09b, 11, 12; no check removed |
| C14 | SHOULD | TS7CS11's gate runs files twice, the wider run is the weaker check | Applied: `tests` takes folders, one run, nothing skipped, nothing empty |
| C15 | SHOULD | TS7CS14 and TS7CS02 read and run too much | Applied: TS7CS14 greps the reports and reads the spec's requirements; TS7CS02's builder leaves the tests and database commands to the gate |

## Checks side by side

Typecheck, lint and check run at the same time (`static`: 88 to 106 s instead of 166 s, measured). The test files, K1, K4 and the rehearsals run one after another: they start servers and measure times, and beside other load a reading or a deadline would not be reliable.

## Warnings of `ab.mjs validate`

"the last step should be kind accept": stays. `autobuild/CHAIN.md` puts the documents after the acceptance run, and TS7CS14 changes no code.

## Replan of 23 December 2026

TS6A (1d8fa6c3a) and TS7A (3e2d258fb) are finished and merged into this branch as their own heads; TS6B is still being built. So everything that needs only the first two is built before TS6B. TS7CS01 is done and unchanged. The plan has 17 steps: TS7CS02 became TS7CS02a and TS7CS02b (in the tables above "TS7CS02" means TS7CS02b, and the stops 2, 3 and 4 are now 3, 4 and 5).

**Order:** 01 · 02a, 03, 04, 08, 09a, 09b · hold for TS6B · 02b · 05a, 05b, 06, 07, 10, 11 · security review · 12, 13, 14.

**Each early step against the finished code** (read on the two commits and on a trial merge of them; every path and every existing name in the five briefs was looked up there):

| Step | Holds early? | What was changed |
| --- | --- | --- |
| TS7CS03 | yes, but for two seams | `registry-write.ts` is TS6B's (TS6BS06 moves the writes of `tools/db/databases.mjs` into it), so the standby rows and credentials get a file of their own, `packages/db/src/standby-registry.ts`. Resealing on `pnpm db:databases reseal` and the one opener for registry credentials wait for TS7CS02b. The sentence in tenancy §1.7 is written now: TS6A's is in the tree and TS6B protects that file |
| TS7CS04 | yes | `recordStandbyStatus` in `standby-registry.ts`; the fixture says how a registry database gets its own id without TS6B |
| TS7CS08 | yes | needs TS7A only; its case that lists the targets, and the planned switches over the whole list, are named |
| TS7CS09a | yes | the finished code has two callers of the predicate; for a single statement outside a transaction only errors of connecting may be repeated, because a connection that breaks later may have carried the statement |
| TS7CS09b | yes, added to the proposed group | the swap needs the tables of TS6A and the engine of TS7A. Three things needed TS6B and moved: a way back on roles made only by `ensureStandbyRoles` is proven in TS7CS10 (which first takes away what `pg-local.mjs` gives), `pnpm db:migrate --all` with a region down in TS7CS05a, `pnpm db:versions` in TS7CS05b |

**After TS6B, and why:** TS7CS05a (`migrationTargets`, `--all`), TS7CS05b (`versions.ts`, the CI interim), TS7CS06 (`hosts/`, `DATABASE_ROLES`), TS7CS07 (`create.ts`, `pnpm db:create`), TS7CS10 (makes its database with that command), TS7CS11 to TS7CS14 (the whole track).

**The first merge** touches the path of every tenant request, sign-in and the portal. TS7CS02a is its independent review (`TS7C-merge-1.md`, a verdict for each of 22 files, checked by `ts7c-checks.mjs merge`) and runs the tests of both tracks together. It stays a step of its own: no later step reads those files, and its repairs get a second reviewer. The merge of TS6B gets the same (`TS7C-merge-2.md`, 11 files), by an agent the orchestrator starts before `resume`, and TS7CS02b fails without it.

**Checks:** `ready` asks for the moment (`early`: TS6A, TS7A; `all`: TS6B too) and refuses to run without one; the lists of files are as before. New: `merge`. `docs` and `suites` compare with the last merge instead of main alone, because tracks now come in before they are in main; a line or a suite of main or of a merged track must still be there (tried on a small repository). No rule was softened, no minimum of tests lowered; the cases that moved out of TS7CS09b are named in TS7CS05a, TS7CS05b and TS7CS10.

## Corrections of 23 December, second

Main b97228fce holds TS6A, TS7A, TS9A, TS10A and more, and is merged into this branch between TS7CS09a and TS7CS09c. Read against it: the briefs from TS7CS09b on. The plan has 19 steps, two of them new.

| Subject | What was found in the code | What the plan does now |
| --- | --- | --- |
| Reporting copy after a switch (F3 of the second bundle) | `identities` of reporting.ts never expires, and a registry database moves without a restart; a lost primary's replica was never fenced and its "caught up" is judged by another cluster's log position. The switch knows none of the variables, and "keeps its value", the rule of `optionalVariables`, is the wrong default here | **New step TS7CS09c** (after 09a, before 09b, which depends on it; opus/high, opus/high review): the proof belongs to the address the database answered from and lasts 60 seconds; a new target field `copyVariables` clears the variables of the switched databases unless a new value is given. Both proposals of the chain session for the proof are taken, because a key alone misses a server exchanged behind one address, and an expiry alone leaves up to a minute of frozen reads. TS7CS09b passes the registered pairs and proves one read in a running process |
| Rest of TS7CS09b | Main changed nothing in the switch, `registry.ts`, `feed:reset`, `jobs:rebuild`; in the workers only a test seam. `forgetCredential` has a fourth parameter since TS7CS09a | Names corrected; `ready main` as its first check |
| Generated migrations (TS10A) | `standby:migrate` leaves the phase out on both sides and refuses `--generated` while `STANDBY_URLS` is set; four points were left open in autobuild/FINDINGS.md for TS10B. The hourly workflow never sees `STANDBY_URLS`, so it is not refused and would make tables on the primary alone. The phase knows the environment's databases only | Giving the workflow the secrets alone would only make it fail. **New step TS7CS05c** (after 05a, before 05b; opus/high, opus/high review) settles the order item by item, a ledger on each side, `standby:init` and the registry databases. TS7CS05a would have become too large: it leaves the phase out for a pair, as main does. TS10B must not settle the same points again |
| CI (TS7CS05b) | One secret name is allowed in the hourly workflow, 16 fixtures guard it | The four standby secrets in the step that runs the phase and nowhere else; two new rules with four fixtures; the command and its rule stay; no `expect.txt` changes. `ts7c-checks.mjs ci` checks the lines and that no fixture is gone |
| Whole track (TS7CS11) | Its list knew neither | A reporting read and a generated table after a switch (minimum 11 cases, was 9), KSB5 for the new values, both in the reviewer's questions |
| Documents (TS7CS14) | Five places of main give advice that is refused or stale now (step 7 of the switch, the proof "until the process restarts", `--driver vercel` in three commands) | Those lines alone may be corrected in place; `docs` allows them by pattern and fails while the old advice stands. Added: the watcher's restart, the `SWITCH_…_DISPATCH_…` values, the hourly workflow |
| ts7c-checks.mjs | | `ready main`; `ready all` asks for TS9A and TS10A too; reporting.ts must be read by the security review; the two new slow test files in the suite `standby-registry`. No rule removed. TS7CS06 stands in milestone M4 now |

## Added on 23 December 2026, evening

- TS7CS09d (new, before the hold for TS6B): TS7CS09b's report found that a silent lost region costs up to 15 s for each database, one after the other, against KSB2's 300 s.
- TS7CS10, 12 and 14 got the open points of the reviews of TS7CS04 to TS7CS09b; the security review itself is not told of them.
