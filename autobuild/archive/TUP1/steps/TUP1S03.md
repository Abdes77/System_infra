# TUP1S03 · Changing, cutting, and what must stay

## Outcome

A request sends operations, never a layout. One pure function turns them into the new layout or says one reason why not; another cuts an old layout to the app the user has now. What the company keeps visible, and what a form cannot do without, is never hidden.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once for TUP1S03, on the commit that closes TUP1S03, and the last gate of TUP1S04 asks for it. `whole` in your gate is about TUP1S02; what it says is red is repaired by the reviewer of this step, with a case and an `Also changed:` line. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S03: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: Q47.104, Q47.105, Q47.106, Q47.111, "Decisions taken by default"; docs/design/part-47.md section 5, and in section 9 the rows 4, 5, 7
- packages/config/src/personal/ (all files; places.ts and apply.ts are TUP1S02's)
- packages/blocks/src/blocks/form/model.ts (`missingRequired`, `resolveDefaults`, `fittedValue`), form/settings.ts (`defaults`, `mode`) and form/Component.tsx (`startKey`: defaults never apply to an edit); packages/config/src/contract.ts (a field of `ResolvedConfig.recordTypes`)
- packages/server/src/personal/load.ts, the function `keptIds` (what the server hands over as the kept ids)

## Owns

- packages/config/src/personal/ops.ts, stay.ts (new), layout.ts, places.ts, apply.ts (additions); export lines in packages/config/src/index.ts
- packages/config/test/personal-ops.test.ts (new), personal-apply.test.ts, personal-support.ts; docs/DECISIONS.md (`- TUP1S03:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`.

## Interfaces

The spec, word for word:

```ts
export function applyPersonalOps(base: PersonalBase, layout: PersonalLayout, ops: PersonalOp[], own: PersonalOwn, keep: ReadonlySet<string>):
  { layout: PersonalLayout } | { issue: 'unknown_id' | 'not_here' | 'must_stay' | 'too_large' };
export function reconcileLayout(base: PersonalBase, layout: PersonalLayout, own: PersonalOwn, keep: ReadonlySet<string>): PersonalLayout;
```

one helper the spec does not have, in ops.ts: `placesBehindLater(ops: readonly PersonalOp[]): boolean` (below, "Sent twice"); and one in stay.ts: `mustStay(config: Pick<ResolvedConfig, 'navigation' | 'pages' | 'recordTypes'>, keepVisible: Iterable<string>): ReadonlySet<string>`. Reason: Q47.106 needs to know which form fields are required, and `PersonalBase` carries no record types. It gives the set both functions take as `keep`:

- the ids of `keepVisible` that are in the app, and **everything that holds them**: the menu items above, the blocks above in the page, and the **tab** whose slot holds a kept block, as `<nodeId>#tabs/<tab id>`;
- for every `form`, each field that is required and has no default, as `<nodeId>#fields/<field id>` (a field id alone would keep the field in every list). Required means what `missingRequired` means: required, not read-only, not of a type or kind the form never asks for (boolean, automatic number). A `defaults` entry lets it be hidden **only when it surely fills it**: a literal `value`, in a form whose `mode` is `create` (absent means edit, and an edit fills in no default), for a type of field that takes a default (`money` and `multiChoice` take none) and a value that fits the type, judged as `fittedValue` judges it. One from a variable, a payload or `copyFrom` can be empty, so the field stays; a required company (`legalEntity`) stays always. @erp/config cannot import the block, so the rule is written here once, and `stay` has a case for each kind. A value this package cannot judge as the record store would counts as not fitting: the field stays.

**Issues, judged in the order of the operations; the first one ends it and nothing is changed:**

- `unknown_id`: the container, `id` or `after` is not in the user's app now and not their own, **whether it exists for others or not** (rows 2 and 4 of design section 9). There is one answer for both, by construction: the function sees only this user's app.
- `not_here`: known, but no member of that container: a block of another container, an own page outside `root`, an own field in `form`, `board`, `tabs`, or in a block of another record type, a field put behind one of another section. An own field in a list the settings leave empty: `not_here` (TUP1S01: an empty list is no container).
- `must_stay`: `hide` of something in `keep` or of what holds it, or of the last visible tab, column or field (tabs with a `feature` do not count as visible while the list has one without).
- `too_large`: a `place` of an own thing past `max` or `groupMax`; an `order` or `hidden` of more than 500 ids; a layout above `PERSONAL_LIMITS.layoutBytes`.

**Operations.** The first `place` in a container writes its whole order as it is laid now (hidden ids at their places too), then moves the one. `after: null` is first; for fields (Q47.111) a field of the app goes first in its own section and an own one first in the last section; an own field behind a field stands in that field's section. `after` equal to `id` is `not_here`. `hide` twice and `show` of what is visible change nothing. An entry whose `order` and `hidden` are both empty goes. Operations are applied one after another, each judged on the result of the one before.

**Sent twice.** The same request a second time must give an equal layout, and that is not true of every list: in [A, B, C], `place A after B` then `place B after C` gives [A, C, B], and once more [C, B, A]. So no operation may name as `after` an id that a **later** `place` of the same list puts somewhere in the **same container**. `placesBehindLater` says whether a list does; it is the one place that knows, pure and without the app. The input schema of TUP1S06 refuses such a list as `VALIDATION`, so the four issues stay as the spec has them, and the generator of TUP1S04 makes none. `applyPersonalOps` itself does not judge it. A list that hides and shows one id may answer an issue the second time; an issue changes nothing, so the layout is equal then too.

**Cutting.** `reconcileLayout` drops containers and ids that are neither in the present app nor the user's own and allowed there, ids twice, and hidden marks of `keep` and of the last one that must stay (the same one `applyPersonalPage` would keep). `applyPersonalOps` itself **keeps ids that are gone**, since a role that comes back brings the arrangement back; only when the new layout passes half of `layoutBytes` (bytes of its JSON text in UTF-8) it is cut by `reconcileLayout` before it is answered. Cutting twice is cutting once.

Hostile input as in TUP1S02: never throws, no recursion, `Object.hasOwn`, work of one pass plus the operations. Rule 14: containers are read by places.ts alone; the order is laid by the function of apply.ts, not by a second one.

## Tests

packages/config/test/personal-ops.test.ts, titles `<name> <n>: ..`:

- `ops` 12: hide, show, place behind, place first; the first place writes the whole order; place among hidden ones; a section's field first in its section; an own field in the section it stands behind, and first in the last; an own page; an own column; two operations of which the second needs the first; `hide` twice and `show` of what is visible.
- `repeat` 5: the example above is named by `placesBehindLater`, and shown to give two layouts; the same two ids in two containers are allowed; an id placed **before** it is named as `after` is allowed; three allowed lists with several places, sent twice, are equal; hide and show of one id sent twice changes nothing more.
- `issues` 8: an id of nobody and an id only another role has answer the same; an id of another container; an own field of another type; another section; `after` itself; an own page in a group; the 31st column; the first issue wins and the layout given is unchanged.
- `stay` 14: a kept item; its group; a kept block; the block and the tab that hold it; a required field without a default; with a literal default in a form that creates it goes; the same in a form that edits, it stays; a `money` field with a literal, it stays; a `multiChoice` field with one, it stays; a literal that does not fit the type, it stays; a default from a variable, it stays; a required boolean goes; the last column; the last tab without a feature.
- `cut` 6: ids gone are kept by a change; past half the limit they go; the cut drops foreign containers; a hidden mark of a kept thing; twice is once; `apply` of a layout and of its cut are equal.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-ops.test.ts 'ops=12' 'repeat=5' 'issues=8' 'stay=14' 'cut=6'` passes
- `pnpm test packages/config/test/personal-apply.test.ts` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S03` passes
- The report has `Rule 14:` and `Interfaces kept:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S03` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: the tab above a kept block not kept; `unknown_id` answered as `not_here` for a block of another role; the check of the last column left out; a required field hidden when its default is a variable, or when the form edits; `placesBehindLater` blind to the container; a cut at every change; `place` that forgets hidden ids; an issue in the second operation after the first was kept.

Ask: can a request hide what must stay in two steps, or by hiding what holds it? Can two operations bring a list below its least number? Can a layout stored before the admin kept something visible still hide it (row 7)?

## Out of scope

- Rows, transactions, procedures (TUP1S05, TUP1S06). The generated proofs (TUP1S04).
