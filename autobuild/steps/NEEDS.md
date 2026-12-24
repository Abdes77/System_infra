# Track T15I: what each step needs, the four merges, and work side by side

Read by the orchestrator, not by the build tool. State of 24 December 2026, 00:45 UTC: this branch has T15IS05a, 02a, 06a, 01a, 04a, 11a, 11b done and 16a written; 05b, 02b, 01b, 14 and 04 are written ahead ("Side by side"), and merges 1, 2a and 2b are rehearsed.
T15K `origin/claude/final-build-t15k`: paused in its acceptance; T15KS08 reviewed at `daeda956e`, its head is parked work. T15D `origin/claude/final-build-t15d`: T15DS01 to T15DS06 done and reviewed (`bdbe4e508`), T15DS07 written but not gated, 08 to 14 are briefs; it holds `main` `7e4746361`, **T12D**, T14F and T14N `378740928` whole.
`checks` below is `node autobuild/steps/t15i-checks.mjs`.

| Step, in plan order | Needs, beside earlier steps of this plan | Now? |
| --- | --- | --- |
| T15IS05a, 02a, 06a, 01a, 04a, 11a, 11b | none | yes |
| T15IS16a | none; **merge 1** after it | yes |
| T15IS05b | T15KS02 to T15KS06 (with T14K; there): `requirePack`, codes, registrations, stored VAT checks; **merge 2a** after it | no |
| T15IS02b | T15DS01, 02 only (there): `period_guard` reads `period_locks`; **merge 2b** after it | no |
| T15IS01b | T15DS02, 04, 06, 09; T14NS01 with T14F (through T15D): types on `rt_invoice*`, `legalEntity`, `{FY}`, number at posting | no |
| T15IS14 | T12DS03, 03a, 03b, 04, 05, 07b (in `main`); T15DS04: `actions` in a role, `store.allows`, delegation | no |
| T15IS04 | T15DS04, 06, 08; T15K | no |
| T15IS06, 07 | T15DS01 to 04, 06, 08, 09; T14NS01, 02; T12DS03b; T15K; **the three facts and the column below** | no |
| T15IS08 | T15DS04, 06, 08 and the fact "parent first"; `events.ts` of T15IS06 | no |
| T15IS09, 10 | T15DS03, 04, 08 | no |
| T15IS12, 13 | T15KS06 (`finance.tax.codes.list`, for 13); all of the above | no |
| T15IS15 | T15DS04 | no |
| T15IS16 | T15DS01 to 09, and T15DS12 for the `gap_free` rule; **merge 3** after it | no |
| T15IS17 to T15IS20 | every need **in `main`** | no |

## What T15D must hold: three facts and a column, at merge 2b

T15D has planned all of it (answered on 23 December). Each fact is shown by a test of T15D that the line `- T15I merge2b:` names; `checks needs` refuses the next steps without them, and without the column.

1. **`line tax code`** (T15DS08, `packages/records/test/documents/system-writes.test.ts`, titles `system write`): a line's system columns are written while the parent is a draft, and its user column `tax_code` with `fillEmpty: true` **only when it is empty**; the same rule for `buyer_*`, `due_date` and `currency` of the header. The code the rules decided goes into the **system column `posted_tax_code`**
   of `tenant.rt_invoice_line` (T15DS04, migration `1514_invoice_line_posted_tax_code.sql`), on every line; credits read that column.
2. **`parent first`** (T15DS06, `packages/records/test/documents/store-writes.test.ts`, titles `document locks`): a store write on a line locks the parent document before the line row, so a person's save and a posting or the job cannot deadlock.
3. **`period lock`** (T15DS03, built: `packages/server/test/finance/periods.test.ts`, titles `periods race`): a posting and `finance.periods.lock` wait for each other.

A fact missing when everything else is ready: do not merge 2b; tell T15D's session which one. Never repair T15D's files here. What else its functions ask of this track (the briefs say it where it is needed): all documents of a change locked first in ascending id order; one `record.*` event per written row, emitted by the caller; `readChildren` throws above 1,000 rows; `number_taken` from the header's write.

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
| 1 | **`daeda956e`** of `origin/claude/final-build-t15k` ("T15KS08: review"; rehearsed, see below) |
| 2a | `3b1fec3e1`, the commit `T15DS02: review` of `origin/claude/final-build-t15d` (not its head, when the head is half a step) |
| 2b | the first reviewed commit of `origin/claude/final-build-t15d` that holds **both** `T15DS09: review` and T15D's change of `PERIOD_AREAS` (below): it brings T12D, T14F and T14N |
| 3 | `origin/main`, with T14K, T15K, T14F, T14N, T15D and T12D in it |

