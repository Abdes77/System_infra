# Track T15I: what each step needs, the four merges, and work side by side

Read by the orchestrator, not by the build tool. State of 23 December 2026: this branch `73dab2b50` (holds main `dac7efae5`); T15K `origin/claude/final-build-t15k` at
T15KS03a (carries T14K, finished); T14N `origin/claude/final-build-t14n` at T14NS01 (carries T14F); T15D `origin/claude/final-build-t15d` with its plan (`ba64dca9b`, the ids
below are that plan's, not its spec's) and nothing built; T12D `origin/claude/final-build-t12d-a`, finished. `checks` below is `node autobuild/steps/t15i-checks.mjs`.

| Step, in plan order | Needs, beside earlier steps of this plan | Now? |
| --- | --- | --- |
| T15IS05a, 02a, 06a, 01a, 04a, 11a, 11b | none | yes |
| T15IS16a | none; **merge 1** after it | yes |
| T15IS05b | T15KS02 to T15KS06 (with T14K): `requirePack`, codes, registrations, stored VAT checks; **merge 2a** after it | no |
| T15IS02b | T15DS01, 02 only: `period_guard` reads `period_locks`; **merge 2b** after it | no |
| T15IS01b | T15DS02, 05, 06, 08; T14NS01 with T14F (through T15D): types on `rt_invoice*`, `legalEntity`, `{FY}`, number at posting | no |
| T15IS14 | T12DS03, 03a, 03b, 04, 05, 07b; T15DS05: `actions` in a role, `store.allows`, delegation | no |
| T15IS04 | T15DS05, 06, 07; T15K | no |
| T15IS06, 07 | T15DS01, 02, 03, 05 to 08; T14NS01, 02; T12DS03b; T15K; **the three facts below** | no |
| T15IS08 | T15DS05, 06, 07 and the fact "parent first" | no |
| T15IS09, 10 | T15DS03, 07 | no |
| T15IS12, 13 | T15KS06 (`finance.tax.codes.list`, for 13); all of the above | no |
| T15IS15 | T15DS05 | no |
| T15IS16 | T15DS01 to 08, and T15DS10 for the `gap_free` rule; **merge 3** after it | no |
| T15IS17 to T15IS20 | every need **in `main`** | no |

## What T15D must hold: three facts of merge 2b

Ask its session early (the chain session passes them on). Each is shown by a test of T15D that the line `- T15I merge2b:` names; `checks needs` refuses the next steps without them.

1. **`line tax code`**: posting writes the user column `tax_code` of a line, and the job and the posting write it while the parent is a draft, in the same change. T15DS07 as planned allows user fields only in the one header call that sets `status` to `posted`; for a line it answers `InvalidChangeError`. **Still open.** (Header fields `buyer_*`, `due_date`, `currency`: covered by its title `system write`, "posting with user fields".)
2. **`parent first`**: a store write on a line (`create`, `update`, `remove`) locks the parent document **before** the line row, so that a person's save and a posting or the job cannot deadlock. T15DS06 as planned reads the parent in the transaction but does not say in which order; T15DS10 `flow race` asks that no deadlock error reaches a caller. **Still open**: wanted is a two-connection test in T15DS06.
3. **`period lock`**: a posting and `finance.periods.lock` wait for each other (entity row first on both sides). Planned in T15DS01 and T15DS03, title `periods race`. Expected to be satisfied.

A fact missing when everything else is ready: do not merge 2b; tell T15D's session which one. Never repair T15D's files here.

## Merge n, in exact commands

T15IS16a (merge 1), T15IS05b (2a), T15IS02b (2b) and T15IS16 (3) have kind `integrate`: when such a step passes, `ab.mjs` answers `milestone_closed` and issues nothing. **Never run `next` before the merge line exists.**

```sh
cd /home/user/System_infra
node autobuild/ab.mjs pause "merge <n>: waits for <needs>"      # writes state.json only
git add autobuild/state.json && git commit -m "T15I: paused for merge <n>" && git push
```

When the need is there (its steps committed on its branch **with** `<id>: review`, or its track in `main`: prefer `main`), with no agent running and a clean tree, **for each ref in turn**:

| Merge | Refs, in this order |
| --- | --- |
| 1 | `origin/claude/final-build-t15k` through T15KS06 |
| 2a | the commit `T15DS02: review` of `origin/claude/final-build-t15d` (not its head, when the head is half a step) |
| 2b | `origin/claude/final-build-t12d-a`, then the commit `T15DS08: review` or later of `origin/claude/final-build-t15d` (it brings T14N and T14F) |
| 3 | `origin/main`, with T14K, T15K, T14F, T14N, T15D and T12D in it |

