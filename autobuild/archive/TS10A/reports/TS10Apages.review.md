VERDICT: APPROVED WITH FINDINGS

# TS10Apages · Independent review of TS10AS20 (commit cfddf9f29)

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).
Reviewed: `git show cfddf9f29`, brief `autobuild/steps/TS10AS20.md`, builder's report
`autobuild/reports/TS10AS20.md`, the earlier reviews `TS10AS15.review.md` and `TS10Amerge.review.md`.

Frozen contract file changed by the step, reviewed in this form:

- `docs/contracts/configuration.md`, sha256 `527ee3d1a58071b4bf59ceb61e134e4d92c0e101fa2c4b4d1df930753ab09622`
  (equal to `tools/contract-frozen.json` and to the CONTRACT line at `docs/DECISIONS.md:6038`).

Findings: 0 MUST, 1 SHOULD, 2 NIT. Nothing was changed in the repository except this file.

## Findings

### S1 (SHOULD) · TS10A-F5 says the calendar goes with its last source; it stays, with an empty list the block refuses

- Place: `autobuild/FINDINGS.md:139` ("is still removed whole ... (and the calendar with its last source)").
  The code is `packages/config/src/resolve.ts:361-365` (`close` of `prune`: an array that loses every element
  and has no array around it is kept empty), which is the rule of TS10AS15 and of the contract, not new here.
- Proof: a scratch script (outside the repository) that calls `resolveConfig` for the clerk of
  `resolve-solo-settings.test.ts` with a calendar whose only source has `endFieldId` = the hidden field gave
  `{"type":"calendar","settings":{"sources":[],"view":"month","allowMove":true}}`: the node and the page stay.
  The same for a single source whose `startFieldId` is hidden. `calendarSettings` has `sources ... .min(1)`
  (`packages/blocks/src/blocks/calendar/settings.ts:47-51`), so `migrateNode` throws and
  `packages/blocks/src/Boundary.tsx:203-206` draws the placeholder `reason="migrate"`: the user sees a broken
  block where, before TS10AS15, the entries were shown without an end. No hidden id is in the answer, so this
  is no leak, and no template has a calendar (`grep` over `templates/`: none).
- Why it matters: the finding is handed to "the next track that touches the calendar block"; it describes an
  outcome that does not happen and hides the one that does. The rest of TS10A-F5 is right (see point 2).
- Smallest repair: one added line in `autobuild/FINDINGS.md` that corrects the parenthesis: the calendar
  keeps an empty `sources` list, which the block refuses, so it is drawn as a block that cannot be shown; the
  repair of TS10A-F5 (the mark on the source) removes the case for the end field. No code change in this step.
- Test that should fail first (if the next track decides the node must go): in
  `packages/config/test/resolve-solo-settings.test.ts`, `pageGone(calendar(source({ endFieldId: SECRET })))`;
  it fails today (the page stays, `sources: []`). If the present outcome is kept, pin it instead with
  `toStrictEqual(calendar())`, which passes today.

### N1 (NIT) · A DECISIONS line of another step came in with this commit

- Place: `docs/DECISIONS.md:6035` (`- TS10AS10 (check corrected, 23 December 2026): the K3 comparison ... 7 rounds`).
- Proof: `git log -S"runs in 7 rounds" -- docs/DECISIONS.md` gives only cfddf9f29; the commit changes no tool
  (`git show --stat`: under `tools/` only `contract-frozen.json`). The line is about KPI K3, not about pages
  or permissions, and loosens nothing in this change.
- Smallest repair: none needed; whoever closes TS10AS10 should know the line is already there.
- Test: none (a record line).

### N2 (NIT) · Leaving a listed member out also keeps a block when the same string holds a formula with a hidden key