**Merge 2b is one ref.** T15D's branch brings T12D, T14F and T14N with `main` `7e4746361`; nothing is taken from T12D's or T15K's branch for it. It is rehearsed on `89ce83e24` (T15DS06), with 32 conflicts resolved by rule. In place of the block below (`M` is `merge2b` in the scratchpad, or `autobuild/side/merge2b`):

```sh
bash $M/repeat.sh <that commit of T15D>   # leaves the merge open; stops and names a file it does not know: that one by hand
git apply $M/procedures-test.patch                           # T15K's list of finance.* procedures, with T15D's three pinned too
pnpm install && git add -A && pnpm contract:record           # append its lines to docs/DECISIONS.md
node tools/checks/frozen.mjs && git add -A && git commit --no-edit
```

Before it: `autobuild/reports/T15Imerge2a.review.md` exists and names `docs/contracts/tenancy.md` (the 2a line becomes a change record). And T15K's `packages/server/test/finance/hardening.test.ts` refuses the list `PERIOD_AREAS` that T15D's `finance/periods.ts` makes at load, so the full verify would be red on the merge. **Merge 2b waits for `T15DS09: review` and for that change.** T15D plans it in T15DS11 (`autobuild/state.json` of its head); ask it to take the two lines of `merge2b/periods-areas.patch` into T15DS08 or T15DS09, else wait for `T15DS11: review`. Ready when `git show <commit>:packages/server/src/finance/periods.ts | grep 'PERIOD_AREAS = \['` finds nothing. Neither the test nor T15D's file is changed here. Details: `side-MERGE2B.handback.md`.
Merge 1 stays at `daeda956e`: it is rehearsed and tested, and nothing before T15IS14 needs `main`. This is no merge 3: no `merge3` line and no K6 reading here.

**Merge 1 is rehearsed.** `bash /tmp/claude-0/s/794011199913/scratchpad/merge1/repeat.sh daeda956e86a63efd081f867cffb5eb1ed3afe67` does the block below up to the open merge and resolves the 17 known conflicts with `resolve.py`, which stops at a text that does not fit; go on at `git diff --name-only`. Every file with its reason: `side-MERGE1.handback.md` there.
When that folder is gone, the block and the rules below do the same by hand. Never resolve `packages/db/src/schema/tenant.ts` line by line (git mixes two tables): take the other side's file and add `invoicingSettings` at the end. The T15I section stays the last one of `docs/DECISIONS.md`. **Measure K1 soon after:** T15K alone read 235.4 s of 240 s.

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
- **Merge 2b, T15K beside T15D:** both made `packages/api-contract/src/contract/finance.ts` and `schemas/finance.ts`, `packages/server/src/procedures/finance.ts` and `packages/server/test/isolation-inputs/finance.ts`: keep the members of both. `packages/server-admin/test/restore/swap.test.ts`, `docs/contracts/tenancy.md`: both sides' entries. A period conflict answers `version`, T15K's and this track's `stale_version`: both stay.
  `packages/config/test/format/field-options.test.ts`: main's list of newer types and this track's list of `unique` fields are two rules of one test; keep both, and neither side's blanket line that forbids the other's field.
