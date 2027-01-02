REVIEWED: PASS

Independent review of commit b5ed09c00 ("TUI02: the condition editor knows legalEntity and user.portalRecord, and its controls have names") and of the two merges of main around it (b088d2e53 for main b069e2035, eabf6a3c5 for main 3ba862cac), on branch `claude/final-build-tui02-e` at eabf6a3c5. I did not see the work. No must and no product defect found; no product code changed. Two tests added, one brief extended on the coordinator's word, three lines in `docs/DECISIONS.md`. Nothing committed.

## Findings

| # | Severity | Finding | What I did |
| --- | --- | --- | --- |
| 1 | should (test gap) | The labels of a condition line are `<label class="contents">`. Without that class the label is a box of its own and the line looks different (the control no longer stretches in the column at phone width). No test noticed its removal (planted fault F15 stayed green). The builder's report says no picture was taken either. | `packages/builder/test/condition/editor.test.tsx`: in "the value has its label whatever the type of the field…" every label that holds a hidden name must have exactly the class `contents`, for every field type and the combinator. F15 planted again: red. |
| 2 | should (test gap) | The join of main's "another user of this browser" with the track's unit lookup had no test of its own: the key of the units names the tenant alone (`['orgUnits', tenantId]`), so for two people of one workspace only main's emptied cache keeps them apart. The code is right (see "The merges"). | `packages/runtime/test/data/org-units.test.tsx`: "never shows the units the person before saw once somebody else is signed in, and asks anew" (the helper `withUnits` can now name another user; nothing else in it changed). Planted fault F20: red. |
| 3 | note, belongs to TUI02S07b | Limit 2 of the builder: `roleVariables` gives `user.portalRecord` for member roles too. Acceptable now: no role editor uses `ConditionEditor` yet (`RolesEditor.tsx` still draws `ExprEditor`, which gets no variable), and what can be built fails closed (truth table: "is" and "is one of" give a member nothing through the variable; "is not" cannot be built; a negated group warns). Who offers it is the role editor's decision, since only it knows the audience. | Requirement added to `autobuild/steps/TUI02S07b.md`, section "The portal record and portal roles": offered in a role with `audience: 'portal'` only; its words stay in `names.variables` for every role; cases for "Done when". |
| 4 | note, acceptable now, remainder to TUI02S07b | Limit 1 of the builder: under "Not" a line on a link to another record type than the portal user's matches every record, also for a portal user with a record, and the note names only people without a record. Judged acceptable in the shared editor: the words are literal and exact ("Not: Project is the portal user's own record" is every record that is not of their own record, so every record when none can be), the record type is on each portal user's row (`tenant.portal_users.record_type_id`), so nobody knows it at design time, and one more sentence in the shared note would be false for `empty` of the variable (there a portal user with a record reaches nothing; truth table). Not repaired here. | Requirement added to TUI02S07b: in a portal role a negated condition over the variable gets a sentence of the role editor that says what a portal user with a record reaches; the picker's own choice writes `id eq user.portalRecord` and never a negated form. |
| 5 | note, found while deriving, belongs to TUI02S07b | Not from this commit: in a portal role every member variable is empty for every holder (`packages/config/src/server/portal.ts` builds the policy with the id and the record alone; `delegation.ts`, `strict`). `user.colleagues` is `mayBeEmpty: false` (true for a member, who is always their own colleague), so `not (ownerId in [user.colleagues])` in a portal role reaches every record without a note. No screen offers this yet. | Requirement added to TUI02S07b: in a portal role the unit and colleague choices are absent and the four member variables are given with `mayBeEmpty: true` and `fits: () => false`, so a stored negation warns. |
| 6 | note | `mayReachAll` asks the caller's `mayBeEmpty` before its own list, so a caller that passed `user.portalRecord` with `mayBeEmpty: false` would silence the note. `roleVariables` gives `true`, and `model.test.ts` holds it there (F1 red in 14 tests). Left as it is. | none |
| 7 | note, outside this work | `FieldValue` and `FieldInput` of blocks show a legal entity as its id (main's code, "the company picker comes later", joined unchanged). That is a record's field, not the condition editor. | none |

The brief `autobuild/steps/TUI02S07b.md` is a build file that a reviewer normally leaves alone (rule 11). It was changed because the task of this review says so in words ("then add the requirement to autobuild/steps/TUI02S07b.md"); one section was added, nothing of the brief was removed or loosened.

Frozen contract files changed by b5ed09c00: none. Copied files: none (`Named` follows the form of this project's own TUI05 branch); `THIRD_PARTY.md` needs no row.

## 1. user.portalRecord

What it is, derived from `packages/permissions/src/vars.ts`, `policy.ts` (`attributesOf`), `packages/config/src/server/loader.ts` and `portal.ts`, permissions.md §1.5 and records.md §4.3, §4.5:

- A staff member: null. `loadAccess` builds the policy from `{ id }` plus the org attributes; `portalRecord` is never among them, and `attributesOf` makes an absent one null. A member who previews portal roles gets `portalRecord: null` in words.
- A portal user without a record: null (`loadPortalAccess` passes `portalUser.recordId`).
- A portal user with a record: that record's id. It comes from the portal user's row only.
- The variable never reaches the store: `buildAccessPolicy` replaces it first. A null turns the whole comparison into a constant (`eq`, `in` with nothing left: false; `ne`: true; `empty`: true), and the node is kept beside the condition for the store's type check, so a comparison the type refuses (a number field) is refused for a member too, never opened.

My truth table, measured through `buildAccessPolicy` and `evaluate` of `@erp/records/expr` (probe outside the repository; f is a reference field, R the portal user's record, X a literal id in the list; cells are records with f=R, f=S (another), f=X, f empty):

| Condition | member | portal user, no record | portal user, record R |
| --- | --- | --- | --- |
| `f eq var`, `var eq f`, `id eq var`, `f in [var]` | none | none | f=R only |
| `f in [X, var]` | f=X only | f=X only | f=R and f=X |
| `f ne var` | **every record** | **every record** | all but f=R (empty f included) |
| `not (f eq var)`, `not (f in [var])` | **every record** | **every record** | all but f=R |
| `not (f in [X, var])` | all but f=X | all but f=X | all but f=R and f=X |
| `not (f ne var)`, `not not (f eq var)` | none | none | f=R only |
| `empty(var)` | **every record** | **every record** | none |
| `not empty(var)` | none | none | every record |
| `multi hasAny [var]` | none | none | those that hold R |
| `not (multi hasAny [var])` | **every record** | **every record** | all but those that hold R |
| `or [f eq X, not (f eq var)]` | **every record** | **every record** | all but f=R |
| `and [f eq X, not (f eq var)]` | f=X only | f=X only | f=X only |
| `not (and [f eq X, f eq var])` | **every record** | **every record** | every record |
| `not (or [f eq X, f eq var])` | all but f=X | all but f=X | all but f=R and f=X |
| `text eq var` | none | none | text equal to R |
| `number eq var`, also under `not` | refused (`type_mismatch`), nothing | refused, nothing | refused, nothing |

A member and a portal user without a record gave the same answer for every condition.

Can the editor reach more than its words or than what was stored? No:

- Offered: the variable on `reference` fields and on `id`, with "is" and "is one of" only. "Is not" with it is refused in three places (`single` in `model.ts`, `offered` in `values.tsx`, `tidyLine` in `ConditionLines.tsx`), each with a test that turns red (F3, F4, F5). A line that holds it with "is not" is unfinished, so nothing is stored.
- Rewritten: nothing. `toLines` answers only when `fromLines` gives the deep-equal expression back; everything else is "kept" and shown in words. Probe over 6,083 conditions (every tree of depth up to three over eleven comparisons with the variable): 1,098 were shown as lines, none of them holds "is not" with the variable, and none gave a member another set of records after the round trip.
- Shown: the note. In the same 6,083 conditions, wherever a member reaches every record and a portal user with a record does not, `mayReachAll` is true, with the role variables and with no variable given: 0 missed. It warns too often in 1,666 of 2,912 (for example `and [f eq X, not (f eq var)]`), never too seldom. Only the portal note shows for the portal variable, never the unit note.
- Stored rules in and out unchanged: `kept.test.tsx` opens every `KEPT_CASES` entry, the new portal and legal entity ones included, and `onChange` is not called on opening, on a new render or in another language (143 tests green).

## 2. legalEntity

- Operators offered: `eq`, `ne`, `in`, "is empty", "is not empty" (asserted in `editor.test.tsx`). The server takes exactly these: `FIELD_TYPES.legalEntity` is class `id` with `ID_OPS` (`packages/records/src/contract.ts`), `empty` is for every operand, "is not empty" is `not (empty)`. `gt` on it is unfinished (`OPEN_CASES`).
- Values: a lower-case UUID, typed as text with "Legal entity id" under it; a name typed is unfinished, capitals are stored lower-case, a stored id in capitals or a name is kept, not rewritten.
- Words: "a legal entity that cannot be named" unless the caller names the id in `ConditionNames.records`; `idsIn` asks no lookup for it. F17 (the id said as its name) turned 10 tests red, F18 (not said to be an id) 2.
- No variable fits it (`model.test.ts`), and a stored one is kept in words.

## 3. Labels

- Combinator, field and operator selects: a real `<label>` around each with the catalog text hidden from the eye (`list.editor.combinators`, `fields`, `operators`); the value control the same for every field type, "Compare with" and "Add a unit" too; the person search has `label[for]` beside it. The remove buttons keep `aria-label` "Remove: <sentence of the line>" (the unfinished ones "Remove the unfinished condition about <field>"), hold "Remove condition" or "Remove group" as text, and the cross is `aria-hidden`. The "Not" toggle and the add buttons had names already.
- Texts: all from the catalog (`records:list.editor.*`, `builder:condition.*`); the cross is the only literal.
- Look: `contents` and `sr-only` are generated in the client's stylesheet (both are used in `packages/ui`, blocks and runtime; `apps/client/tailwind.ts` scans the builder too). The label makes no box and the hidden text is positioned out of the flow, so the line is laid out as before; held by the new assertion of finding 1. The browser specs that use the editor pass (below); no picture was compared.

## 4. Tests

No expected set, assertion or helper got weaker. `model.test.ts`: two sets grew (four variables that may be empty, seven labels). `incomplete.test.tsx`: one selector follows the new label around the combinator (`.ruleGroup-header > label > .ruleGroup-combinators`); no assertion changed. `cases.ts` only gained cases. `expr-editor.test.tsx` and `settings-form.test.tsx` are untouched.

Planted faults, one at a time, file restored after each (`pnpm exec vitest run packages/builder/test/condition`, for F20 the two runtime files):

| # | Fault | Result | First test that caught it |
| --- | --- | --- | --- |
| F1 | variable: `user.portalRecord` not `mayBeEmpty` | 14 red | `model.test.ts` "says which may be empty…", `editor.test.tsx` "…but not by "is not"" |
| F2 | variable: it fits a person field | 16 red | `editor.test.tsx` "the record of the portal user is compared with…" |
| F3 | variable: `single` takes "is not" with a variable that may be empty | 16 red | `kept.test.tsx` "hands nothing on: record is not the record of the portal user" |
| F4 | variable: `offered` offers it with "is not" | 2 red | `editor.test.tsx` ""is not" is not offered with a variable that may be empty" |
| F5 | variable: `tidyLine` keeps the choice on "is not" | 2 red | `incomplete.test.tsx` "a change of operator or field leaves no hidden value behind" |
| F6 | warning: not empty where the caller does not offer it | 1 red | `words.test.ts` "is true: not the record of the portal user, though the caller does not offer it" |
| F7 | warning: no portal note | 3 red | `editor.test.tsx` "a negated line over the record of the portal user says who it reaches" |
| F8 | warning: the unit note for the portal record | 2 red | `words.test.ts` "says who: people without a unit, without a portal record, or both" |
| F9 | warning: a negation is not counted | 15 red | `words.test.ts` "is true: not my primary unit" and others |
| F10 | warning: the editor shows no note under its lines | 2 red | `editor.test.tsx` "a negated group over a variable that may be empty says who it reaches, in words too" |
| F11 | label: operator select without its label | 2 red | `editor.test.tsx` "the selects and the value have a label, not a title alone" |
| F12 | label: a remove button holds a bare cross | 1 red | `editor.test.tsx` "the remove buttons say what they take away, and their cross is not read" |
| F13 | label: the cross is read | 1 red | the same |
| F14 | label: the label's text is seen | 1 red | `editor.test.tsx` "the value has its label whatever the type of the field…" |
| F15 | label: the label without `contents` | **0 red at first**; 1 red after finding 1 | the same, with the new assertion |
| F16 | label: the person search without its label | 1 red | the same |
| F17 | legal entity: its id said as its name | 10 red | `words.test.ts` "names everything and shows no id: legal entity is" |
| F18 | legal entity: not said to be an id | 2 red | `editor.test.tsx` "a legal entity is an id typed as text…" |
| F19 | label: remove buttons without `aria-label` | 5 red | `editor.test.tsx` "remove buttons carry the sentence of their line" |
| F20 | join: the emptied cache keeps `orgUnits` | 2 red | `org-units.test.tsx`, the new test and "never shows the units of the workspace left…" |

## 5. The merges

- `packages/runtime/src` and `apps/client/src` against main 3ba862cac: the track adds lines only (`RuntimeDataProvider.tsx` +25 −1, the one removed line is a comment that was reworded; `keys.ts` +4; `org-units.ts` new); `apps/` does not differ from main at all, so the shell's lines in `views/shell.tsx` and `api.ts` are main's. Counts of `onOtherUser`, `useOwnerOf`, `leaveTo`, `followOwner`, `ownCache` in both trees are equal (7, 4, 7, 11, 11).
- The unit lookup cannot show one person's data to the next: the query lives in the runtime's own client under `['orgUnits', tenantId]`, which main's `forgetAll` removes with everything but `me` in the tick another user is known, and the provider draws its children anew (`key={tenure}`). The module-level `trees` is a `WeakMap` keyed by the answer object itself and holds nothing a holder of that answer does not have; `unitsLookup` and the `useState` in `useUnits` hold a function, no data. `org.unitsList` answers the same list to every member of a tenant. The device copy never stores the key (`persist.test.ts`). Proven by finding 2 and by `e2e/two-users.spec.ts` (9 tests green).
- Hand-resolved files: `FieldInput.tsx` and `FieldValue.tsx` keep the track's unit picker for `orgUnit` and main's plain id for `legalEntity`; `tools/seed/index.mjs` keeps main's `basic` tenant and plan and the track's `nordic` with main's new `seedCrmTenant(name, extraUsers, planKey)`; `e2e/README.md` names all four workspaces; `packages/config/src/index.ts` has the re-export of `parseRoleCondition` and `ROLE_VARIABLES`; `expr-rules.ts` has main's `legalEntity` in `literalOf` and the track's two exports. Line check: no line of either parent is missing from `docs/DECISIONS.md` in either merge, none of main's from `en.json`, `ar-XB.json`, the seed or `config/src/index.ts`; every line missing from one side is one the other side changed (read one by one).

## Commands and results

| Command | Result |
| --- | --- |
| `pnpm verify` of the committed tree eabf6a3c5 (started by the coordinator, log `.tmp/TUI02-merge-verify.log`) | `exit 0 in 3310 s`; 2,387 test files passed, 34 skipped; 98,493 tests passed, 63 skipped; typecheck, lint and check ok. `inbox/ai/kpi.test.ts`, `rollup/store-answer.test.ts`, `owner/stored-totals.test.ts` and `db/test/ads-pace.test.ts` all passed, so nothing was taken from `keeper-repairs-2-c`. |
| `pnpm exec tsx <probe>` (truth table; 6,083 conditions) | table above; 0 missed, 0 lines with "is not" and the variable, 0 changed by the round trip |
| `pnpm test packages/builder/test/condition` (before any change) | 9 files, 1,565 tests passed |
| the planted faults F1 to F20 | as in the table; every file restored and compared |
| `pnpm test packages/builder/test/condition/editor.test.tsx` (after finding 1) | 38 passed |
| `pnpm test packages/runtime/test/data/org-units.test.tsx` (after finding 2) | 13 passed |
| `pnpm exec biome check` on the two changed test files | no finding |
| `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/blocks-list.spec.ts e2e/builder-schema.spec.ts e2e/two-users.spec.ts` (log `.tmp/TUI02-merge-review-e2e.log`) | exit 0, 14 passed in 2.3 min; no server left on the ports |
| `pnpm verify` of the reviewed tree (log `.tmp/TUI02-merge-review-verify.log`) | `exit 0 in 3167 s`; 2,387 test files passed, 34 skipped; 98,494 tests passed, 63 skipped; typecheck 30.7 s, lint 28.3 s, check 104.4 s, all ok |

Never two vitest runs at once; nothing was run or changed before the first verify had ended.

## Changed by this review (working tree, not committed)

- `packages/builder/test/condition/editor.test.tsx`: the assertion of finding 1.
- `packages/runtime/test/data/org-units.test.tsx`: the test of finding 2; `withUnits` can name another user.
- `autobuild/steps/TUI02S07b.md`: the section "The portal record and portal roles".
- `docs/DECISIONS.md`: three lines at its end.
- `autobuild/reports/TUI02-merge-b069e2035.review.md`: this report.

## Not proven

- The look of a condition line was not compared in pictures; it rests on the class assertion and on the browser specs passing.
- The role editor does not use the condition editor yet, so `user.portalRecord` in a real role screen is proven by TUI02S07b, with the cases now in its brief.
