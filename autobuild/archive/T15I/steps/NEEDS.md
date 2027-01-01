# Track T15I: what the waiting steps need, the last merge, and the prepared drafts

Read by the orchestrator, not by the build tool. State of 30 December 2026: T15IS05a to T15IS17 (in plan order, 16b included) are done; the last merge is number 12, with `main` `ce3475a2dd` (T15D whole, its S5a included, since merge 8; TADY since merge 12). Waiting: T15IS17a, 17b, 18, 19, 20, in this order.
`checks` below is `node autobuild/steps/t15i-checks.mjs`.

| Step | Needs, beside earlier steps | There? |
| --- | --- | --- |
| T15IS10 | nothing more; one full verify at the end of T15IS10 | yes |
| T15IS12, 13, 15, 16 | T15IS10; one full verify at the end of T15IS16 | yes |
| T15IS16b | the column `service_place` and `servicePlace` in `packages/tax` | yes |
| T15IS17, 17b, 18, 19 | the line `- T15I merge3:` and the K6 row `T15IMAIN` ("Merge point 3"); one full verify for 16b, 17, 17a and 17b at the end of 17b, one of its own for 19 | after T15IS16 |
| T15IS17b (payments kept at a deletion) | **S5a of T15D** in the tree | yes, since merge 8 |
| T15IS20 | T15IS19 | - |

**One verify for a group:** until the run at the end of the group is green, nothing of its steps is reported outside this session (no message to the chain, no "done" on the board). Commits and pushes of the steps go on.

**Reviews:** T15IS06, 09, 10, 12, 16b, 17, 17a and 17b change money, permissions or isolation: `autobuild/COORDINATION.md` section 13 says on which reviewer their independent review runs. The plan cannot name that reviewer without letting a builder climb to it (`retry` after a block takes the top of `models`), so the orchestrator starts these review agents by hand as section 13 says. `ab.mjs` prints a reviewer and records none. No builder runs there, also not at a retry or a rescue. Afterwards add `done <date>` to the step's row in `autobuild/FABLE_OWED.md`; the row stays, the gate looks for it.

## Posting waits for what a deletion keeps

**Hard rule:** T15I switches posting on for a workspace only when T15D's step S5a (in `main` since `5067f0a71`) and T15IS17b are in `main` and released on every server; before that a deleted workspace loses its posted invoices or their payments. `invoicing.payments.record` is released to nobody before T15IS17b. S5a and S5b: `autobuild/handoff/T15D/S5.brief.md` on `origin/claude/final-build-t15d-f`. The track itself may reach `main` earlier, since `invoicing.core` is in no plan.
- S5a keeps the posted documents with lines, tax rows and files. This track adds `tenant.invoicing_payments` alone (T15IS17b).
- `checks retention` is red until T15IS17b is built. Run it after every merge from then on.

## Merge point 3, after T15IS16

T15IS16 has kind `integrate`: when it passes, `ab.mjs` answers `milestone_closed` and issues nothing. **Never run `next` before the line `- T15I merge3:` exists.**
- **Merge `origin/main` only when** it holds something more this track needs; T15D came with merge 8. Otherwise the merge happens at closing.
- **Without a merge** the line names the newest `main` this branch holds: `- T15I merge3: main ce3475a2dd (held since merge 12, no new merge); T15IMAIN <n> kB; K1 on main <s> s.` The K6 start reading is then taken on `ce3475a2dd` too (or on the commit of a later merge), the last merged commit without this track.
- **With a merge** it names the merged commit of `main`, and the reading is taken on that commit.
- Every later merge of `main` gets a new reading and a new line; the last one counts. **Owed since merge 12:** the row and the line in the tree are of `b7b7de539b` (350.03 kB); `ready` does not see that, it only finds that both agree.

The start reading of K6, alone on the machine:

```sh
git worktree add --detach /home/user/t15i-main <commit>
cd /home/user/t15i-main && pnpm install --frozen-lockfile && K6_STEP=T15IMAIN pnpm kpi:k6
grep '| T15IMAIN | K6 |' docs/KPI_LOG.md | tail -1 >> /home/user/System_infra/docs/KPI_LOG.md
cd /home/user/System_infra && git worktree remove --force /home/user/t15i-main
```

Only the row is carried over, not that worktree's `autobuild/kpi.json`. When `main` alone is over K1's 240 s, tell the keeper of the chain before T15IS17: this track may only shorten its own files.

## A merge, in exact commands

With no agent running and a clean tree; `node autobuild/ab.mjs pause "merge: <why>"` first when a step could be issued.