- **What git cannot see** (T15K's merge 2 had such a case): `audit.list` of `main` shows a reader the rows of an object kind it does not know as they are. `invoicing_settings` needs nothing, since every member reads the settings; the rows of T15IS06 to 10 have the kind `record`. Look for a new kind at every merge.
- A conflict in code neither list names: keep the other track's file and carry this track's lines in; a rule changed on both sides goes to the merge review.

After the last ref of the merge:

```sh
pg_ctlcluster 16 main start; pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test
node autobuild/steps/t15i-checks.mjs beside packages/db packages/api-contract/ packages/config packages/server/test/invoicing
node tools/checks/frozen.mjs --reviewed
```

After 2b also `beside packages/records packages/permissions packages/server/test/finance`: T15D's `1515_documents_repair.sql` replaces `period_guard` after 1520 was applied, so the tests of T15IS02b (in `packages/db`, above) must pass again. After 3 also `beside packages/server/test`, all of it.

**Rules `main` has gained, for merge 3** (24 December):
- `pnpm lint` refuses an unawaited promise in tests (`docs/HOWTO.md`, `noFloatingPromises`): await it in this track's tests, never switch the rule off.
- K1 runs with its own `tools/kpi/k1.vitest.config.ts`: take `main`'s. For this track's new file `part-15-invoicing.test.ts` run `pnpm kpi:k1:selftest --whole` once; a file it names goes into `FAULT_CASES` of `tools/kpi/k1-selftest.mjs`, or into `LEFT_OUT` with the reason.
- `.dependency-cruiser.cjs` has one entry per folder in `allowed`: keep `main`'s file and add only entries this track's folders lack there.

Then an independent review of the merge (Opus, high, an agent that sees only `git show --cc <merge commits>`), report `autobuild/reports/T15Imerge<n>.review.md`, ending with its `Open:` lines. Then the line in the T15I section of `docs/DECISIONS.md`, in this form:

- `- T15I merge1: origin/claude/final-build-t15k daeda956e merged; T15KS02 to T15KS08, T14K.`
- `- T15I merge2a: origin/claude/final-build-t15d 3b1fec3e1 merged; T15DS01, T15DS02.`
- ``- T15I merge2b: T15D <commit> merged; T12D, T14F, T14N and main 7e4746361 through it; line tax code: `packages/records/test/documents/system-writes.test.ts`, parent first: `packages/records/test/documents/store-writes.test.ts`, period lock: `packages/server/test/finance/periods.test.ts`.`` (look that each path and its titles are really there)
- `- T15I merge3: main <commit> merged; T15IMAIN <n> kB; K1 on main <s> s.`

Then compare the waiting briefs with the merged code (`## Plan changes needed` of the step just closed; "Names" below), correct briefs and `plan.json`, and go on:

```sh
node autobuild/ab.mjs replan && git push            # replan commits; only with corrections, else commit the lines yourself
node autobuild/steps/t15i-checks.mjs needs <next step>   # merges 1, 2a, 2b; after merge 3: ready
node autobuild/ab.mjs resume && node autobuild/ab.mjs next
```

- **T15DS09 reviewed already after T15IS05b:** do 2a and 2b as one pause (the T15D ref is then that of 2b), and write both lines; after T15IS02b just run `next`.
- **`next` was run too early:** the step's first check fails and names what is missing. `pause`, wait for its agent to end, do the merge, `resume`; the step's next attempt passes. In rescue: `retry`, or `replan` with a corrected step. Never `block`: that skips every later step.
- **Screens (board order 79, 23 December):** the rule "no new UI until the mock-ups" is over, but this plan gets no screen: the four T15I rows of `autobuild/UI_DEFERRED.md` are steps 1 to 5 of **TUI12** (chain C, `docs/design/part-59-screens-first-cut.md` in `main`), which starts when T15I is in `main`. So `main` is not merged earlier for the design; it comes at merge 3.
  When a screen track is in `main` by then, `packages/blocks/src/hooks.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx` and the lists of `packages/i18n` keep both sides' entries; `T15IMAIN` is read with those screens in it.
- **Merge 3, the start reading of K6**, with **every** merge of `main` (also a later one between two steps), alone on the machine:

  ```sh
  git worktree add --detach /home/user/t15i-main <the merged commit of main>
  cd /home/user/t15i-main && pnpm install --frozen-lockfile && K6_STEP=T15IMAIN pnpm kpi:k6
  grep '| T15IMAIN | K6 |' docs/KPI_LOG.md | tail -1 >> /home/user/System_infra/docs/KPI_LOG.md
  cd /home/user/System_infra && git worktree remove --force /home/user/t15i-main
  ```

  Only the row is carried over, not that worktree's `autobuild/kpi.json`. A later merge of `main` gets a new `merge3` line; the last one counts. When `main` alone is over K1's 240 s, tell the keeper of the chain before T15IS17: this track may only shorten its own files.

## Side by side

The build tool runs one step after another; other agents may build later steps meanwhile. These pairs share no file: **05a + 02a, 06a + 01a, 04a + 11a, 07 + 08, 12 + 13** (left: the step issued by `ab.mjs`; right: the side step). More was written ahead in practice, each on top of the ones before it (04a, 11a, 11b, 16a, 05b on a rehearsed merge 1):
allowed when the step needs nothing that is not yet written, its worktree holds every earlier step, and its agent knows that the review of an earlier step may send it back. A merge may be rehearsed there, but it counts only when made in the main checkout and reviewed.

1. Worktree and database cluster. `<port>` is free in `pg_lsclusters` (5434 and up); the cluster has the encoding of the main one, or sorting tests fail:

   ```sh
   git worktree add --detach /home/user/t15i-side-<id> HEAD && cd /home/user/t15i-side-<id>
   pnpm install --offline --frozen-lockfile
   pg_createcluster 16 t15iside<id> --port <port> --locale C.UTF-8 --encoding UTF8 && pg_ctlcluster 16 t15iside<id> start
   sed -i 's/:5432/:<port>/' .env.test                     # never in a patch
   SIDE_PORT=<port> . autobuild/side/env.sh                # in EVERY shell of the side agent, before any pnpm or node
   pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test
   ```

   `env.sh` sets `PGPORT` and loads `port.cjs`, which sends every Node connection meant for 5432 to `SIDE_PORT`: `packages/db/src/env.ts` has 5432 written into it, so `.env.test` and `PGPORT` alone reach the **main** cluster. When `env.sh` still names a `port.cjs` outside `autobuild/side`, correct that path first. Prove it once: `pnpm db:setup` with the main cluster's `pg_stat_activity` showing no new connection.
2. The steps already written but not committed in the main checkout come first, each as a local commit `local base: <id> (never pushed)` (its patch, then its `.lines` into `docs/DECISIONS.md`); a rehearsed merge likewise. So `HEAD` is the base and the side step's patch holds only its own files. When an earlier step changes in its review, the base commits are made anew.
3. There it runs **only its step's own tests**, each through the lock: `node autobuild/steps/t15i-checks.mjs side pnpm test <paths>`. No full verify, K1, K2, K4, K6, `kinv`, browser suite or `ab.mjs` (but `validate`). `side` waits while the left step holds the machine (`verify`, `beside`, K1, K4, K6 and the latency run take that lock themselves), so no timing is disturbed.
4. It ends with three files in the scratchpad and pushes nothing:
   - `t15i-side-<id>.patch`: `git add -A && git diff --cached --binary HEAD -- . ':!.env.test' ':!docs/DECISIONS.md' ':!autobuild' > …`, proved with `git apply --check -R`;
   - `side-<id>.lines`: the lines for `docs/DECISIONS.md` (rows for `autobuild/FABLE_OWED.md` in the hand-back);
   - `side-<id>.handback.md`: what was built and tested, deviations, and **notes for the main builder with the exact report lines the gate looks for** (`Verify: exit 0 in <n> s`, `K1 seconds: <n>`, every label of the brief's "Done when" word for word, `## Plan changes needed` where asked) and which of them only the main checkout can fill.
   `autobuild/side/gate.sh <next id>` keeps all of them on the branch, so a lost scratchpad costs nothing.
5. When `next` has issued the side step in the main checkout and the tree is clean: `git apply --index --3way <patch> && git reset -q`, append the lines, and give the step's builder the brief, the hand-back and one sentence more: "the code is there; read it against the brief, run the full verify, write the report". From here the step is like any other: **its one full verify, its gate and its review run in the main checkout.**
6. A migration goes to the main cluster only now (`pnpm db:migrate`, `--target test`). When no later step builds on the worktree any more: `pg_dropcluster --stop 16 t15iside<id> && git worktree remove --force /home/user/t15i-side-<id>`. The closing removes `autobuild/side`.
7. The left step fails or changes an interface the side step uses: the patch waits; when it no longer applies, the side step is built anew. A side step never holds up the left one.

## Track T15U beside this one

T15U (US sales tax) sent seven requests on 23 December; the briefs of T15IS04, 06, 08, 09, 12 and 13 hold what was taken. It may rely on: `preparePosting` and `writePosting` with a place between them; `claimCommand` only inside the change; `taxRowKey` and `basesOf` in `rows.ts`, `creditAmounts` only in `decideCredit` of `compute.ts`; a credit note's buyer from the credited invoice; a posting inside the change only with the engine `pack`.
Not taken: a computation handed into the change as finished. Posting computes from the rows it locked; when T15U hands one in, its step must bind it to the rows it was made from (system read against system read, else `stale_version`) and have that reviewed. Its steps may start on this branch: T15US05 after T15IS01b, T15US06 after T15IS04, T15US07 after T15IS13.

## Names the waiting briefs rely on

- T14K: `requirePack({ db }, entityId, 'invoicing')`, `applyPack`, `publishedSchemaIn(tx)`, `usePackRegistryForTests`, `usePackAppliersForTests`.
- T15K: `packCodesAt`, `taxFind`, `settingsOf`, `registrationsOn`, `checkVatNumber`, `storedVatCheck`, `finance.tax.codes.list`, reasons `stale_version`, `too_many`.
- T14N, T14F: `{FY}`, `perFieldId` on a field of type `legalEntity`, `money.numbering.list`, `money.numbering.setNext`, both behind the feature `money.numbering` (`gap_free` comes with T15DS12).
- T15D: `documentTypeOf`, `fieldOfColumn`, `typedTable`, `isSystemField` from `@erp/records/model`; `lockDocument`, `readChildren` (throws above 1,000), `writeSystemColumns(c, typeId, id, values, { expectedVersion?, fillEmpty? })`, `insertSystemRows`, `replaceSystemRows(c, typeId, parentFieldId, parentId, rows, keyOf)`, `takePostingNumber` (answers `{ fieldId, value }`, the caller writes it) from `@erp/records/system`;
  `assertPeriodOpen(tx, entityId, area, day, path)`; `tenant_fn.period_guard`; feature `finance.periods`; column `posted_tax_code`; lock order: every document of the change in ascending id order, lines, legal entity, counter.
- T12D: `TypeRule.actions`, `store.allows(typeId, key, recordId?)`, `covers`, `readOnlyPolicy`.
- Later tracks: T11F (`RETAINED_ON_DELETION`) and T12I (`retainOnErasure`): T15IS17 point 4, which may need the one platform migration 1522; confirm that number with the chain session when T11F is in `main`.
