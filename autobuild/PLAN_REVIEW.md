# Plan review of track T17O

Written on 23 December 2026 as an early start: T15D and T15I, on which most of the track stands, are planned but not built. Three steps can be built now; the other twenty wait and say for what.
**Compared with `main` at 4117a99956e61cfa7bf91abd0cee2116530bb9b5 on 29 December 2026** (T15D and T14F are in it; T15I is not: read on `origin/claude/final-build-t15i` at 13a4cff22). What changed then: a new step T17OS06b; T17OS02, T17OS03 and T17OS06b wait for nothing any more; the others wait for T15I alone, and for less of it; the answers to "Look at first" below; the builder starts the full verify and does not wait for it.
**Changed on 30 December 2026**: by decision of the chain session T15I's branch is merged here before it is in `main` (commit 37ba2e2da2, which holds `main` 287ac68c80), and fifteen steps built on it were folded into seven ("Folded on 30 December 2026"). Where the older text below names a folded id, the table there says which step it is now.
Three critics (architecture, step design, cost) read the first plan; their findings and what became of them are at the end. The corrected plan had no second round.

## The steps, in plan order

| Step | What | Build | Review | Needs steps |
| --- | --- | --- | --- | --- |
| T17OS01 | line guard `1700`, on a scratch database | opus high | opus high (Fable owed) | none |
| T17OS02a | feature key, wire schemas | sonnet medium | opus high | none |
| T17OS06a | stock hooks, pure rules, package access | sonnet medium | opus high | none |
| T17OS02 | `1701`, `1702`, registry, all table lists, guard and restore cases | opus high | opus high (Fable owed) | 01 |
| T17OS03 | proof of system writes on operational columns and of the lock order; a contract sentence | opus high | opus high (Fable owed) | 02 |
| T17OS06b | KP3 helper, a posted receipt in SQL | sonnet medium | opus high | 02, 06a |
| T17OS04 | template types and fields; roles; context, test workspace | opus high | opus high (Fable owed for the roles) | 02, 02a, 06a, 06b |
| T17OS07a | calculation, contract group, isolation world; the job `purchasing.recalc` | opus high | opus high (Fable owed) | 03, 04 |
| T17OS08 | placing, closing, cancelling | opus high | opus high (Fable owed) | 07a |
| T17OS10 | receipts | opus high | opus high (Fable owed) | 08 |
| T17OS11 | KP2, KP3, KP4; hook member; upgrade test | opus high | opus high | 10 |
| T17OS14 | K1 cases, K2 cases | opus high | opus high (Fable owed) | 11 |
| T17OS17 | whole flow, rule 10, hardening | opus high | opus high | 14 |
| T17OS20 | acceptance | sonnet medium | none (the gate runs the same commands) | 17 |
| T17OS21 | documents | sonnet medium | opus high | 20 |
| T17OS22 | closing check | sonnet medium | none | 21 |

### Folded on 30 December 2026

A full run takes about 95 minutes, and the board allows small steps to be built and reviewed as one step with one full run. Fifteen steps became seven; each keeps the id of its first member. No requirement, check or report line was dropped: the checks of a group are those of its members, equal ones once, and the `beside` lines of a group are one line with all their paths (T17OS04: two).

| Step | Holds | Why together |
| --- | --- | --- |
| T17OS04 | T17OS04, T17OS13, T17OS06 | three written pieces; the tests of the context use the real roles |
| T17OS07a | T17OS07a, T17OS07b | the same figures, asked for and stored; the job needs nothing of the placing (its test sets the state by a system write) |
| T17OS08 | T17OS08, T17OS09 | one file, one form of the change, one set of locks |
| T17OS10 | T17OS10 | large by itself |
| T17OS11 | T17OS11, T17OS12, T17OS16 | three independent proofs and seams after the server is finished, none under section 13 |
| T17OS14 | T17OS14, T17OS15 | the isolation and the permission proof, both under section 13 |
| T17OS17 | T17OS17, T17OS18 | both walk the finished module and repair what they find |

- **Model**: all seven are opus high. T17OS04's members were sonnet medium each; together they cross four packages and decide who sees prices, which section 13 of `COORDINATION.md` gives to opus high. T17OS16 alone was sonnet medium.
- **Required review of COORDINATION section 13** stands in the briefs of T17OS04, T17OS07a, T17OS08, T17OS10 and T17OS14; T17OS17's review is one when its repairs touch isolation or permissions. A group with such a member is reviewed whole under it.
- **`autobuild/FABLE_OWED.md`** keeps its ten lines by the old ids. The commits go in as: 13 those of T17OS04, 07b those of T17OS07a, 15 those of T17OS14.
- **`autobuild/state.json`** still has entries `todo` for folded ids. They do nothing: `replan` takes the steps of `plan.json`.
- T17OS14 is of the kind `harden` and T17OS17 `integrate`, so its report has `Plan changes needed:`.