```sh
git fetch origin
git merge --no-ff --no-commit <ref>                 # no ab.mjs command until this merge is committed
git checkout HEAD -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/steps
git cat-file -e HEAD:autobuild/PLAN_REVIEW.md 2>/dev/null && git checkout HEAD -- autobuild/PLAN_REVIEW.md || git rm -qf --ignore-unmatch autobuild/PLAN_REVIEW.md
git checkout MERGE_HEAD -- $(git diff --name-only --no-renames --diff-filter=D MERGE_HEAD -- autobuild/steps autobuild/failed)   # run files of other tracks that main holds stay (order 1075)
git checkout MERGE_HEAD -- autobuild/archive && git diff --stat MERGE_HEAD -- autobuild/archive   # git follows main's move of a closed track's plan.json, state.json, SPEC and PLAN_REVIEW and writes ours there (merge 12); must print nothing
git checkout --theirs -- autobuild/kpi.json docs/acceptance/suites.json 2>/dev/null   # only when they conflict
git diff --name-only --diff-filter=U                # the rest by the rules below, then git add
pnpm install                                        # writes the lock file; never edit it by hand
git add -A && pnpm contract:record                  # while the merge is open; append the lines it prints to docs/DECISIONS.md
node tools/checks/frozen.mjs && git add -A && git commit --no-edit
```

`contract:record` belongs to **each** merge before the next one starts: it reads the two parents of the merge in progress. Rules for conflicts (`autobuild/CHAIN.md` rules 4 to 8):

- **Both sides, in full:** `docs/DECISIONS.md` (the T15I section stays the last one), `docs/KPI_LOG.md`, `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md`, `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md`, `autobuild/{FABLE_OWED,FINDINGS,UI_DEFERRED,CHAIN*}.md`, every `autobuild/reports/*` (the frozen check reads the other track's).
- **Both entries, and the counts and titles that follow from them:** `packages/server/package.json`, `packages/db/src/tenant-tables.ts` and `schema/tenant.ts` (never line by line: git mixes two tables), `packages/db/test/{tenant-rows,tenant-tables.test}.ts`, `client-role.extras.json`, `packages/config/src/features.ts`, the key list and title of `packages/api-contract/test/contract.test.ts`, both `index.ts` of the contract, `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`, `billing-stage/matrix.test.ts`, `isolation/world.ts`, `isolation-inputs/types.ts`, `system-importers.*`, `templates/crm/objects/roles.json`, `packages/blocks/src/hooks.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx`, the lists of `packages/i18n`.
- **`main`'s side:** everything of T15K, `tools/kpi/k1.vitest.config.ts`, `.dependency-cruiser.cjs` (add only entries this track's folders lack there).
- **What git cannot see:** `audit.list` shows a reader the rows of an object kind it does not know as they are. The rows of this track have the kind `record`. Look for a new kind at every merge. So is a new required member of a list this track fills (`changed` of `RETAINED_ON_DELETION`).
- A conflict in code no list names: keep the other track's file and carry this track's lines in; a rule changed on both sides goes to the merge review.

After the merge:

```sh
pg_ctlcluster 16 main start; pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test
node autobuild/steps/t15i-checks.mjs beside packages/db packages/api-contract/ packages/config packages/records/test/index-plan-statements.test.ts packages/server/test   # all of packages/server/test
node autobuild/steps/t15i-checks.mjs retention   # from T15IS17b on
node tools/checks/frozen.mjs --reviewed
```

- `pnpm kpi:k1:selftest --whole` is owed once, since `part-15-invoicing.test.ts` exists: a file it names goes into `FAULT_CASES` of `tools/kpi/k1-selftest.mjs`, or into `LEFT_OUT` with the reason.
- An independent review of the merge (an agent that sees only `git show --cc <merge>`), report `autobuild/reports/T15Imerge<n>.review.md`, ending with its `Open:` lines. Then the merge's line in the T15I section of `docs/DECISIONS.md`.
- Compare the waiting briefs with the merged code, correct them and `plan.json`, then `node autobuild/ab.mjs replan && git push`, `node autobuild/ab.mjs resume` and `next`.

**`next` was run too early:** the step's first check fails and names what is missing. `pause`, wait for its agent to end, do what is missing, `resume`; the next attempt passes. Never `block`: that skips every later step.
**Screens (board order 79):** this plan gets none. The four T15I rows of `autobuild/UI_DEFERRED.md` are steps of **TUI12**, which starts when T15I is in `main`; no new row.

## The prepared drafts in `autobuild/side`

