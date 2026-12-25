# Review of the T12H plan (24 and 25 December 2026)

The newest round stands first; where it changed an earlier answer, the newer one counts. Rounds 1 and 2 speak of S02 as one step: it is S02a and S02b now.

# Round 4

A second critic (G) read S02a to S04b, S07a and S16a against the code; three facts came from the build of S01. The planner checked G1 to G10 in the code: each held, all are applied. The plan has 27 steps.

**New steps,** each with its own gate, and in the lists of green GitHub runs: **S01b** (tables and functions, out of S02a), **S04c** (claims per database), **S15b** (start check, out of S16a), **S15c** (standby). S01's brief is unchanged; its "S02" means S01b, S02a and S02b.

| Point | Result |
| --- | --- |
| G1 The flip takes `meta` from `erp_admin` where platform and tenant share a database | Applied as proposed: it keeps the bookkeeping schema there; flip, `--check`, start check and KS6 leave it out there only. S16b's KS6 text names the schemas counted, `tenant`, `tenant_fn` and `lifecycle` always (S02a, S02b, S15b, S16b) |
| G2 One slot for all databases, taken by a host that reaches only some | Applied (S04c): claims per id for isolation check, the two rules that read tenant databases, archive runs, page walks (health, experiments); alerts reconciled only for the claimed id. Platform-only work keeps its one claim. "Nobody reaches this database" is its own alert, from the platform's rows (S04b). Added: `partsTick` ran in the cron route only; the worker runs it too |
| G3 A run that stops before the pass leaves `erp_ops` with less | Applied: equalised in each file's transaction, the pass is all or nothing, the reach says `admin`, `incomplete` while anything differs (S02a, S03) |
| G4 `alter policy` against running writes: deadlock, queue | Applied: tables locked first in one `nowait` statement, retried as a whole (S02a, S02b) |
| G5 A staff job of an `off` database uses up its attempts | Applied: not fetched, no heartbeat there, `again` like `TenantBusyError` (S03) |
| G6 A standby made after the flip is in state A | Applied: both sides read, `standby:init` and a planned switch refuse, a disaster switch goes on and says so (S15c) |
| G7 "Leaves the ticks to the other host" cannot be decided well | The rule is gone: with claims per database nobody has to step back. Round 3's row S04b below counts no longer |
| G8 Waiting for the lock inside a statement | Applied: `pg_try_advisory_xact_lock` in a loop, before `lock_timeout`; no counted retry (S02a) |
| G9 A host without `OPS_*` blocks the revoke for good, unnamed | Applied: the order stands in S16a, S17 and S19; refusal and `--dry-run` name the host, from what each look keeps in `platform.job_cursors` (S04b). No new column |
| G10 An `OPS_*` address of another database; a kept `off` | Applied: a pool that says it is another database is never used, `off` is never kept (S03). In state A the answer is `admin` with that reason, not `off`, so a wrong address stops no work that ran before |
| S01-1 The creator of a role stays its admin-only member | Applied: a membership in `erp_ops` counts with inherit or set; the creator's admin-only one is named; one of `erp_admin` is refused in every kind. S02b and S16a call S01's function; cases for both kinds. S17: make the role with SQL, not in a console |
| S01-2 `targets.json` leaves `OPS_*` at the old primary | Applied: S15c, with tests. None given: a planned switch refuses unless told that the host has none; a disaster switch goes on and names them |
| S01-3 `tenancy.md` section 9 lacks `ops` | Applied: S02a, in its record line |

# Round 3

One critic (E) read S01 to S03 and S16a against the code; the planner then read S04a to S12 for the same five kinds of fault. The plan has 23 steps: S02 became S02a (record, rights in state A, the one lock) and S02b (state B, flip, way back). S01 was already being built and its brief is unchanged; where it says "S02", S02a and S02b are meant.

## The ten points

Each was checked in the code at the paths it names, and each held. All are applied; two in another form.