Against the outline of the spec the ids are the same, except:

| Spec | Here | Why |
| --- | --- | --- |
| T17OS02 | T17OS02 and T17OS02a | the key needs nothing of T15D |
| T17OS05 (contract alone) | dissolved: schemas in T17OS02a, each procedure with its handler in T17OS07a to T17OS10 | it cannot be green alone: `isolation/procedures.test.ts` calls every procedure of the contract and expects an answer |
| T17OS06 | T17OS06a (hooks, pure rules), T17OS06b (KP3 helper and posted receipt in SQL) and T17OS06 (context) | the rules are arithmetic and refusals on plain values, finished on their own; the two helpers work on the tables in SQL and need no template, so they are built before T15I is there |
| T17OS07 | T17OS07a and T17OS07b | two unrelated things (S12, C7) |
| T17OS13 after T17OS04 | the same, but before the server steps | their tests then use the real roles |
| T17OS16, `packages/server/test/purchasing/upgrade.test.ts` | `packages/server-admin/test/purchasing-upgrade.test.ts` | the staff path may not be imported by `packages/server` (found by T15I's plan) |
| T17OS19 (K3, K4) | K4 in T17OS02 and T17OS20, K3 in T17OS20 | the readings belong to the code that ships |

## What waits for what

`node autobuild/steps/t17o-checks.mjs ready <step>` checks this mechanically (`NEEDS`, `WAITS`; `waits_for` of `plan.json` is made from them and names T15I's steps only, since the rest is in `main`). "Done" means: closed with its review on T15I's branch at 37ba2e2da2.

| Step | Can be built | Waits for (T15I) | For what |
| --- | --- | --- | --- |
| T17OS02 | **as soon as `main` is merged here** | nothing | guards, invoice tables, registry (T15D), `legalEntity` (T14F) are in `main` |
| T17OS03 | **then** | nothing | `store/documents.ts`, `store/document-locks.ts` are in `main` |
| T17OS06b | **then** | nothing | SQL on our own tables, `rules.ts` |
| T17OS04 | now | 01a, 01b, 04, 05c, 14 (all done) | `product.json`, `company.json` with its rule, the invoice types as the form; `seededTypes` of `tools/seed/index.mjs` and `legalEntity` in `packages/intake`; the roles `finance` and `viewer`; `invoicing/context.ts` and `errors.ts` |
| T17OS07a | now | also 08, 11b (done) | the isolation world with invoice inputs, `calculate.ts`, `procedures/invoicing.ts`; `events.ts`, `recalc.ts`, `jobs.ts` |
| T17OS08 | now | also 06 (done) | `post.ts` as the form |
| T17OS10 | now | also 09 (done) | `credit.ts` and `createCreditDraft` as the form |
| T17OS11 | now | also 13, 15 (done) | the hook member and the upgrade test as the form |
| T17OS14, 17 | now | as 07a | the cases of T15I as the form |
| T17OS20, 21, 22 | T15I closed and archived in `main` | all, 20 the last | they measure and describe what ships |

**Models, not needs.** On 29 December T15IS06, 09, 10, 13 and 15 were taken out of the needs, because `main` had another model for each. They are done and merged now, so the briefs name T15I's code with file and line, and `WAITS` asks for it again where a step copies its form. Nothing of the requirements moved.

**Looked at before the merge and not split off:** a step that brings only the types or only `company.is_supplier` into the template before T15I. The types need T15IS05c's two changes and the same template tests T15I edits; writing any of them here would be a stand-in. The one free field is not worth a step.

## How the run waits

**Decided by the chain session on 30 December 2026: T15I's branch is merged early.** T17OS04 to T17OS17 are built on its commit 37ba2e2da2 (with `main` 287ac68c80). Their briefs carry `Refreshed against: T15I 37ba2e2da2 (main 287ac68c80)`; `ready` accepts that form for these seven steps alone and asks that both commits are merged into `HEAD`.

**Later that day the closing line took T15I at 5b5a65e84d (with `main` ce3475a2dd).** The briefs of T17OS07a to T17OS17 were compared with that state and name it, and `ready` accepts for them only the newest merged T15I commit. T17OS04 was built and compared at 37ba2e2da2.
**T17OS20, T17OS21 and T17OS22 wait**: `ready` wants `Refreshed against: main <commit>` with a commit that is merged here and holds `autobuild/archive/T15I`, and T15I's closing section in the build report. The pause comes before the gate that closes T17OS17.

What the early merge costs: at 37ba2e2da2 the full run of T15IS16 was still owed and T15IS16b to T15IS20 were not built (16b maps `service_place` on the invoice line). They may still touch `packages/server/src/invoicing`, `roles.json`, `crm-template.test.ts` and `isolation/world.ts`. Each later merge of T15I's branch: only between two steps, an independent review of the merge, one full run, and the open briefs looked at for the files it changed.
**T15I's files are not changed here.** A need there is a line `Finding for T15I:` in the step's report; the orchestrator brings it to the chain session. Known already:
- **Before T17OS04 starts**: its new types point at `product`, and the new fields and roles are in the present template, from which `packages/config/test/templates/crm-product-upgrade.test.ts` and `packages/server-admin/test/invoicing-upgrade.test.ts` (both T15I's) make "the version before". Both turn red until they leave our objects out of both versions (no assertion changes). Without the chain session's word on these two edits T17OS04 cannot have a green full run, so ask first and put the answer into the builder's prompt.
- `rowsOf`, `readDocument` and `countLines` of `invoicing/rows.ts` are bound to invoices, and the command helper of `packages/runtime/src/data/invoicing.ts` (118) sits inside a function: purchasing writes its own in the same form. A shared place for them is a later wish, not a need.

The state tool does not know needs, and the gate that closes a step issues the next one in the same answer. So the pause comes **before** the closing gate. Tried by the critic in a copy of the tool: no attempt is lost.

1. While a step is being built, run `ready <next step>`. When it fails: let the agent (and the review) finish, then `node autobuild/ab.mjs pause "waits for <needs>"`, **then** the gate. The step closes and nothing is issued.
2. The orchestrator sets itself a one-time reminder every 30 minutes to look at the needs' branches (`git fetch origin`, then the last commits of `origin/claude/final-build-t15i` and `origin/main`), and sets the next one each time.
3. When the need is there (its steps committed **with** `<id>: review`), with no agent running and a clean tree:
   merge (below), independent review, refresh the briefs, commit, `node autobuild/ab.mjs replan`, `ready <id>`, `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`. `ready` always comes before `resume`.
4. The same before every later step whose brief is not refreshed (now T17OS20 to T17OS22).
5. A log in `.tmp` is gone in a new container, and with it the proof: run `verify <id>` and `wait <id>` once more, then the gate. After a restart also `pg_ctlcluster 16 main start` (and `16 t17oside start` while it exists).

An agent whose precondition fails changes nothing and writes no report; the gate then answers `no_work`, which counts no attempt, at most twice in a row. It is never `STATUS: BLOCKED`.

### The merge of a need

1. Prefer `origin/main`; before the need is there, its branch at the commit `<id>: review` (T15I's branch carries T15D by its own merges). `git merge --no-ff --no-commit <ref>`. From a track's branch keep our own `autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}` and `autobuild/steps`: `git checkout HEAD -- <those>`, and take that track's step files out again.
   Conflicts by `autobuild/CHAIN.md` rules 4 to 8. Known: `packages/server/package.json` and `pnpm-lock.yaml` (`pnpm install` writes it), `.dependency-cruiser.cjs`, the key lists (theirs first, `purchasing.orders` last), `docs/DECISIONS.md` and `docs/KPI_LOG.md` (both sides), `autobuild/kpi.json` (theirs).
2. `pnpm contract:record` while the merge is open, commit, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`.
3. An independent review of the merge on opus high (`autobuild/reports/T17Omerge<n>.review.md`) and a full `pnpm verify`.
4. **Refresh the brief of every step that may now start**: each name, path, line number and count; what the merged track did differently (its DECISIONS section and reports); the test paths and `protect` in `autobuild/plan.json` (a missing `protect` path switches off a step's whole protection; `ready` refuses it).
   The merged name goes into the brief, the behaviour of the design stays. Then `Refreshed against: not yet` becomes `Refreshed against: main <commit>` (the commit merged; `T15I <commit> (main <commit>)` for T17OS04 to T17OS17 when that branch was merged).
5. A merged name that differs from a pattern in `NEEDS`: correct the pattern; never delete a fact because it is missing. Then `node autobuild/ab.mjs validate`.

### Look at first when T15D lands: answered on 29 December 2026

All in `main` at 4117a99956.

- **Restore (A1): yes.** `packages/db/migrations/tenant/1515_documents_repair.sql` lines 38 (`document_guard`), 171 (`document_line_guard`) and 262 (`period_guard`): `if current_user = 'erp_migrator' then` returns for every operation, before any rule. Tests: `packages/db/test/documents/functions.test.ts` 822 to 854 (`guard owner: …`), `tables.test.ts` 501 to 555 (`invoice restore: …`). T17OS02's restore cases are a proof on our tables.
- **Lock order (A2): yes.** `packages/records/src/store/document-locks.ts` (`lockParents` 66, `lockWithParents` 116, up to three new starts), used by `store/write.ts` 308 and 402, `store/documents.ts` 401, 428, 650, 818, 875, 958, `numbering.ts` 429 and `computed.ts` 1209. Two-connection tests: `packages/records/test/documents/store-writes.test.ts` 1035 to 1140 (`document locks: …`).
  The order stands at the head of `store/documents.ts`, 7 to 22: document, lines in id order, legal entity, number counter. T17OS03 proves it for order lines; `write.ts` is not touched.
- **The same bad statement, the same code: no, one repair is ours.** 1515 (47, 180, 268) refuses an `UPDATE` that changes `tenant_id` before it reads `app.tenant_id` (errcode 42501, "a row of % stays with its tenant") and sets `extra_float_digits = 1` (22, 156). `1700_purchasing_line_guard.sql` was written before and has neither: it returns the new row when the tenant differs, so the attack of `packages/db/test/documents/tenant-move.test.ts` works on order lines.
  T17OS02 repairs the file itself (it never left this branch), with cases titled `tenant move`, under the required review. On purpose different: 1700 lets every role but the two app roles pass; a line moved to a missing order is `DOCUMENT_PARENT`.
- **`writeSystemColumns` and operational columns: it knows them.** `store/documents.ts` 733; the guard decides by the parent's state and its refusal comes back as `ValidationError` at `id`, `document_posted`; a person's field is `InvalidChangeError`. Also `writeSystemRows` 769, `insertSystemRows` 801, `replaceSystemRows` 849. T17OS03 shrinks to tests, a contract sentence and the report.
- **A required system field on `create`: not asked of the caller and not filled.** `withoutSystemFields` (`store/system-fields.ts` 42, called in `store/write.ts` 344 and `store/rights.ts` 243); `store-writes.test.ts` 373, 416, 438. This settles option 2 for T17OS04.
- **`period_open`: does not exist.** The rule is `assertPeriodOpen(tx, entityId, area, day, path)` in `packages/server/src/finance/periods.ts` and `tenant_fn.period_guard`. `periodAreas()` (line 25) does not list `purchase_orders`; an area is checked for its form only (`AREA_FORM`, 82), and the design (`docs/design/part-17.md` 239) wants it locked by `all` alone, so nothing is added. T17OS02 writes it down, T17OS21 puts it into the HOWTO.

### Rules of `main` newer than this branch, and where they stand now

| Rule | Where it is asked | What was found |
| --- | --- | --- |
| versioned tables | T17OS02 | `packages/server-admin/src/restore/versions.ts` holds tables of kind `restore`; ours are of kind `guard`, as `rt_invoice`, which stands in it neither: no entry |
| export columns | T17OS02 | `packages/server-admin/src/lifecycle/export-columns.ts` 184: a line per table; `export-secrets.test.ts` is red without it, and is in the gate |
| account deletion | T17OS02, T17OS17 | an index `(tenant_id, posted_at, id) where status <> 'draft'` on each document table; `RETAINED_ON_DELETION` needs no entry; `retainOnErasure` is not in `main` |
| rule row of the assistant | T17OS07a, 08, 09, 10 | `packages/server/src/assistant/rules/purchasing.ts` and the titles in two catalogs; `node tools/checks/assistant-actions.mjs` |
| reaction to a save, `account` of a job | T17OS07b | `registerRecordReaction`, `REACTION_NAMES`; check `job-account` |
| isolation suite in three files | T17OS07a, 08, 09, 10 | `procedures.test.ts`, `procedures-2.test.ts`, `procedures-valid.test.ts`, all in the gates and protected |
| undo block of a test file | every brief with tests | `vitest.config.ts` 270 to 296 |
| count baseline | T17OS21 | once per track, at its end, from `.tmp/verify-counts`, which the helper keeps from the last green full run |
| `tools/contract-frozen.json` | T17OS02, 03, 07b, 08, 10 | `pnpm contract:record` |
| new keys start off | none | no new key: `purchasing.orders` exists since T17OS02a |
| `design-colors` | `beside` and the full run | in `tools/checks/index.json` |
| `neutral-words` | the same, as soon as it is there | **not in `main`**; only on `origin/claude/final-build-tip1` |
| blocks first, screens | none here | rule 16 puts the screens of this track into part 59: `autobuild/tracks/part-59.json`, TUI14, builds them after this track. They stay out; the three lines in `autobuild/UI_DEFERRED.md` stay |

### T17OS12 (now in T17OS11): settled on 30 December 2026

**Option 2, the hook member as planned**, with the line `NOT FROM BLOCKS` in the report. `docs/design/part-60.md` D11 (line 39) allows no module a member of its own again, and its table (line 365) turns the step into registered views and operations; those need TBLK2 and TBLK3, and neither is in the merged tree (no `packages/module-registry`, no member `modules` in `packages/blocks/src/hooks.ts`, no archive). T15IS13 built `invoicing` the same way by section 11 of part 60. TUI14 replaces the member.

### Settled while refreshing T17OS04 and T17OS13

- **T17OS04: option 2**, `required: true` (above), looked at again on 30 December 2026: `packages/records/src` of the merged tree differs only by the typed tables of the two tracks. No change in `packages/records`, no contract line, sonnet medium. The step also gives `admin` its rule on the four types: without one a type takes "reads all" from `admin` (found by T15IS01b).
- **T17OS13 (now in T17OS04), viewer: confirmed** on the merged `roles.json`. T15I's roles hide every money field of the invoice types and `product.unit_price` from `viewer`; the brief says the same for ours. The line rule of `sales` on `invoice_line` has no condition, so ours has none.

### The merge before the acceptance

As above, then with nothing else running: a detached worktree of the merged commit of `main`, `pnpm install --frozen-lockfile`, there `pnpm kpi:k1` (its seconds) and `K6_STEP=T17OMAIN pnpm kpi:k6`; only its row of `docs/KPI_LOG.md` is carried over. One line in `docs/DECISIONS.md`, read by the helper:
`- T17O merge: main <commit> merged; K1 there: <n> s of 240; K6 start reading T17OMAIN taken on that commit.`

`ready T17OS20` adds this track's own increase (before and after readings in the reports of T17OS02, T17OS07a and T17OS14) and stops when the sum reaches 240. Then K1 goes to `main`'s keeper before the step is started; no limit moves. K1 took 219 to 247 s before this track. K3 needs no start reading: `pnpm kpi:k3:compare --base <that commit>` measures both.

### Before T17OS22

Pause before the gate that closes T17OS21, write the commits into the ten lines of `autobuild/FABLE_OWED.md`, section T17O, commit, `replan`, `ready T17OS22`, `resume`, `next`. At no other moment.

## What may run side by side

| Pair (main tree beside worktree) | Starts |
| --- | --- |
| T17OS01 beside T17OS02a, then T17OS06a in the same worktree | now |
| T17OS03 beside T17OS06b | T17OS02 closed |

Since the folding every step from T17OS04 on stands on the one before, and one full run per step decides the time, so none of them is built beside another. The first three pairs are history.

Which files each owns and which they share is in `side_by_side` of `autobuild/plan.json`. A second step waits for its own `ready` like any other.

### How two steps run side by side

Tried on 23 December 2026 from the first line to the last, with a second PostgreSQL cluster: worktree 1 s, install 5 s, 146 migrations, then typecheck, lint, check and 1,605 tests in 2 min 17 s through `beside`; the helper's `verify` and `wait` with a stand-in for the full run; the copying into a throw-away clone; the removal 4 s. The plan must be committed first, since the worktree starts from `HEAD`.
A cluster of its own is needed because the main tree migrates `erp_test` with a file the other tree does not have.

```sh
cd /home/user/System_infra
git worktree add --detach /home/user/t17o-side HEAD
pg_createcluster -p 5433 -e UTF8 --locale C.UTF-8 --start 16 t17oside
cd /home/user/t17o-side
pnpm install --offline --frozen-lockfile
sed -i 's/localhost:5432/localhost:5433/' .env.test packages/db/src/env.ts
mkdir -p .tmp
printf '#!/bin/bash\ncd /home/user/t17o-side && export PGPORT=5433 && exec "$@"\n' > .tmp/run && chmod +x .tmp/run
.tmp/run pnpm db:setup
.tmp/run pnpm db:migrate --target test
git status --short   # exactly: M .env.test, M packages/db/src/env.ts
```

The builder there is told, beside its brief: work only in that folder, every command as `/home/user/t17o-side/.tmp/run <command>`; change only the files the brief names; leave the two edited files; commit nothing; no `ab.mjs`, no KPI, no full verify, no browser suite; prove the step with `beside`; leave the report's line `Verify:` open. A test that fails on time alone is run once more by itself.
While both build there is no full verify, KPI or browser suite in either tree: the first step's full verify starts when the second builder has finished.

When the first step is **closed and committed** and the state tool issues the second one, start no builder but carry the work over, one step at a time:

```sh
cd /home/user/System_infra; W=/home/user/t17o-side; id=T17OS02a
git -C $W status --short                      # the list; leave out .env.test and packages/db/src/env.ts
for f in <new and changed files of this step, by name> autobuild/reports/$id.md; do mkdir -p "$(dirname $f)" && cp $W/$f $f; done
git -C $W diff -U0 -- docs/DECISIONS.md | grep "^+- $id:" | cut -c2- >> docs/DECISIONS.md
# only files both steps change (docs/contracts/records.md): as a patch, never copied
git -C $W diff --binary -- docs/contracts/records.md | git apply --3way - && git reset -q && pnpm contract:record
pnpm install --offline                        # only T17OS06a
```

- `contract:record` prints the record lines and writes `tools/contract-frozen.json`; that file is never carried over. A `- CONTRACT` line of the step is copied by name, as the step's own lines are. `git apply --3way` refuses a file with uncommitted changes, hence "closed and committed".
- Then `git status --short`, `verify <id>` and `wait <id>` in the main tree (the orchestrator, for the second tree's builder never starts one), the line `Verify: exit 0 in <n> s` in the report, `verified <id>`, and the gate. The independent review runs in the main tree too.
- T17OS02a and T17OS06a are built in one worktree without a commit between them: copy by name, so that 02a's gate does not see 06a's files.
- Afterwards, and before the next pair (it needs the new `HEAD`): `git worktree remove --force /home/user/t17o-side && pg_dropcluster --stop 16 t17oside`.
- If the cluster or the install does not come up at the first try, drop it and build one step after another.

## Decisions taken in the plan

- **Gates** by `CHAIN_C.md` difference 8: every step has `skip_verify` and its own checks, `verified <id>` among them, which accepts only a full `pnpm verify` that ran to its end with exit 0 on the code as it is now (a hash of everything outside `docs/` and `autobuild/`) and stands in the report. The full run is also part of the acceptance and the closing. Nothing of `pnpm verify` is left out.
- **Who runs it** (since 30 December 2026): **the orchestrator alone**, on this machine (`verify`, `wait`) or GitHub's run of the pushed head (`github`). A builder writes its report with `Verify: pending` and ends; the orchestrator writes the line and runs `verified`. A reviewer never runs one. The independent review may come before the full run, as in T17OS02, 03 and 06b: then one run covers builder and review. A review after it that changed code is followed by one run on the reviewed code (`verify <id> review`). `verify` starts nothing for content that has a finished run: a green one it takes over, also from another step when only `docs/` or `autobuild/` changed since; a red one it refuses until something changed, or until `again` is said for tests that pass alone.
  A stale tree, a missing run and another exit than 0 are refused as before.
- **Rules of 30 December 2026 in every brief**: tests are run by path, never by a vitest project; a node test file that opens the staff cron route starts and ends with fresh modules; a migration that replaces a function starts from its newest body (none is planned); a test beside the whole suite proves speed by counted work, not by a clock.
- **Required review of COORDINATION section 13**: the briefs of T17OS02, 03, 04, 07a, 08, 10 and 14 carry that line; the orchestrator chooses the reviewer.
- **KP2 is a `*.slow.test.ts`**, the repository's convention for measurements. The spec's name would run it in every `pnpm verify`; here it runs in the gates of T17OS11, 14, 17 and 20. T17OS11's DECISIONS line says the frequency differs from the spec.
- **K1 in the acceptance** runs as `pnpm kpi:k1 --gate` and the helper's `k1`, outside `accept:run`; its seconds against 240 are reported.
- **K3 "not worse"** is `pnpm kpi:k3:compare` against `main`.
- **Q17.26** (browser test) stays in `autobuild/UI_DEFERRED.md`; its three lines were there already.
- **A migration edited after it was applied**: T17OS01 and T17OS02 carry the commands to remake the local databases. They were run once on a trial `1700` (5 s) and removed again.

## Found in the spec and the design

1. T17OS05 alone cannot leave `pnpm verify` green (above).
2. "No frozen test is expected to change" (design section 6) does not hold: `packages/permissions/test/contract/system-importers.test.ts` holds the exact list and its count. T17OS07b, T17OS08 and T17OS10 change it, each with a record line.
3. The receipt's `legal_entity` is a system field that is empty until posting, but T14N accepts `{FY}` only with a *required* `legalEntity` field (T17OS04).
4. `set search_path = pg_catalog, tenant` (design 3.1) fails `definer-functions.test.ts`, which wants `pg_temp` last. T17OS01 writes it that way, as T15D does.
5. As designed, the line guard blocks a tenant's restore (A1). It judges the two app roles only.
6. A line save and the job, a placing or a posting lock line and header in opposite order and can deadlock (A2).
7. `net_total` has no tag in 3.1, against D9 (A4); `unknown_entity`, `unknown_org_unit`, `archived_org_unit` are missing in 4.3 (A6).
8. The design asks for no period check when a receipt is reversed. Built as designed, with a DECISIONS line for T17L.
9. `purchase_price` becomes readable for `sales`, who reads products (T15IS14): the design leaves it so; T17OS13 writes it into DECISIONS.
10. `accept:run --only verify,…` stops the full verify at 1,000 s, which it exceeds here; the acceptance runs it through the helper.
11. `node tools/checks/report.mjs` failed for a missing row `kpi:ai` in `docs/BUILD_REPORT.md`; in `main` at 4117a99956 it passes, so T17OS21 adds nothing for it.
12. Our own line guard `1700` has the hole T15D closed in `1515` (tenant move); T17OS02 repairs it (above).

## The helper, tested

`autobuild/steps/t17o-checks.mjs` ran again after all changes on good and bad samples in a throw-away repository, with a stand-in for `pnpm`: `ready` (nothing there, one need missing, not refreshed, option not settled, a protected path missing, unknown id, complete), the merge facts (no line, K1 too slow, good, a repeated `T17OS20a`), `verify`, `start`, `wait` and `verified` (second run refused, line missing, in bold with a list mark, other seconds, stale, only `docs/` changed, exit 1),
`k1`, `k4`, `base`, `docs` (untouched, filled, an old line removed). `beside`, and `verify` with the stand-in, also ran in the real worktree. Not run: `k1own`, `e2e`, `k6` since the first round, any long suite, and the merge commands of "The merge of a need".

**29 December 2026**, after the changes of that day: `verify`, `wait` and `verified` on a throw-away repository with a stand-in for `pnpm`: a red run, the same content refused, `again`, a pending line refused, a green run taken over by another step, a stale tree refused, the run after a review, wrong words. `ready` on an export of `main` with this branch's files over it: T17OS02, T17OS03 and T17OS06b pass; every other step fails for T15I, for its brief that is not refreshed, and for protected files that T15I or an earlier step brings;
and on an export of T15I's branch, where every need of T17OS04 to T17OS18 is found; what fails there is the export columns and T15D's closing section, which that branch does not have from `main` yet. Not run: any test, check or full verify of the product, for no product code was changed.

**30 December 2026**, after `ready` changed: on a throw-away clone whose commit has 37ba2e2da2 as a parent and holds the merged files with this folder over them: T17OS03, 04, 07a, 08, 10, 11, 14 and 17 pass (with an empty `recalc.ts`, which T17OS07a makes); a commit that is not merged is refused; T17OS21 is refused with T15I's form, with a `main` that lacks the archive and with an unknown commit, and passes with one that holds it. Not run: any test, check or full verify of the product.

## The critics' findings

The ids in these tables are those of the plan the critics read.

### Architecture

| Finding | Verdict | What changed |
| --- | --- | --- |
| A1 guard blocks a restore | applied, wider | T17OS01: every statement of a role other than `erp_client` and `erp_admin` passes, not inserts only: the design already excepts deletes, a restore may update, and T15D's plan does the same. Owner cases there, restore cases in T17OS02 |
| A2 deadlock of a line save | applied | T17OS03 brings "parent before line" only if T15D did not; line edits by a member in the tests of 07b, 08, 10 and KP4 |
| A3 consistency helper against T17OS09 | applied | `insertPostedReceipt` in T17OS06's `support.ts` |
| A4 `net_total` not tagged | applied | every money field of the four types is tagged `financial`, by a loop |
| A5 a repeat refused | applied | `claimCommand` decides first in 08, 09 and 10; the claim object of `fromOrder` is named; tests |
| A6 refusals no step defines | applied | `unknown_entity`, `unknown_org_unit`, `archived_org_unit` in 08, the receipt's warehouse in 10 |
| A7 `{FY}` option 3 | applied | expected route; both clauses; `packages/records` tests, contract tests and the option in the gate |
| A8 product reads in the change | applied | one `getMany` before the transaction, compared under the lock |
| A9 closing a closed order | applied | as the design: nothing to change, the row is answered |
| A10 viewer rule | applied | one rule, tested; money hidden, because T15I's plan hides it on invoices |
| A11 waiting enforced too late | applied | "How the run waits" (S1's order) |

### Step design

| Finding | Verdict | What changed |
| --- | --- | --- |
| S1 waiting spends attempts | applied | pause before the closing gate; reminder every 30 minutes |
| S2 precondition orders BLOCKED | applied | "change nothing, write no report and end" in all waiting briefs |
| S3 owed list is protected | applied, both ways | out of `protect`; commits added at one moment before T17OS22 |
| S4 K1 in the acceptance | applied | outside `accept:run`, seconds reported |
| S5 T17OS06a leaves the contract open | applied | signatures, input types and issue codes in the brief |
| S6 edited migration | applied | commands in 01 and 02, tried |
| S7 `Verify:` line too strict | applied | list mark, bold, backticks and full stop accepted; `verified` after the report |
| S8 missing `protect` path | applied | `ready` fails |
| S9 worktree recipe | applied | heading in DECISIONS, lines by step id, path fault repaired, "this wins", tried end to end |
| S10 grep hits comments | applied | comments are removed first |
| S11 search into a protected file | applied | narrowed, without `dist` and `node_modules` |
| S12 T17OS07 too large | applied | 07a and 07b |
| S13 `ready` and unknown ids | applied | free steps by name, a replacement has the needs of its base step, missing facts added |
| S14 endings of 18 and 20 | applied | 18 leaves `--reviewed` to the reviewer; 20 says BLOCKED for a failed suite |
| S15 checks that prove nothing | applied | `log-tables.mjs`; the `kpi:ai` row; a `Findings:` line in 18 |

### Model, effort, cost

| Finding | Verdict | What changed |
| --- | --- | --- |
| C1 Fable review | declined in part | no `fable` in `models`, no Fable review in T17OS18: the chain session's instruction to this track is opus high for every review. The owed list is corrected: T17OS13 added, 07 split, ten lines |
| C2 T17OS09 on Opus | applied | opus high |
| C3 K1 may be too slow at the start | applied | the merge line needs `K1 there`; with this track's own increase at 240 or more `ready` stops |
| C4 KP2 runs too seldom | applied, second choice | `.slow` stays; it runs in the gates of 11, 14, 15, 17, 18 and 20; the DECISIONS line says so |
| C5 T17OS11 measured beside another | applied | alone; pairs 14 with 12 and 15 with 16 |
| C6 needless dependencies | applied | 04 after 02 and 02a, 06 after 04 and 06a; pairs 03 with 04 and 13 with 06 |
| C7 T17OS07 too large | applied | as S12; 07b beside 09 |
| C8 unstated rule | applied | the `afterEach` rule in the briefs of the folder's test files; T17OS16 left the folder and compares its counters itself |
| C9 T17OS04 on Opus | applied | the option is settled at refresh; opus high stays while option 3 is expected, sonnet medium with 1 or 2 |
| C10 two settings | applied | 16 sonnet medium, review of 21 opus high |
| C11 long suites of T17OS20 | applied | `start` and `wait` for k1, k2, k3, k4, k6, a11y, e2e |
| C12 late briefs read too much | applied | `For the documents:` and `Open:` blocks; line ranges; quoted rules in 22 |

## Validate

30 December 2026, after the folding:
- `node autobuild/ab.mjs validate` in this folder: valid, 16 steps, 0 errors; its warnings name only protected files of T15I, there after the merge, and `recalc.ts`, made by T17OS07a.
- The same on the merged files: valid, 0 errors, 0 warnings.
- `node --check autobuild/steps/t17o-checks.mjs`: exit 0.
