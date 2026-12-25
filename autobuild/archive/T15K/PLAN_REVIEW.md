# Plan review of track T15K

## Round 1 (22 December 2026)

Three critics read the plan (architecture, step design, cost); each finding was checked against the code
before it was applied. The plan went from 9 to 10 steps: registrations are a step of their own.
Mapping old to new: 01 to 01, 02 to 02, 03 to 03 and 04, 04 to 05, 05 to 06, 06 to 07, 07 to 08, 08 to 09, 09 to 10.
Step ids in the tables are the new ones.

| Step | What | Build | Review | Needs | Full verify |
| --- | --- | --- | --- | --- | --- |
| T15KS01 | starter set removed | sonnet medium | opus medium | none | covered by 02 |
| T15KS02 | tables, lists, tenancy §1.4, K1, K4, first K6 | opus high | opus high | 01 | own |
| T15KS03 | codes, settings, applier | opus high | opus high | 02 | covered by 06 |
| T15KS04 | registrations | sonnet high | opus high | 03 | covered by 06 |
| T15KS05 | VAT checks | opus high | opus high | 02 | covered by 06 |
| T15KS06 | contract, handlers, isolation, K1 cases | opus high | opus high | 04, 05 | own |
| T15KS07 | K2 matrix, walk through the API | opus medium | opus high | 06 | covered by 08 |
| T15KS08 | harden, threat model | opus high | opus high | 07 | own |
| T15KS09 | acceptance | sonnet medium | none | 08 | own |
| T15KS10 | documents | sonnet medium | opus medium | 09 | the closing run |

### Architecture

| # | Finding | Verdict | What changed |
| ---: | --- | --- | --- |
| A1 | The offered filter hides codes from the tracks that calculate | applied | T15KS03: `packCodesAt` (every code of the day, with `appliesTo` and `purchaseKind`); offered is a choice for forms, never a filter for a calculation. Test: only `S25` offered, `PEG25` and `S12` still found. Named in the Interfaces, in "For later tracks" (T15KS07) and in the HOWTO and ARCHITECTURE text (T15KS10) |
| A2 | `setSettings` overwrites `known_codes`, so new codes are lost | applied | T15KS03: only sent members are written; `known_codes` grows as a union, and only when `offeredCodes` was sent; stored codes this pack version lacks stay. The three cases are named tests |
| A3 | The daily count reads 14 days of events under a lock | applied, without a grant | T15KS05: the statement has a lower bound on `id`, computed in it from the day's start minus one hour. No grant in `1502`: `packages/db/test/dated/tables.test.ts` (lines 204 to 235 and 376) asserts that only `erp_admin` may call `uuid7_floor` and frozen `tenancy.md` §1.7 names it, so a grant would change both. The `frozen`, `client-role.extras.json` and grant checks see nothing new; `log-tables` sees no table name, as the count goes through `OUTBOX_SOURCE`. Test: an event with today's `created_at` and an id ten days old does not count |
| A4 | A stored `invalid` answer blocks posting for 30 days | applied | T15KS05: `invalid` is reused for at most one day, `valid` for `maxAgeDays`; tests and a DECISIONS line |
| A5 | The fallback for posting costs a second call and fails at the cap | applied, without `status` | T15KS05: `storedVatCheck`, read only. The proposed optional `status` is left out: with `valid` it would answer an old valid check although a newer one says invalid. It answers the newest check; the caller accepts it only when valid. The member who uses up the cap is in the threat model (T15KS08) and the runbook (T15KS10) |
| A6 | Nothing answers "registrations valid on a day" | applied | T15KS04: `registrationsOn`, both ends included, in the shape `determineSaleTax` takes; four boundary tests; T15KS07 stage 2 has an expired OSS row |
| A7 | The audit does not say what decides the tax | applied | T15KS04 and T15KS03: identity and days on create and remove, `[old, new]` on update and settings, `vatNumberChanged`; asserted |
| A8 | An apply that widens the offered list leaves no trace | applied | T15KS03: the event carries `added`; the limit is a DECISIONS line; nothing is asked of T14K |
| A9 | The gate of the registrations list is not specified | applied | T15KS04: `requirePack` first, answers for archived; tests for a company not applied and one without a pack |
| A10 | The race "version 0 against an inserting apply" cannot happen | applied | Confirmed: `requirePack` answers `pack_not_applied` first. T15KS03 has the two reachable races, and the insert path only with an empty applier list |