| Point | Result |
| --- | --- |
| E1 Rights through a membership survive the flip (MUST) | Applied. The flip refuses an `erp_admin` that is not plain, reads its effective rights again before it commits (S02b); `tenant-privilege`, `--check` and KS6 measure effective rights (S02a, S16a, S16b) |
| E2 The reach cannot use `assertSafeDbRole` (MUST) | Applied: `unsafeRoleReason` on the pool about to be used (S03) |
| E3 Several writers, no common lock (MUST) | Applied: fixed lock `erp:staff-reach` and the record row `for update` (S02a). Added: each migration file takes it too, and the flip also takes the runner's lock; otherwise a table made by a file or the generated phase that commits just after the flip keeps the default rights of `erp_admin` |
| E4 A failed run undoes a narrowing (MUST) | Applied: the list changes inside each file's transaction; rights are given again only to a role with another oid (S02b); no `erp:no-transaction` file may name a role (S05) |
| E5 `1230` comes too late on a fresh database (MUST) | Applied: `tenant/0000_staff_reach.sql`, `staff_reach.staff_role()`. A migrated database gets it late, by the runner's own rule; the file needs nothing of a later one |
| E6 A database drops out of probe and parts (SHOULD) | Applied, as one function `staffDatabaseIds` for every background list (S03) |
| E7 `--generated` never reaches `migrateDatabase` (SHOULD) | Applied: the pass also runs at the end of the generated phase and of the replay; the way back reads the catalog, not the stored list (S02a, S02b) |
| E8 Schemas and policies listed by hand (SHOULD) | Applied: read from the catalog (S02a) |
| E9 Three instructions of S03 (SHOULD) | Applied |
| E10 The state report cannot know its tenant (SHOULD) | Applied in another form. The critic's rule would let a client's lower version replace a client's higher one, which breaks two reports out of order. Here a client report replaces only a lower version, a staff report always replaces, and the health refresh reports every 15 minutes, so a wrong report of an active tenant does not last (S02a, S06; S14's case follows) |

## The same faults in S04a to S12

| Step | Found | Now |
| --- | --- | --- |
| S04a | An operation of a database that is `off` stands at the head of the queue and stops the others, because one pass claims one row | The claim leaves it out; the summary names it |
| S04b | A staff API without `OPS_*` beside a worker with them (the aim of the track) takes the leases and hour slots of the ticks and does nothing with them; the reach alert opens and closes in turn | It leaves the ticks to the other host; the alert is decided by the platform's rows |
| S04b | An address that leads to another database writes evidence for the wrong one | Evidence only when the database says it is this id |
| S06 | A crash between an upgrade and its report, or a database the online step cannot open, leaves an old or missing row without a word | Health refresh reports too; the step names what it left out |
| S07a, S09, S10 | `background_off` asked this process's reach: with `OPS_*` on the worker only, every staff task, export and deletion would be refused in state B. The question would also have broken S12's guard | `backgroundRuns`: this process or any host in the last 10 minutes; asked outside the request's scope. A runner takes only what its host reaches |
| S07b | Nothing said what holds when the pass dies between the tenant's change and the failure row | It stays open, the repeat closes it; a case |
| S09, S13 | "Written once" rested on a cursor in the other database | The row is looked up in the tenant's own log in the same transaction, as the restore already does; the restore's entry is written under the run's lease |
| S10 | A tenant whose rollback expired could be missing in the answer | One entry for every tenant |
| S12 | The recorder could not tell a request from the pass it started | By the async scope |
| S05, S08, S11 | S05: rule for files without a transaction. S08: one log row for a link, no task for a deleted tenant. S11: nothing | Applied |

S17's end-to-end run with the staff worker now has no `OPS_*` in the staff API.

## The verify on GitHub

S18 takes `verify` from GitHub: the report has run id and commit, and the gate compares both with `autobuild/GITHUB_VERIFY.md` and the commit of T12HS17. `verify` is gone from its `accept:run`, from the local record check and from the time-miss form; K1, K2 and K4 stay local, and a red suite is never written as passed. S15 no longer asks for a local `pnpm verify`; S19 quotes GitHub's run.

# Round 2

Two critics: R (the reach of the role) and T (step design). The coordinator dropped the revoke that followed by itself from a heartbeat and set in its place a record, an operator's command, a way back and a lasting signal. The plan has 22 steps: S16 became S16a and S16b.

