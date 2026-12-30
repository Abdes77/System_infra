# TUI05, independent second look (fable-1): the reader's rights, the checks of the draft, the merge of main

Tree: the merge `1aa6c7b3d` of `origin/main` 0f415bde3 into the track (first parent the track, second main), plus my three uncommitted changes. I formed my view from the code, the contract and my own runs, and read the earlier review reports only afterwards.

Verify: shared run, not run yet

## Verdicts

| Subject | Verdict |
| --- | --- |
| 1. Rights of the reader of a proposed page (`resolveProposed`, its use in `packages/builder/src/assist`) | Good after one repair. One low fault in the function, not reachable through today's AI help; repaired with tests. One guard had no test; test added. |
| 2. The draft's rules for checks (`draftPolicy`, `formulas.check`, `workflows.check`) | Good. No new way to learn a hidden or foreign thing. TUI05-F1 and F2 tell slightly more than written (below); F3 is as written. |
| 3. The merge | Good. Nothing lost, doubled or changed; no joined fault. One low note on main's own code. |

## Subject 1

### Finding S1-A, low, repaired: a role the proposal makes a member's role again could hide a field that the browser kept drawing

- Where: `packages/config/src/resolve.ts`, `resolveProposed`, at `const heldRoleIds = drawn.heldRoleIds.filter(...)` (line 1125) and the field list made from it (before: `afterTypes`, from the held roles only).
- What: in a full preview the server holds a role for the proposed stack when the person is assigned it and the proposal makes it a member's role (a removal undone, a portal role turned back, a new role). The browser is not told who is assigned and held only the roles of the server's answer for the draft. `buildAccessPolicy` hides a field only when every held role that reads the type hides it (`packages/permissions/src/policy.ts:326-330`, permissions.md 2.3), so where none of the held roles reads a type (they may only create), the role that comes back hides a field that only the draft has. The server's preview leaves it out; the browser drew it, marked and empty, and kept it on pages and in formulas.
- What it shows: the name and definition of a field that only the draft has. Never a value, never a field of the published version (those come from the server's answer).
- Reach: not through today's AI help. `proposeDraftOps` keeps no operation that touches a role (`packages/server/src/ai/builder-help.ts:598`, `k !== 'role'`; `opKinds` takes the true kind of an entry), and both producers of a proposal (`procedures/ai-builder.ts:99`, `server-admin/.../templates-ai.ts:53`) go through it. So this is a fault of the function against its own claim ("can only take away", docs/DECISIONS.md line 10915) and its tests, which already feed it role operations. The same person can also read the whole draft through `builder.draftGet` (TUI05-F4, recorded).
- How proven: my own comparison with `resolvePreview(proposed).drawn` (seed 102052: a role added by the proposal that the person is assigned); then four new tests that fail on the code before (restore of a removed template role; the same when not assigned; a new role; a portal role turned back).
- The third review of TUI05S23 named the audience form and left it ("the browser cannot know"). It cannot know, but it can take the side that shows less.
- Repair (`resolve.ts`, about 25 lines in `resolveProposed`): in a full preview, a field counts only when it also shows with each role that is a member's role after the proposal and was not one in the draft, added one at a time to the roles held. One at a time is enough (what several hide together, each hides alone). A member's role of the draft that the server's answer does not hold is not assigned, so it is not asked. For a proposal that touches no role, which is every proposal today, nothing changes.
- My first form of the repair asked only roles with a known id. It left seed 102052 and let two planted faults pass, so I widened it and added the tests.

### A guard without a test, test added

`if (full && was === undefined) shownKeys.add(f.key);` (`resolve.ts:1216`): with `full &&` removed, all 63 tests of the file passed. For a person who may not publish, the key of a new field of the proposal would then explain a word of a formula that may be the key of a hidden field the draft removed without a trace. New test: "a new field of the proposal and the words of a formula, pages only". It passes on the code as built and fails with the fault.

### The questions asked

- **Values:** never from `resolveProposed`. The proposed page reads records through the read-only preview client (`previewApiFor({})` in `assist/proposed-api.ts`; no `apiFor`, so no live action and no "View as"); the server answers under the published policy.
- **Names and hidden fields:** in 11,321 random worlds where the draft removes no published field, the answer never held more than the server's (after the repair: 0; before: 1, S1-A). No field the published policy hides was ever listed in `recordTypes`, in either run.
- **Moved or remade fields:** with drafts that remove published fields, 43 of 11,323 answers hold more. All are the two gaps recorded in docs/DECISIONS.md (lines 10911 to 10922): the key of a hidden field that the draft removed without a trace is used again by a shown field, and the draft itself gave such a field's id to an object of another kind (4 cases; the only ones where a page names the id of a hidden published field). I sorted 12 by hand; the run without removals has none, which covers the rest. Not worse than written.
- **Roles not held:** a role the proposal removes is no longer held (fault planted: caught). A role it brings back: S1-A.
- **Portal roles:** a full preview holds no portal role of the proposal, and an answer without a `config.*` grant draws nothing (both faults planted: caught).
- **The member's own access policy:** it reaches the browser only through the server's answer, already cut by `withinMember`; `resolveProposed` takes types, access and fields from that answer. Read, and covered by the existing tests of the file.
- **Another person signs in:** `assist/entry.tsx` drops the proposal (`see`, `isAsker`, on focus and visibility). Read.

## Subject 2

- **Published things:** wherever the draft moves, rewrites or retypes a field or type the published version holds, the check judges it by id against the published effective policy (`draft-policy.ts`, `keptBack`, `hiddenFor`). A check never reads a record. Every read is of the caller's tenant (`t.db`, `loadConfigInput(t.db.tenantId)`); `loadPublished` reads the version pointer on each call. An unsettled draft hides more, never less.
- **My attack** (throw-away, 6,000 random worlds on `draftPolicy`, `visibleSchema`, `formulaCheck`, `workflowCheck`): a published hidden field, a type the person does not read, and an id that is no published field were never answered differently from nothing, outside two known classes: TUI05-F1 (376 cases) and the template workflow exemption (46 cases, design part 8, 2.26, recorded).
- **Planted faults:** 19 in `draft-policy.ts`, `formulas.ts` and `workflows.ts`, one at a time: all 19 turn a test red.
- **TUI05-F1 and F2, slightly worse than written, still no value:** `formulas.check` with purpose `showWhen` also returns the translated expression (`procedures/formulas.ts:193-196`), which holds the field's id; and for a choice field a guessed text is confirmed as one of its options, because options resolve by id or label. Read, not run.
- **TUI05-F3:** `procedures/webhooks.ts` (`checkedInput`, `roleIssues`, used by `create` and `update`) is as written. `update` has the same two answers as `create`.
- Older than the track, unchanged: a support session is checked as staff (the whole draft).

## Subject 3

- **Lost, doubled, changed:** the tree of `git merge-tree --write-tree HEAD^1 HEAD^2` differs from the merge only in the three files with conflicts, by their three marker lines each. In `autobuild/FINDINGS.md`, `docs/DECISIONS.md` and `docs/KPI_LOG.md` no line of either side is gone, none is doubled (repeated lines 77, 4 and 29, the same on both sides and after), none comes from neither side; the track's lines stand before main's. No code file was changed by both sides.
- **Frozen files:** the track changed none and not `tools/contract-frozen.json`; main changed `docs/contracts/tenancy.md` with its hash; the merged manifest is main's. `--only check` passes.
- **Joined behaviour:** main's repair (PR 243: `featureIssueWithHistory`, `historyIds`, `lastHeld`, a check that may return a promise) is called from `builder.draftApply`, the two stores and `proposalJudge` only. The track calls none of them: a proposal reaches the draft through `store.applyProposal` and `builder.draftApply`, so main's check decides. Main changed no file that the track's checks or proposals read (`workflows/`, `procedures/formulas.ts`, `procedures/workflows.ts`, `resolve.ts`, `preview.ts`, `ops.ts`, `format/`, `permissions`, `loader.ts`, `packages/builder/src`). The track's `assistant/screens.ts` and `screen-versions.ts` take only `CatalogueEntry`, `blockTypesOn` and `settingsSchema` from `builder-help.ts`, which main did not change.
- **Note S3-A, low, main's code, read not run:** `proposalJudge` gives `featureIssue` no history (`builder-help.ts:433`; the comment argues for `add` only). `historyIds` (`config-edit-rules.ts:571-577`) also asks for the history of a `restore` or `update` of an id the published document holds only as removed. With `access.rules` off such a proposal can pass the judge and then be refused by `builder.draftApply` (`feature_off`). The store decides, so nothing is written that should not be; the person sees a refusal after "Apply". For the owner of PR 243.

## Changed by me (uncommitted)

- `packages/config/src/resolve.ts`: the repair of S1-A and one sentence of the function's comment.
- `packages/config/test/resolve-proposed.test.ts`: seven tests (70 now, 63 before); none changed or loosened.
- `docs/DECISIONS.md`: one line at the end.

No frozen contract file changed. Nothing copied from elsewhere. `autobuild/FABLE_OWED.md` is not mine to write: its row for TUI05S23 can say that this look is done.

## Not done

- The full `pnpm verify` and every browser test (the task excludes them).
- No run through the API for subject 2 beyond the existing test files; my attack is on the pure functions.
- S3-A and the two additions to F1 and F2 are read, not run.

## What I ran

Everything that runs tests, a type check or a check went through `node autobuild/steps/tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh fable1 ...`.

| Command | Exit | Result |
| --- | --- | --- |
| `npx vitest run` resolve-proposed, `config/test/server/last-held`, formulas-draft-types, check-draft-rights, `packages/builder/test/assist` (before any change) | 0 | 11 files, 552 tests passed |
| Own comparison of `resolveProposed` with `resolvePreview(...).drawn`, drafts that remove published fields, before the repair | 1 | 11,323 worlds, 6,776 equal, 44 with more; the exit is my own 5 s test limit, the results were written |
| The same after the repair, limit raised | 0 | 11,323 worlds, 6,776 equal, 43 with more (the recorded gaps) |
| The same without such removals, before the repair | 0 | 11,321 worlds, 6,794 equal, 1 with more (seed 102052) |
| The same without such removals, after the repair | 0 | 11,321 worlds, 6,794 equal, 0 with more |
| Dump of 12 seeds for reading by hand | 0 | 1 test |
| Own attack on `draftPolicy`, `visibleSchema`, `formulaCheck`, `workflowCheck` | 0 | 4 tests, 6,000 worlds, no new class |
| 27 faults in `resolve.ts`, one at a time, against resolve-proposed (before my tests) | 0 | 26 caught, 1 not (the guard above) |
| resolve-proposed with my tests on `resolve.ts` of HEAD | 1 | 4 failed, 66 passed (70) |
| resolve-proposed with my tests on the repair | 0 | 70 passed |
| 6 faults in the repair and the guard, one at a time | 0 | 6 caught |
| 19 faults in `draft-policy.ts`, `formulas.ts`, `workflows.ts`, one at a time, against formulas-draft-types and check-draft-rights | 0 | 19 caught |
| `node tools/verify.mjs --only typecheck` (final tree) | 0 | |
| `node tools/verify.mjs --only lint` (final tree) | 0 | |
| `node tools/verify.mjs --only check` (final tree) | 0 | 41 checks |
| `npx vitest run packages/config/test packages/builder/test/assist` (final tree) | 0 | 72 files, 2,043 tests passed |
| `npx vitest run` of `server/test/ai/builder-help`, `builder-help-matrix`, `ai-builder`, `permissions/ai-builder-grants`, `builder-grants`, `block-roles`, `procedures/builder-access-rules`, `builder-portal-roles`, `formulas-draft-types`, `workflows/check-draft-rights` (final tree) | 0 | 10 files, 404 tests passed |
| `npx biome check --write` on the two changed code files (outside the wrapper) | 0 | no fixes |
| `git merge-tree --write-tree HEAD^1 HEAD^2`, `git diff` of both parents, line counts of the three joined files | 0 | as in subject 3 |

An intermediate run of the first form of the repair (3 of 5 new tests red before, 68 green after, 2 of 5 planted faults not caught, seed 102052 still with more) is replaced by the rows above. Two of my queued commands vanished while waiting for a place and were started again; I stopped two doubled runs of my own by their process ids. Nothing of mine is running.

## What I read

- Rules and contract: `ahead-rules.md` (both parts), `CLAUDE.md`; `docs/contracts/configuration.md` 5, 6, 7.3 to 7.16, 8; `docs/contracts/permissions.md` 1.3 to 2.9; `docs/DECISIONS.md` lines 10911 to 10922 and its end; `autobuild/FINDINGS.md` TUI05-F1 to F5; `docs/HOWTO.md` 411 to 430; `autobuild/steps/tui05-checks.mjs` (head), `tui05-iso.sh`, `tui05-iso-inner.sh`.
- Subject 1: `packages/config/src/resolve.ts` (whole), `format/stack.ts` (`rolesOf`), `format/schema.ts`, `server/loader.ts`; `packages/permissions/src/policy.ts` 296 to 350; `packages/builder/src/assist/` `proposed-api.ts`, `ProposedPage.tsx`, `ProposalView.tsx` (head), `held.ts`, `entry.tsx`, `AssistPanel.tsx` (1 to 140), `apply.tsx`, `validate.ts`; `packages/builder/src/store.ts` (`propose`, `applyProposal`), `preview/Preview.tsx` (1 to 150); `apps/client/src/api.ts` 150 to 210; `apps/admin/src/routes/templates/source.ts`, `apps/admin/src/views/tenants/config-source.ts`; `packages/config/test/resolve-proposed.test.ts` (most of it).
- Subject 2: `packages/server/src/workflows/draft-policy.ts` (whole), `caller-holder.ts`, `publish-check.ts`; `procedures/formulas.ts` (check), `procedures/workflows.ts` (`visibleSchema`, `unchangedTemplate`, `workflowCheck`, `draftHolder`), `procedures/webhooks.ts` 113 to 250; `packages/server/test/workflows/check-draft-rights.test.ts` (1 to 420), `test/procedures/formulas-draft-types.test.ts` (parts).
- Subject 3: main's whole change (`git diff HEAD^1 HEAD`) to `packages/config/src/server/contract.ts`, `object-store.ts`, `tenant-store.ts`, `packages/server/src/config-edit-rules.ts`, `procedures/builder.ts`, `ai/builder-help.ts`; `builder-help.ts` 425 to 640 and `config-edit-rules.ts` (`opKinds`, `historyIds`) as merged; the track's change to `packages/runtime/src/data/views.ts`; the file lists of both sides; the three joined files by line.
- Afterwards, to compare: `autobuild/reports/TUI05S23.review.md` (all three reviews), and the findings of `TUI05S24.review.md`, `TUI05S11b.review.md`, `TUI05S11c.review.md`, `TUI05-merges.review.md`. They agree with mine except S1-A (named there, left open) and the guard without a test.