### Step design

| # | Finding | Verdict | What changed |
| ---: | --- | --- | --- |
| S1 | `docs` refuses a reviewer who corrects the new text | applied | The check compares with the parent of the oldest `T15KS10:` commit, `HEAD` when there is none; tested in both phases |
| S2 | K1 will probably exceed 240 s and no step may repair it | applied as decided with C8 | No repair step: the time belongs to `main`'s keeper and T14K (`CHAIN.md` rule 7). T15KS08 reports it against 240; T14K's outcome is in `waits_for_t14k` and checked by `ready` before the acceptance. `kpi:k1` stays in the acceptance, no limit moves |
| S3 | The K6 comparison mixes in what came with `main` | applied | A second start reading `T15KMAIN` of the merged `main` without this track; `k6` compares with that row only |
| S4 | The full runs cover steps whose files they may not repair | applied | 02 may repair the tests and index of `packages/tax` and the pack tests; 06 and 07 `packs/tax.ts`; 07 `procedures/finance.ts`; 08 `schemas/finance.ts`. Each gate note says so |
| S5 | Nobody is given the merge of `main` | applied | "The merge before the acceptance" below |
| S6 | `protect` leaves the isolation machinery and T14K's tests open | applied | Six files of `packages/server/test/isolation` in 02, 06 and 08; `test/packs`, `test/money` and three more files of `src/packs` in 08 |
| S7 | Steps without a full verify depart from two rules, unrecorded | applied | A second `- T15KS01:` line names the steps, the run that covers each and why (a check asks for two lines); the five gate notes say which rule they replace |
| S8 | 03 beside the VAT step has a dependency in behaviour | applied | The VAT tests apply packs through `applyPack`; the gate of T15KS05 runs `test/finance` and `test/packs` in the main tree with both together |
| S9 | The allowed lines were written before T14KS08's text | applied | A marked place in `MAY_CHANGE` and a checklist line; "Nothing calls them yet" is searched in the T15V section only; T15KS08 corrects line 682 of the threat model |

### Cost

| # | Finding | Verdict | What changed |
| ---: | --- | --- | --- |
| C1 | The review of the documents runs on sonnet | applied | opus, medium |
| C2 | The side-by-side plan cannot be executed | applied, option (a) for T15KS05 only | "T15KS05 beside T15KS03" below. 01 beside 02 is dropped |
| C3 | T15KS03 is too large and all on opus | applied | T15KS04 (registrations) on sonnet high with an independent opus high review |
| C4 | Skip slow checks in the review when the tree is unchanged | declined | Standing instruction of this session: every test and check runs as often as it normally would, the slow ones too; nothing is skipped because a tree is unchanged |
| C5 | Drop `beside` after `verified` | declined | As C4: gates are not narrowed |
| C6 | Reuse a full verify by tree id | declined | As C4. `main` may be merged before T15KS08 when it is there earlier |
| C7 | K2 and the walk are dearer than needed | applied | Build opus medium; the review stays opus high |
| C8 | The 225 s trigger cannot be satisfied | applied | T15KS08 repairs only when this track's own cases take more than 5 s together; the helper's `k1own` prints that |
| C9 | T15KS03 and the VAT step run suites they cannot affect | declined | As C4 |
| C10 | `packages/api-contract` also selects `api-contract-admin` | applied | Trailing slash in the check and in "Done when" |
| C11 | Pointers into very large files without lines | applied | Line numbers, each checked against the file; the `cat >>` line on `DECISIONS.md` in every brief |
| C12 | Write three documents during the acceptance | declined | The documents wait for T14KS08 anyway |
| C13 | T15KS01 carries orchestrator material | applied | Both tables are here, and stay members of `plan.json` |

## What waits for T14K

T14KS01 to T14KS06 are in this checkout. T14KS07 (acceptance) and T14KS08 (documents) are open.

| Step | Waits | For what |
| --- | --- | --- |
| T15KS01 to T15KS08 | no | they use only the code of T14KS01 to T14KS06 |
| T15KS09 | yes | T14K in `main` and `main` merged here; T14K's outcome for K1's time (239 to 247 s of 240 s before this track); the K6 reading `T15KMAIN` |
| T15KS10 | yes | the documents of T14KS08, which it writes beside |

