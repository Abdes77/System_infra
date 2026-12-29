# TUI05: review of the merge of main 5067f0a71, and of S19, S26, S27, S29 picked onto it

Verdict: the merge is sound with the repairs below. No hidden field or type becomes visible and no permission check is lost.
Verify: shared run, not run yet

Only the joins were reviewed; the work of main and of the track had its own reviews.

## Findings

| # | Severity | Finding | Change |
| --- | --- | --- | --- |
| 1 | medium | `packages/builder/src/forms/ExprEditor.tsx`: another language started the editor again from the stored condition (main's rule), while this track holds an amount without a currency back as "not saved yet". Both together lost what was typed: the amount, every line only begun, a changed line beside it, and text in the JSON view, without a word. `ConditionEditor` had been given the right behaviour in the merge, this editor not | merge commit: the lines are written anew by `linesIn` and kept; an amount that has one reading in the new language is handed on; the JSON text stays. Four tests in `packages/builder/test/condition/language.test.tsx`, three of which are red with the old code |
| 2 | low | `packages/builder/src/formulas/shown.ts` (S27): main now also hides a field whose default reads a hidden field. S27 asks the server again only about calculated fields, so a published field with such a default in the draft stayed in the lists, and the check then refused its name. No leak: the name is published to that person | S27's commit: fields with a default are asked about too, and a changed default asks again. One test in `shown.test.tsx` |
| 3 | low | Nothing proved that a refused publish says main's words with the names of the draft loaded after it, the part of `store.ts` where S27 and main meet. The code is right | merge commit: `packages/builder/test/store/refused-publish.test.tsx`, two tests |
| 4 | low | Nothing proved that the name of the button that takes a condition away writes the amount in the person's language | merge commit: two lines in `language.test.tsx` |
| 5 | low | `docs/ARCHITECTURE.md` (`workflows.check`) and the head of `check-draft-rights.test.ts` did not say that a field only the draft has is known only with the feature `builder` | merge commit |

Also in the merge commit, as ordered: `'main 5067f0a71': 0.08` in `MERGED_KB` of `autobuild/steps/tui05-checks.mjs`; the merger's report says the file was not touched, which was true when it was written. `docs/DECISIONS.md`: the merge's line on the language says "in both editors"; one new line for S27.

## The six points

1. **`draftPolicy`.** One definition; `draft-policy.ts`, `formulas.ts`, `formula-publish.ts` and `publishing.ts` equal main's. Its callers are `formulas.check`, `formula-publish.ts` and `workflows.check` (`draftHolder`), which passes `builder` and `settled` as `formulas.check` does. Each guard was taken out alone, all red: see the table. The four cases of `check-draft-rights.test.ts` are main's intended behaviour, not a weakened test: main decided it for TUI05-F1 and F2 (commit 299444634b, `docs/DECISIONS.md`, "Without the feature `builder` the draft is not told") and says there that `workflows.check` gets it when S11c joins. The cases now ask for "does not exist", through the same `expectNoField` as a hidden field, and their number is asserted; with `builder` on nothing changed.
2. **`form-block-formula.test.tsx`.** Intended in main and recorded: `docs/contracts/configuration.md` 5.5 and `effectivePolicy` (`packages/records/src/formula/classify.ts`). The three fields the test no longer expects are the one whose default reads the hidden field and what is calculated from it. The expectations are exact, not looser.
3. **Condition editors.** An untouched open and save hands on nothing, in both editors and in either language (tested). Switching the language keeps what was typed in `ConditionEditor`, and in `ExprEditor` since finding 1. No caller in `packages/*/src` or `apps/*/src` leaves the language out, so the default `en` is never used by mistake. The formula tab, `omit` and `ViewFilter` do not depend on the language: their fields count by id and type.
4. **`store.ts`.** Every change of S27 is the original's; main's part stands. Refused publish: load again, then main's words. Refused edit or operation: the plain error, as on main.
5. **Organisation tests.** Every assertion of both sides is there, with main's `expectBasicPlan`. Gone are three `page.goto`, replaced by `openSettings`. Run in the browser: green.
6. `timeline.ts` keeps `OwnCache`, `maySend` and `readAfterRefusal`; `packages/server/test/isolation/world.ts` equals main's.

Forms: (1) and (2) an untouched save sends and changes nothing, see point 3; (3) a condition that is not finished is `incomplete` or not handed on, never "none". The merge adds no state kept on the client.

## Lines lost, and commits

A script looked for every line either parent added since 55ff2d86d in the 46 files both changed. What is missing is what the merger lists, and the replaced halves of joined lines. No file of one side alone was changed without being named in the merger's report. `en.json`: joined key by key again, 4,958 keys, none lost or wrong. `git range-diff`: S26 is the original; S19 and S29 differ in the places of their document sections; S27 in the line of `fields/index.ts`, and now by finding 2. No file under `packages`, `apps`, `tools` or `e2e` is in two of the four step commits.

## Changed frozen contract files

By this merge against main 5067f0a71: none. Against the track they arrive from main, already reviewed there: `docs/contracts/configuration.md`, `docs/contracts/permissions.md`, `docs/contracts/records.md`, `docs/contracts/tenancy.md`, `packages/config/test/contract/format.test.ts`, `packages/server-admin/test/contract/templates.test.ts`.
`frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` ask for nothing: 54 files match and are reviewed; 0 exceptions.

## Open

- `shown.ts` does not ask again about a published field whose number pattern the draft counts by a hidden field. Older than this merge, same small effect as finding 2.
- `autobuild/FINDINGS.md` still calls TUI05-F4 open; S27 repairs it.
- The example in an empty amount reads "100.00 EUR" in every language (the merger's own note); it is read rightly in each.

## What I ran

All through `tui05-checks.mjs heavy bash tui05-iso.sh`, at the tip with the repairs unless said otherwise.

| Command | Exit | Result |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | |
| `node tools/checks/frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | |
| `pnpm test packages/{builder,blocks,config,i18n,runtime} tools/bundle packages/server/test/isolation` and in `packages/server/test` `workflows/check-draft-rights`, `procedures/{formulas,formulas-draft-types,formulas-builder-off,formula-publish}` | 1 | 14,079 passed, 1 failed: my own new assertion of finding 4, which held on to a button that is drawn anew |
| `pnpm test packages/builder/test/condition/language.test.tsx` after that assertion was mended | 0 | 10 passed; the big run was not repeated, nothing else changed |
| `pnpm test:e2e` with `org-units`, `a11y/{org-units,views,formulas}` | 0 | 12 passed |
| at the merge alone (the steps' files taken back in a throw-away copy): typecheck of builder and blocks; tests of `condition`, `forms`, `store`, `form-block-formula` | 0, 0 | 1,817 passed |

Guards taken out one at a time, in a throw-away copy:

| Guard | Failed tests |
| --- | --- |
| `keptBack`: without `builder`; without `settled`; known ids; the published rights; rights at the published type | 8; 3; 2; 54; 40 |
| types of the draft: without `builder`; without `settled`; without the grant; known ids | 3; 3; 3; 24 |
| `workflows.check`: `builder` always; `settled` always; without `draftPolicy`; without `draftHolder` | 5; 2; 41; 41 |
| `formulas.check`: `builder` always | 4 |
| `ExprEditor`: language ignored; starts again; an open amount handed on | 2; 3; 4 |
| `ConditionEditor`: language ignored; not told; always told. `model.ts` reads in `en` | 2; 1; 84; 3 |
| `ConditionLines`: the button's name in `en` | 0 at first (finding 4), 1 now |
| `shown.ts`: defaults not asked. `store.ts`: publish without words; without the load | 1; 1; 15 |

The full `pnpm verify` was not run (order).

## What I read

`CLAUDE.md`, the reviewers' rules, `ahead-rules.md`, the merger's report. The remerge diff of the merge in full for `packages/{builder,blocks,server}`, `e2e` and the documents named there; `git range-diff` of the four steps. In full: `draft-policy.ts`, `ExprEditor.tsx`, `ExprWithFormula.tsx`, `expr-rules.ts`, `ConditionEditor.tsx`, `ConditionLines.tsx`, `ViewFilter.tsx`, `views-editor/condition.ts`, `lookups.ts`, `store.ts`, `shown.ts`, `form/money.tsx`, `MoneyControl.tsx`. In part: `model.ts`, `words.ts`, `format.ts`, `pickers.tsx`, `SettingsForm.tsx`, `Builder.tsx`, `DraftControl.tsx`, `prefetch.ts`, `procedures/{workflows,formulas,builder}.ts`, `classify.ts`, `resolve.ts`, `timeline.ts`, and the tests named above.