- Place: `packages/config/src/resolve.ts:394-396` (`drop`).
- Proof: scratch probe, `sumFieldId: "{= x_secret } <hidden id>"` on a board: the member goes, the board stays;
  `sumFieldId: "{= x_secret }"` alone removes the board (the builder's stated deviation). Both are safe (neither
  the id nor the key is in the answer) and both agree with the contract sentence ("a string that is or holds an
  id of `H`"). Only the asymmetry is odd; such a value never parses as a field setting anyway.
- Smallest repair: none; if wanted, one more line in the test "a listed member with a formula ..." pinning
  the mixed string.
- Test: `expect(forClerk(board({ sumFieldId: '{= x_secret } ' + SECRET })).root).toStrictEqual(board({}))`
  (passes today; it pins, it does not fail).

## What I checked, in the order asked

### 1. Does any answer now name a hidden field it did not name before? No.

Structure: `withoutSolo` only removes members from a copy; `prune` then runs on the result exactly as before
(`resolve.ts:427-428`), and children and slots of the kept node each go through `copyOf`. A block node has
no free member besides `settings`, `on`, `visibleWhen` (the format refuses others: my probe with an extra
member threw `ConfigFormatError`). So what is new in an answer is a node that used to be removed, cleaned by
the unchanged `prune`.

Tried, with a scratch script against `resolveConfig` (each case also checks the whole answer in lower case
for the id, by word for the key, that the input is unchanged, and that `pagesAsStored` gives the stored root):
upper and mixed case id; the id inside a longer run of hex digits and inside text; a formula with the hidden
key, alone and beside the id; an object `{ formula: key }` as the value; own `__proto__` members in the
settings and in a source (from `JSON.parse`), also a `sources` list under `__proto__`; block types
`toString`, `constructor`, `valueOf` (no match), `__proto__`, `Board`, `board ` (refused by the format);
a member whose name is or holds the id beside the listed member; title, colour and end hidden in one source;
three sources each with listed members hidden; nested arrays in `sources`; `null`, numbers and strings as
elements of `sources`; `sources` as a string; `sumFieldId` as `null`, a number, an array, an object; a hidden
`visibleWhen` beside a hidden sum; a duplicate JSON key. No case named the hidden id or key.

A valid board or calendar source on a record type the user may not read still goes: `columnFieldId`,
`titleFieldId` (board) and `startFieldId` are required ids of custom fields, all in `H`.

Server answers: `packages/server/test/isolation/config-resolved-pages.test.ts` passes (14 of 14): the viewer's
`config.resolved`, previews `1` and `live`, a page editor, and the admin previewing as the viewer (8.3 with
roles) hold the deals board without the amount, and neither the id nor the word `amount` is in the whole
answer. Print and the loader's cached copy are not touched by the commit (point 3).

### 2. Does leaving a member out allow or show something new or false? No.

- `board.sumFieldId`: `sumField` (`board/model.ts:31-37`) gives `undefined` for an absent member and for an id
  that is not in the type's `fields`, so the component is the same as before TS10AS15; `boardNeeds` now
  declares no totals query at all (before TS10AS15 it declared one on the hidden field). Moving a card does
  not read the sum. No total is shown.
- `calendar.sources[].titleFieldId`: `visibleSources` (`calendar/query.ts:48`) is
  `fieldOf(titleFieldId) ?? fieldOf(type.labelFieldId)`; a hidden id and an absent member both give the
  fallback, and `fieldOf` looks only in the resolved `fields`, so a hidden label field is never the title
  (probe with the type's label field = the hidden field: `labelFieldId` is not in the resolved type either,
  `resolve.ts:165-167`; `entries.ts:55-57` checks again).
- `calendar.sources[].colorFieldId`: `color` is absent in both cases; entries have no colour.
- None of the three is read by `canMoveSource`, `rangeFilter`, `sourceQuery` or `calendarNeeds`.
- `endFieldId` is rightly not listed: `canMoveSource` (`calendar/move.ts:30`) returns `true` when the source
  has no `endFieldId`, and `false` when it names one that is not visible; without the member a move would
  shift the start alone (`calendar/model.ts:555`). Mutation: adding it to the list fails three test files.
- TS10A-F5: the reason, the place in the code, "before TS10AS15 the user saw its entries without an end",
  "no template has a calendar" and the proposed repair are right; the parenthesis about the last source is
  not (finding S1).
- `pnpm test:e2e e2e/crm.spec.ts`: 2 passed, `crm.spec.ts:194` among them; `e2e/` is unchanged by the commit.

### 3. Stored tree, cached configuration, `pagesAsStored`: unchanged.

`pagesAsStored` runs `pagesFor(..., NONE)`; `trimBlocks` returns before `withoutSolo` when `hidden.ids` is
empty. `withoutSolo` builds new objects with rest and spread and never writes into its input. Proof: every
case of `resolve-solo-settings.test.ts` and of my probe compares `JSON.stringify(input)` before and after and
`pagesAsStored(result)` with the stored root; a mutation that deletes the member in place fails 9 tests.
`packages/config/src/server/loader.ts`, `packages/server/src/print/**` and `procedures/reports.ts` are not in
the commit. The existing case "previews leave the cached published answers as they were" passes.

### 4. Contract sentence and CONTRACT line: right.

The word diff of `docs/contracts/configuration.md` is one added sentence in 5.9 and nothing else. Against the
code: applied before `prune` (yes); `sumFieldId` in `settings` of a `board` node, direct member only (a nested
`sumFieldId` and one in `on` remove the node); `titleFieldId` and `colorFieldId` of an object that is a direct
element of the own array `sources` of `settings` of a `calendar` node (an object in a nested array, a
`sources` that is an object, a top-level `titleFieldId` follow the general rule); only a string that is or
holds an id of `H` (objects, arrays, a formula with the key only: general rule); any other block type: general
rule. The closing "So no id of `H` ... is in `pages`" still holds. `node tools/checks/frozen.mjs`: "53 frozen
files match the manifest"; `--reviewed` failed only for the absence of this file. The CONTRACT line
(`docs/DECISIONS.md:6038`) has the file, the hash above, the clause, the reason and this review's path, in the
form of the lines before it. The frozen `packages/config/test/contract/resolve.test.ts` passes unchanged
(85 of 85, `ERP_CONTRACT=1`).

### 5. Assertions and mutations.

Lines removed from tests by the commit: the grid place "a calendar source titled by the field (the source
goes)" (it stated the old rule; it is back as "(optional: it goes alone)" with both sources kept, and the old
outcome is kept by the new place "ended by the field (the source goes)"), and the grid size 15 to 18. Both
are named in the builder's report with old and new text and in `docs/DECISIONS.md`. Nothing else was removed
or loosened; `e2e/`, `packages/db/`, the block sources and the review reports are untouched.