T15IS06, 07, 09, 10, 12, 13 and 15 are written ahead as `t15i-side-<id>.patch` with `side-<id>.lines` (for `docs/DECISIONS.md`) and `side-<id>.handback.md` (T15IS12 has no hand-back). They were made before merge 5; newer ones for T15IS10, 12, 13, 15, 16, 16b and 17 stand in `drafts6`. On merge 11 those of T15IS16b and 17 no longer apply plainly (17 only in `docs/THREAT_MODEL.md`); the others are used up. The brief counts where a draft differs: that of T15IS17 was made before S5a came and before T15IS17b was split off, so leave out its line that waits for S5a.

1. When `next` has issued the step and the tree is clean: `git apply --index --3way <patch> && git reset -q`, append the lines, and give the builder the brief, the hand-back and one sentence more: "the code is there; read it against the brief, run the checks of the Gate note, write the report". Gate and review run as for any other step.
2. Conflicts to expect: 06 (`autobuild/FABLE_OWED.md`, `tools/contract-frozen.json`), 10 (`billing-stage/matrix.test.ts`), 13 (`en.json`, `ar-XB.json`, `packages/i18n/src/init.ts` and its test, `RuntimeDataProvider.tsx`, `packages/runtime/src/data/index.ts`). The others apply by git's word only; nothing was compiled on this tree.
3. The CONTRACT lines of 06 and 10 have old hashes: leave them out and run `pnpm contract:record` again. Leave out the line "OPEN CONDITION" of `side-T15IS06.lines` (tax rule 4 is in the tree).
4. A side agent runs its tests through `checks side ...`; no full verify, K1, K2, K4, K6, latency or browser run there. `autobuild/side/gate.sh` names an old folder and the old branch: do not use it as it is. The closing removes `autobuild/side`.

## Track T15U beside this one

T15U (US sales tax) sent seven requests on 23 December; the steps done and the briefs of T15IS06, 09, 12 and 13 hold what was taken. It may rely on: `preparePosting` and `writePosting` with a place between them; `claimCommand` only inside the change; `taxRowKey` and `basesOf` in `rows.ts`, `creditAmounts` only in `decideCredit` of `compute.ts`; a credit note's buyer from the credited invoice; a posting inside the change only with the engine `pack`.
Not taken: a computation handed into the change as finished. Posting computes from the rows it locked; when T15U hands one in, its step must bind it to the rows it was made from (system read against system read, else `stale_version`) and have that reviewed. Its step T15US07 may start on this branch after T15IS13.

## Names the waiting briefs rely on

- T14K: `requirePack({ db }, entityId, 'invoicing')`, `applyPack`, `publishedSchemaIn(tx)`, `usePackRegistryForTests`, `usePackAppliersForTests`.
- T15K: `packCodesAt`, `taxFind`, `settingsOf`, `registrationsOn`, `checkVatNumber`, `storedVatCheck`, `finance.tax.codes.list`, reasons `stale_version`, `too_many`.
- T14N, T14F: `{FY}`, `perFieldId` on a field of type `legalEntity`, `money.numbering.list`, `money.numbering.setNext` (refusal `gap_free`), both behind the feature `money.numbering`.
- T15D: `documentTypeOf`, `fieldOfColumn`, `typedTable`, `isSystemField` from `@erp/records/model`; `lockDocument`, `readChildren` (throws above 1,000), `writeSystemColumns(c, typeId, id, values, { expectedVersion?, fillEmpty? })`, `writeSystemRows(c, typeId, rows, { fillEmpty? })` (up to 1,000 rows of one document), `insertSystemRows`, `replaceSystemRows(c, typeId, parentFieldId, parentId, rows, keyOf)`, `takePostingNumber` (answers `{ fieldId, value }`, the caller writes it) from `@erp/records/system`;
  `assertPeriodOpen(tx, entityId, area, day, path)`; `tenant_fn.period_guard`; feature `finance.periods`; column `posted_tax_code`; lock order: every document of the change in ascending id order, lines, legal entity, counter.
- T12D: `TypeRule.actions`, `store.allows(typeId, key, recordId?)`, `covers`, `readOnlyPolicy`.
- Deletion and erasure: T15D's S5a (kinds `documents`, `documentfiles`) and T12I (`retainOnErasure`): the payments by T15IS17b, with the one platform migration 4175 (it writes the whole list of kinds, so it must be above every such migration in `main`, 4172 at merge 12; look again before T15IS17b and at each merge after it). T18L (`4174`, `ledgeraccounts`) and T16C (`4179`, `stockledger`) write the whole list too, without `payments`: whoever comes to `main` later writes the list of all, under a higher number. The patch `t15i-T15IS17b.on-merge9.patch` no longer applies plainly and has the old number, the mark by T15IS17 point 4.