A repair of `packages/server/src/packs/` at T14K's closing is merged here as soon as it is on `main`.

## What may run side by side

| Steps | Files each owns | Shared |
| --- | --- | --- |
| T15KS05 beside T15KS03, then T15KS04 | 05: `finance/vat.ts`, `test/finance/vat.test.ts`; 03: `finance/{errors,tax-settings,tax}.ts`, `packs/{tax,appliers}.ts` and three test files; 04: `finance/registrations.ts` and its test | `docs/DECISIONS.md`: its lines are appended, never patched |
| every other step | one after another | |

## The merge before the acceptance (orchestrator)

Between two steps only (the state tool restores plan files while an agent's action is open), with a clean tree. It may
be done before T15KS08 when T14K is in `main` by then; when `main` moves again before T15KS09, do it again.

1. `git fetch origin main && git merge --no-edit origin/main` (or T14K's head, when the chain decides so). Conflicts by
   `autobuild/CHAIN.md` rules 4 to 8: both sides of the shared documents, `main`'s `autobuild/kpi.json` and `docs/acceptance/suites.json`,
   the feature keys of `main` with `finance.tax` last.
2. `pnpm install`; commit `pnpm-lock.yaml`.
3. `pnpm contract:record`, with a merge record line for each contract file both sides changed.
4. Counts both sides moved: titles and numbers of `packages/db/test/tenant-tables.test.ts`, the key list and title of
   `packages/api-contract/test/contract.test.ts`. The numbers of `k1 100 238` are least values and stay.
5. `pg_ctlcluster 16 main start`, `pnpm db:migrate && pnpm db:migrate --target test`, then
   `node autobuild/steps/t15k-checks.mjs beside packages/db packages/api-contract/` and `node tools/checks/frozen.mjs --reviewed`.
6. An independent review on opus high by an agent that sees only the merge (`git show --cc <merge>`), report
   `autobuild/reports/T15Kmerge1.review.md` (`T15Kmerge2` for the next).
7. The second K6 start reading, with nothing else running on the machine (it uses the fixed ports and rebuilds `erp_e2e`):

   ```sh
   git worktree add --detach /home/user/t15k-main <the merged commit of main>
   cd /home/user/t15k-main && pnpm install --frozen-lockfile && K6_STEP=T15KMAIN pnpm kpi:k6
   grep '| T15KMAIN | K6 |' docs/KPI_LOG.md | tail -1 >> /home/user/System_infra/docs/KPI_LOG.md
   cd /home/user/System_infra && git worktree remove --force /home/user/t15k-main
   ```

   Only the row is carried over, not that worktree's `autobuild/kpi.json`.
8. One line at the end of the T15K section of `docs/DECISIONS.md`, in this form (the helper reads it):
   `- T15K merge: main <commit> merged; K1 in T14K: <n> s of 240, <how T14K or main met it>; K6 start reading T15KMAIN taken on that commit.`
   When T14K has not met 240 s, the acceptance does not start: that is for the chain session to decide.
9. T14KS08's text: `grep -nE 'applier' docs/ARCHITECTURE.md docs/HOWTO.md docs/RUNBOOK.md | grep -nE 'yet|none|later'`. Each sentence the tax applier
   makes untrue becomes a pattern under its file in `MAY_CHANGE` of `autobuild/steps/t15k-checks.mjs` and is quoted in `autobuild/steps/T15KS10.md`.
10. Commit and push; `node autobuild/steps/t15k-checks.mjs ready` must pass.

At closing: the rows T15K, T15KS02 to T15KS06 in `autobuild/FABLE_OWED.md`.

## T15KS05 beside T15KS03 (orchestrator)

**Why a cluster and not a second database.** Every checkout uses database `erp_test` on `localhost:5432`. The name is written in
`.env.test`, `packages/db/src/env.ts` (`localDbEnv`), `tools/db/lib.mjs`, `global-setup.mjs`, `prune-test-tenants.mjs` (a list of allowed names) and
`tools/kpi/k1.mjs`, so another name means six edits. The port is written in two of the places these tests use, and everything that calls `psql` or `pg_isready`
follows `PGPORT`. So the second builder gets a PostgreSQL cluster of its own on port 5433 with the same database and role names.
The guard of the test-tenant clean-up checks host and database name, not the port. This was read from the code, not run.

When: after the gate of T15KS02 has passed, its review included; not later than the start of T15KS03.

```sh
cd /home/user/System_infra
git worktree add --detach /home/user/t15k-vat HEAD
pg_createcluster -p 5433 -e UTF8 --locale C.UTF-8 --start 16 t15kvat
cd /home/user/t15k-vat
pnpm install --offline --frozen-lockfile
sed -i 's/localhost:5432/localhost:5433/' .env.test packages/db/src/env.ts
mkdir -p .tmp
printf '#!/bin/bash\ncd /home/user/t15k-vat && export PGPORT=5433 && exec "$@"\n' > .tmp/run && chmod +x .tmp/run
.tmp/run pnpm db:setup
.tmp/run pnpm db:migrate --target test
git status --short   # exactly: M .env.test, M packages/db/src/env.ts
```

Add to the builder's task: "You work in `/home/user/t15k-vat`, a second worktree with its own database on port 5433. Run every command as
`/home/user/t15k-vat/.tmp/run <command>`; without it `psql` reaches the other builder's database. Change only the files the brief names, by
their paths in that folder. `.env.test` and `packages/db/src/env.ts` are changed for this folder only: leave them. Commit nothing. Run
no `node autobuild/ab.mjs`, no KPI, no full verify, no browser suite. A test that fails on time alone is run once more by itself: another builder's
tests share the four processors."

Rules while both run: no KPI, no full verify and no browser suite in either tree (T15KS03 and T15KS04 have none; the second
builder must be done before T15KS06 starts). The state tool runs in the main tree only.

When the state tool issues the build of T15KS05, start no agent; apply the work, look at it, then gate:

```sh
V=/home/user/t15k-vat; cd /home/user/System_infra
git -C $V status --short     # the two local edits, vat.ts, vat.test.ts, docs/DECISIONS.md, the report; nothing else
cp $V/packages/server/src/finance/vat.ts packages/server/src/finance/vat.ts
cp $V/packages/server/test/finance/vat.test.ts packages/server/test/finance/vat.test.ts
git -C $V diff -U0 docs/DECISIONS.md | sed -n 's/^+\([^+]\)/\1/p' >> docs/DECISIONS.md
cp $V/autobuild/reports/T15KS05.md autobuild/reports/T15KS05.md
git status --short           # exactly those four
node autobuild/ab.mjs gate
```

The gate runs the tests with T15KS03 and T15KS04 in the tree, which is the run S8 asks for. A failure is an ordinary next attempt, in the main tree.
The independent review runs in the main tree too.

**Never committed:** `.env.test` and `packages/db/src/env.ts` with port 5433, anything of the worktree's `.tmp`. Nothing is committed in the worktree at all;
files are copied by name, never with a patch of the whole tree. Afterwards:

```sh
git worktree remove --force /home/user/t15k-vat && pg_dropcluster --stop 16 t15kvat
```

If the cluster or the install does not come up at the first try, drop this: remove both and let T15KS05 run in its place.

### The helper, tested

`autobuild/steps/t15k-checks.mjs` was run on good and bad samples in a throw-away repository, with a stand-in for `pnpm`. First round: `verify`, `wait`,
`verified`, `beside`, `k1`, `k4`, `k6`, `e2e`, `docs`. After this round's changes:
- `docs` untouched, filled, with a foreign line removed, with a step not named, with the T15V words back, with the same words in another section; and in
  the review phase after a commit `T15KS10: ...`: unchanged, the new text corrected, an old line removed, and after the review's commit;
- `k6` against `T15KMAIN`: within, above, explained, slower, and with only the first reading in the log;
- `ready` without T14K, without K1's outcome, with a commit that is not merged, and complete;
- `k1own` good, without a report, without a case of this track, and with a red suite.

The new checks of the plan ran on a good and a bad sample each. The product's own suites, `k1own` on the real suite and the commands of the two
procedures above were not run.

### Validate

`node autobuild/ab.mjs validate`: valid, 0 errors, one warning.

- "the last step should be kind accept": the documents step T15KS10 comes after the acceptance T15KS09 because the build report quotes its readings.
  T15KS10 may change only `docs/` (code, tests, tools and the readings are protected), so the acceptance still speaks for the code that ships.