| Finding | Result |
| --- | --- |
| R1 A login role can forge the state (MUST) | Applied. The state is `staff_reach.record`, written by the migrator only; a planted default privilege decides nothing and is reported (S02, S16b's KS6) |
| R2 A re-made role loses its rights; a missing role stops the migrate (MUST) | Applied. In B the record holds the full list and gives it again; a missing role stops before the first pending file with one sentence, in A never (S02) |
| R3 Nothing says that `erp_admin` keeps everything (MUST) | Applied. The alert stays open while a database is in state A, critical after 48 hours (S04b). One change: `/api/health` answers without a sign-in, so it gives counts per state, and the cron answer, which needs the secret, gives the state of each database |
| R4 Two hosts, races, forging by the client role (MUST) | Applied. `platform.staff_reach_use`, one row per database and role, role from `session_user`, nothing for `erp_client`; fixed numbers 75 minutes and 24 hours. The question of a null build is gone: the command only prints the live workers with their builds |
| R5 A database nobody visits (MUST) | Its old form is gone with the automatic flip; what remains is applied: each pass looks at each database at most once a minute (S04b) |
| R6 A new hosted database flips too early (SHOULD) | Gone: no hosted database flips in a migrate run. HOWTO "Register a database" gets the `ops` credential and the command (S19) |
| R7 The runner call goes to a wrong address (SHOULD) | Applied (S07a) |
| R8 A primary flips without its standby (SHOULD) | Gone in its old form; the command does both sides or refuses (S16a) |
| R9 The way back is undone (SHOULD) | Applied: `--give-back` (S02, S16a). No hold is needed, because nothing flips by itself |
| R10 A refusal outlives its cause (SHOULD) | Applied (S16a) |
| R11 A role that is not plain stays granted (SHOULD) | Applied: `--check` exits 1, in B the migrate too; a login role that is a member of `erp_ops` is refused (S01, S02) |
| R12 The documents report the goal as reached (SHOULD) | Applied: the `KS6:` line, the hosted state in three documents, finding T12H-F6 (S18, S19) |
| T1 The state B run cannot be made (MUST) | Applied: `OPS_REACH_GATE=open` (S02), used by S15 on the normal targets, which are rebuilt afterwards |
| T2 Old scratch templates (MUST) | Applied: the hash covers `ops-reach.ts`, its imports and the gate (S02) |
| T3 Tests of state A break (MUST) | Applied: `scratchInState` (S02), required by the working notes of every brief |
| T4 Edits of applied files pass in S17 (MUST) | Applied, base is the commit of S16b |
| T5 `grants.test.ts` turns red (MUST) | Applied (S01, S02) |
| T6 K4 does not prove the flip (MUST) | Applied: all ten targets; the rehearsal throws unless it is in state B and the gate looks for its line (S16b) |
| T7 S16 is too large (SHOULD) | Applied: S16a is the command, its evidence and the start check; S16b turns the local targets |
| T8 Deletions after the verify (SHOULD) | Gone with the local log: GitHub verifies the commit itself |
| T9 Is `verify` green on the base (SHOULD) | Answered: not on this container (KINB9), so GitHub decides |
| T10 The fixed list breaks on a merge (SHOULD) | Applied (S05) |
| T11 Gaps in "Owns" and gates (SHOULD) | Applied (S07b, S09, S11, S13, S15) |
| T12 S02 reads a design that contradicts it (SHOULD) | Applied |

"Every role may learn the state" is met for `erp_admin`, `erp_ops` and the migrator, the three that need it. `erp_client` gets no right on `staff_reach.state()`: the frozen `client-role.test.ts` pins its rights, and nothing in the client app would call it.

# Round 1

Three critics read the plan of 19 steps against the code: A (architecture), S (steps), C (models, effort, cost). Their claims were
checked in the code at `b069e2035`; every claim checked held. S04 and S07 were split into `a` and `b`,
the other numbers stayed. "Applied" names the step that carries it.

## A: architecture

| Finding | Result |
| --- | --- |
| A1 No migration needs the role; two states (MUST) | Applied, changed in round 2: the state is a record, the revoke a command. `tenant/1231`, the mirror function and the migrator's rewriting of `erp_admin` are gone |
| A2 Tasks would be refused on the hosted app (MUST) | Applied. S07a: the request starts one runner pass; no task is refused for an old heartbeat; `no-worker.test.ts` has no worker and no scheduled cron. Added: the call goes to the configured admin address, never the request's `Host` header, because it carries `CRON_SECRET` |
| A3 Frozen tests locked against S16 (MUST) | Applied with S2 |
| A4 A queue on a queue (MUST) | Applied. No kind `lifecycle.operation`; operations and restore runs keep their queues (S09); the DECISIONS line of the table names the rejection of design 2.29 (S07a) |
| A5 The revoke meets old staff code (MUST if 1231 stays) | Falls away with A1. The case it asked for (old admin code with an open deletion and rollout) is kept in S17's `release-order.test.ts` |
| A6 `erp_admin` cannot read whether 1231 ran (MUST) | Applied, changed in round 2: it reads `staff_reach.state()` |
| A7 Joining an open task without the staff member (MUST) | Applied. S07a, with a case of two staff members |
| A8 A queued task can be edited (SHOULD) | Applied. S07a: rights by column, comparison with the append-only `staff_audit` row; `forged.test.ts`; S17 names each expected result; S19 states that a forged insert stays possible |
| A9 Logged tenant against touched tenant (SHOULD) | Applied. S07a: `tenantOf` of each kind, refused before the log row; S07b's `kinds.test.ts` has a row for each kind; `rollouts.rollback` becomes one task per tenant (S10) |
| A10 An export without its log row (SHOULD) | Applied. S09 point 3 and the case where the lifecycle tick takes the first slice |
| A11 Plain role (SHOULD) | Applied. S01 `plainRoleProblem`, used again by S02 |

## S: steps

| Finding | Result |
| --- | --- |
| S1 S02 cannot pass its own gate (MUST) | Applied, and not moot: 1202 grants nothing now, but the first run of the reconcile step changes the grantees, and that is still S02. It opens exactly `platform-api.test.ts`, `tenancy.md` and `contract-frozen.json`, with one record line for each of the first two |
| S2 The revoke breaks frozen tests (MUST) | Applied. S16b opens the eight test files and `tenancy.md`, each by name; the other files of those folders stay protected, also in every other step, `packages/permissions/test/contract` included |
| S3 Removing procedures fails `pnpm check` (MUST) | Applied. S11 keeps seven stubs with one fixed refusal; their removal is finding T12H-F5 |
| S4 Whole `test:split` is red on main (MUST) | Applied. Named paths in S02, S03, S04a, S07a, S12, S14, S17; one whole run in S16b |
| S5 File names missing in the brief (MUST) | Applied. Every migration has its full name in its brief |
| S6 The `Verify:` line (MUST) | Applied, changed after round 2: `Verify: open, GitHub decides on this commit`, closed by the step's line in `autobuild/GITHUB_VERIFY.md` |
| S7 Repairs of migrations (MUST) | Applied. The folder is open in S02, S07a, S10 and S17 only; each gate compares with the last commit, so an earlier file may not change; the briefs say how to rebuild local databases |
| S8 Missing test files pass (SHOULD) | Applied. `test -f` for each named new file |
| S9 Narrow gates, polluted databases, planned blocking (SHOULD) | Applied in another form. Two shards of `verify --only test` in the gates of S15 and S16b would repeat what the full verify proves for the same commit, so that stands for them. S15's gate proves that the four local test targets are back in state A. S14 repairs a leak itself; S15 reports a gap and does not end blocked |
| S10 S04 and S07 too large (SHOULD) | Applied. S04a, S04b, S07a, S07b |
| S11 Tests that pin source text (SHOULD) | Applied. `logged.test.ts` in S04a, S06, S07a to S11; `isolation/staff.test.ts` in S08; `exports.test.ts` in S01, S02, S12 by name and in S03 through its folder |
| S12 The rehearsal's call (SHOULD) | Applied. The tenant's own `audit.list`, proven by `pnpm rehearse:archive`; `packages/i18n` is in the gate |
| S13 Which loop writes the heartbeat (SHOULD) | Applied: every pass writes the evidence, independent of `FLEET_TICKS`, and no request depends on it. S07b runs `apps/admin` tests and `operations.spec.ts` |
| S14 Old records at acceptance (SHOULD) | Applied with C1; S19 depends on S18 |
| S15 S05, S13, side by side (SHOULD) | Applied: `packages/jobs/src` is allowed; the label point is deleted; the pairs and the merge of DECISIONS stand in the inventory |

## C: models, effort, cost

| Finding | Result |
| --- | --- |
| C1 A failing suite passes as a time miss (MUST) | Applied. S18's gate reads date, `timedOut`, both times and the log's exit code, and K1's case count against main's; `kpi:k4` has no such form |
| C2 A red verify closes a step (MUST) | Applied with S6; "red only on" is gone everywhere |
| C3 `pnpm test:contract` without a path (MUST) | Applied with other paths: S16b runs the six contract folders whose files it changes or whose subject it touches, not only the two the critic named, because S2 opens files in five of them |
| C4 `test:split` limits and places (MUST) | Applied with S4; the whole run has 2,700 s |
| C5 S08 reviewed by Fable (MUST) | Applied |
| C6 S11 reviewed by Fable (MUST) | Applied |
| C7 Product code after its review (MUST) | Applied. S15 may not change product code (gate); S16b repairs under its Fable review and names the lines |
| C8 `staff-access-log` shrinks (MUST) | Applied. S12 owns that one `command`, inside its 40 s |
| C9 A queue on a queue (SHOULD) | Applied with A4 |
| C10 Wrong file for the leases (SHOULD) | Applied. `lifecycle/tick.ts` 165-380 |
| C11 Harnesses edited, never run (SHOULD) | Applied. S04a and S18 |
| C12 Suites run twice (SHOULD) | Applied. No K4 in S11; no second isolation run in S14; the `K1 time:` line in both |
| C13 Effort of S06 and S08 (SHOULD) | S06: applied, opus at high. S08: **not applied**, it stays opus at high (coordinator's decision 10): the permission and access word of each kind, and which words of a tenant may stay on the platform, are judgements across the permission model, not a move after a pattern |
| C14 Long briefs (SHOULD) | Applied in the main: SPEC reading of S01 cut to Q12.89, S17 searches instead of reading every report, `kpi:k1:selftest` left out of S18. |

## Departures from the spec (each gets a DECISIONS line in its step)

- Q12.90 and design 3.1, 3.2: no `1202_ops.sql` and no `1230_ops_reach.sql`; the rights are given after each migrate run (S02a).
- Q12.97, Q12.101: the revoke is a command of the operator, not `1231_admin_revoke.sql` (S16a says why). `tenant/0000_staff_reach.sql` stands outside this track's block of numbers (S02a says why).
- Q12.93: the staff task beside the three ways (S07a); `upgrades.plan` and the two rollbacks as tasks (S10).
- Q12.95: stubs instead of removal (S11). Q12.99: named split paths and one whole run against main's list (S16b).
- Q12.98 is TUI20's; Q12.102: `docs/plan` is not edited, its lines stand in ARCHITECTURE and DECISIONS (S19).

## The validator's warnings

- **No step of kind `harden`.** S17 hardens and integrates in one step, as the spec's own outline does; the milestone needs the kind `integrate`, and a step has one kind. Its brief holds the attacks and the order of release.
- **The last step is not `accept`.** The spec puts the documents after the acceptance, because they quote its readings. S19 may change no code, so no reading grows old.

## Open

- T12I's planned migrations `tenant/1240` and `1241` name `erp_admin` or `erp_ops` (`docs/design/part-12.md` 3.2). After S05 the migration check refuses that; they must use `staff_reach.staff_role()`. S19 writes it into `docs/HOWTO.md`; T12I's spec was not touched.
- After S05, a session that merges `main` adds a tenant migration that names either role to the check's list, with a DECISIONS line.
- The hosted revoke is the operator's: the `Deploy:` line of S17 and `docs/HUMAN_TODO.md` hold the commands; T12H-F6 stays open until `--check` exits 0 there.
- Nothing of this plan was run against a database. The gate commands were checked for syntax, and the shell and node gates (split list, acceptance record with GitHub's line, migration names) with made-up inputs.

## Session's change after round 2

- T12HS04b is reviewed by `fable` at `high`, not `opus`: the evidence it writes decides when
  erp_admin's rights may be taken away, and it adds a definer function that tells the role
  (COORDINATION.md section 13, first kind).
- The full `pnpm verify` of every step runs on GitHub, on the step's own commit, by the chain
  session's ruling of 25 December 2026 (KINB9 has no room on this container). The local log check
  is taken out of the 20 gates; a line per step in `autobuild/GITHUB_VERIFY.md` replaces it, and
  T12HS18 cannot start its checks while one step's run is not green. No red run is accepted.