Temporary changes, each put back exactly (`git status` clean after each), run against
`resolve-solo-settings.test.ts`, `hidden-settings.test.ts`, `part-ts10a-pages.test.ts`:

| Wrong code | Result |
| --- | --- |
| the old rule (no `withoutSolo`) | 16 failed; the server isolation file: 4 failed |
| `endFieldId` added to the list | 5 failed, in all three files |
| type looked up without `Object.hasOwn` | 2 failed (`constructor`, `valueOf`) |
| any value dropped, not only a string | 2 failed |
| a formula with the hidden key dropped too | 1 failed |
| the member deleted in the stored object | 9 failed |
| `prune` skipped after a member was dropped (a leak) | 3 failed |
| list members dropped at the top level too | 1 failed |
| a required member (`board.titleFieldId`) listed | 10 failed, the schema test among them |
| members dropped in nested arrays of `sources` | 1 failed |
| the list applied to every block type | 5 failed |

On the real code: 141 of 141 in the three files, 14 of 14 in the server file.

### 6. Duplicates, reuse, project rules.

One list, one function, no second copy of the cleaning; `holdsHiddenId` is a split of the existing
`holdsHidden`, which still calls it. The list is data, looked up as an own member; no `eval`, no dynamic
import, no staff or CRM code outside its place, no file copied (nothing for `THIRD_PARTY.md`), no screen
built. The builder's table for `templates/crm` was derived again: admin 24 of 24 pages, sales 23 of 23,
viewer 23 of 23 with 9 navigation items; for the viewer the same nine pages differ from the stored ones as
the report lists, and `dashboard` alone loses a node (the figure over the amount, which is about the hidden
field).

## Not checked

- `pnpm verify`, the KPI gates (K1, K2) and the full test list of the brief: not run, by instruction. I ran
  single files only.
- The "before this step" column of the builder's table (viewer 22 pages, 8 navigation items) only through
  the old-rule mutation of the server test, which showed the page missing.
- The browser run happened once; during its start one of my temporary changes was in the tree for a few
  seconds. It passed `crm.spec.ts:194`, which cannot pass on that change, so the result is of the real code.
- The calendar component in a browser (no template has one; no browser test exists for a hidden title or
  colour). The equivalence in point 2 is read from `query.ts`, `entries.ts`, `move.ts` and `model.ts`.

## Left behind

Nothing: `git status` is clean apart from this file, no process of mine runs, the database `erp_e2e` my
browser run made is dropped, scratch files are only in `/tmp/claude-0/s/820769409203/scratchpad`.