```sh
git fetch origin
git merge --no-ff --no-commit <ref>                 # no ab.mjs command until this merge is committed
git checkout HEAD -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/steps
git cat-file -e HEAD:autobuild/PLAN_REVIEW.md 2>/dev/null && git checkout HEAD -- autobuild/PLAN_REVIEW.md || git rm -qf --ignore-unmatch autobuild/PLAN_REVIEW.md
git diff --cached --name-only --diff-filter=A HEAD -- autobuild/steps autobuild/failed | xargs -r git rm -qf --
git checkout --theirs -- autobuild/kpi.json docs/acceptance/suites.json 2>/dev/null   # only when they conflict
git diff --name-only --diff-filter=U                # the rest by the rules below, then git add
pnpm install                                        # writes the lock file; never edit it by hand
git add -A && pnpm contract:record                  # while the merge is open; append the lines it prints to docs/DECISIONS.md
node tools/checks/frozen.mjs && git add -A && git commit --no-edit
```

`contract:record` belongs to **each** merge before the next one starts: it reads the two parents of the merge in progress. Rules for conflicts (`autobuild/CHAIN.md` rules 4 to 8):

- **Both sides, in full:** `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md`, `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md`, `autobuild/{FABLE_OWED,FINDINGS,UI_DEFERRED,CHAIN*}.md`, every `autobuild/reports/*` (the frozen check reads the other track's).
- **Both entries, and the counts and titles that follow from them:** `packages/server/package.json`, `packages/db/src/tenant-tables.ts` and `schema/tenant.ts`, `packages/db/test/{tenant-rows,tenant-tables.test}.ts`, `client-role.extras.json`, `packages/config/src/features.ts` (`invoicing.core` last), the key list and title of `packages/api-contract/test/contract.test.ts`, both `index.ts` of the contract,
  `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`, `billing-stage/matrix.test.ts`, `isolation/world.ts`, `isolation-inputs/types.ts`, `system-importers.*`, `templates/crm/objects/roles.json`.
- A conflict in code neither list names: keep the other track's file and carry this track's lines in; a rule changed on both sides goes to the merge review.

After the last ref of the merge:

```sh
pg_ctlcluster 16 main start; pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test
node autobuild/steps/t15i-checks.mjs beside packages/db packages/api-contract/ packages/config packages/server/test/invoicing
node tools/checks/frozen.mjs --reviewed
```

Then an independent review of the merge (Opus, high, an agent that sees only `git show --cc <merge commits>`), report `autobuild/reports/T15Imerge<n>.review.md`, ending with its `Open:` lines. Then the line in the T15I section of `docs/DECISIONS.md`, in this form:

- `- T15I merge1: origin/claude/final-build-t15k <commit> merged; T15KS02 to T15KS06, T14K.`
- `- T15I merge2a: origin/claude/final-build-t15d <commit> merged; T15DS01, T15DS02.`
- ``- T15I merge2b: T12D <commit>, T15D <commit> merged; line tax code: `<path>.test.ts`, parent first: `<path>.test.ts`, period lock: `<path>.test.ts`.``
- `- T15I merge3: main <commit> merged; T15IMAIN <n> kB; K1 on main <s> s.`

Then compare the waiting briefs with the merged code (`## Plan changes needed` of the step just closed; "Names" below), correct briefs and `plan.json`, and go on:

```sh
node autobuild/ab.mjs replan && git push            # replan commits; only with corrections, else commit the lines yourself
node autobuild/steps/t15i-checks.mjs needs <next step>   # merges 1, 2a, 2b; after merge 3: ready
node autobuild/ab.mjs resume && node autobuild/ab.mjs next
```

- **T15D through T15DS08 and T12D ready already after T15IS05b:** do 2a and 2b as one pause, and write both lines; after T15IS02b just run `next`. T12D ready at merge 1: it may come in there; the line stays that of 2b.
- **`next` was run too early:** the step's first check fails and names what is missing. `pause`, wait for its agent to end, do the merge, `resume`; the step's next attempt passes. In rescue: `retry`, or `replan` with a corrected step. Never `block`: that skips every later step.
- **Merge 3, the start reading of K6**, with **every** merge of `main` (also a later one between two steps), alone on the machine:

  ```sh
  git worktree add --detach /home/user/t15i-main <the merged commit of main>
  cd /home/user/t15i-main && pnpm install --frozen-lockfile && K6_STEP=T15IMAIN pnpm kpi:k6
  grep '| T15IMAIN | K6 |' docs/KPI_LOG.md | tail -1 >> /home/user/System_infra/docs/KPI_LOG.md
  cd /home/user/System_infra && git worktree remove --force /home/user/t15i-main
  ```

  Only the row is carried over, not that worktree's `autobuild/kpi.json`. A later merge of `main` gets a new `merge3` line; the last one counts. When `main` alone is over K1's 240 s, tell the keeper of the chain before T15IS17: this track may only shorten its own files.

## Side by side

The build tool runs one step after another; a second agent may build the next step meanwhile. Only these pairs save time (a long build, no shared file): **05a + 02a, 06a + 01a, 04a + 11a, 07 + 08, 12 + 13** (left: the step issued by `ab.mjs`; right: the side step). All other steps run alone.

1. When the left step is issued, give the side agent its brief, its own worktree and its own database cluster:

   ```sh
   git worktree add --detach /home/user/t15i-side-<id> HEAD && cd /home/user/t15i-side-<id>
   pnpm install --frozen-lockfile
   pg_createcluster 16 t15iside --port 5434 && pg_ctlcluster 16 t15iside start
   sed -i 's/:5432/:5434/' .env.test && export PGPORT=5434      # in every shell of the side agent
   pnpm db:setup
   ```

2. There it runs **only its step's own tests**, each through the lock: `PGPORT=5434 node autobuild/steps/t15i-checks.mjs side pnpm test <paths>`. No full verify, K1, K2, K4, K6, `kinv`, browser suite or `ab.mjs`. `side` waits while the left step holds the machine (`verify`, `beside`, K1, K4, K6 and the latency run take that lock themselves), so no timing is disturbed.
3. It ends with a patch and its text, and commits nothing. Lines for shared append-only files (`docs/DECISIONS.md`, `autobuild/FABLE_OWED.md`) go in its answer under `Lines to append:`, not in the patch:

   ```sh
   git add -A && git diff --cached --binary HEAD -- . ':!.env.test' ':!docs/DECISIONS.md' ':!autobuild' > /home/user/t15i-side-<id>.patch
   ```

4. When `next` has issued the side step in the main checkout: `git apply --index --3way /home/user/t15i-side-<id>.patch && git reset -q`, append the lines, and give the step's builder the brief with one sentence more: "the code is there; read it against the brief, run the full verify, write the report". From here the step is like any other: **its one full verify, its gate and its review run in the main checkout.**
5. A migration goes to the main cluster only now (`pnpm db:migrate`, `--target test`). Then `pg_dropcluster --stop 16 t15iside && git worktree remove --force /home/user/t15i-side-<id>`.
6. The left step fails or changes an interface the side step uses: the patch waits; when it no longer applies, the side step is built anew. A side step never holds up the left one.

## Names the waiting briefs rely on

- T14K: `requirePack({ db }, entityId, 'invoicing')`, `applyPack`, `publishedSchemaIn(tx)`, `usePackRegistryForTests`, `usePackAppliersForTests`.
- T15K: `packCodesAt`, `taxFind`, `settingsOf`, `registrationsOn`, `checkVatNumber`, `storedVatCheck`, `finance.tax.codes.list`, reasons `stale_version`, `too_many`.
- T14N, T14F: `{FY}`, `perFieldId` on a field of type `legalEntity`, `money.numbering.list`, `money.numbering.setNext` (`gap_free` comes with T15DS10).
- T15D: `documentTypeOf`, `fieldOfColumn`, `typedTable`; `lockDocument`, `readChildren` (throws above its limit), `writeSystemColumns`, `insertSystemRows`, `replaceSystemRows(c, typeId, parentFieldId, parentId, rows, keyOf)`, `takePostingNumber` (answers `{ fieldId, value }`, the caller writes it) from `@erp/records/system`;
  `assertPeriodOpen(tx, entityId, area, day, path)`; `tenant_fn.period_guard`; feature `finance.periods`; lock order: document, its lines, legal entity, counter.
- T12D: `TypeRule.actions`, `store.allows(typeId, key, recordId?)`, `covers`, `readOnlyPolicy`.
- Later tracks: T11F (`RETAINED_ON_DELETION`) and T12I (`retainOnErasure`): T15IS17 point 4, which may need the one platform migration 1522; confirm that number with the chain session when T11F is in `main`.
