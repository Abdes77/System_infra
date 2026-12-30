# TIMPSCS06a · Match, the rules without a screen

## Outcome

Two pure parts of the page, proved against the judge of the plan itself: what a change breaks and takes out, and how sure a column is. No screen, so nothing hides in one.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md Q40.727, Q40.740; reports of S01, S02
- packages/api-contract/src/contract/intake/plan.ts whole, tables.ts; packages/intake/src/{index.ts,headers.ts (`matchHeaders`, `ColumnMatch`),dictionary.ts,types.ts,plan.ts (`planIssues`, `contradicts`, `checkReference`, `cycleIssues`)}
- packages/server/src/intake/store.ts (`stillOpen`, `settledNow`, `freedByType`: what the server makes of the same save); ai-map-answer.ts (`fieldFor`: `from.columns` with a join, several fields of one column); apps/client/package.json

## Owns

- apps/client/package.json (`"@erp/intake": "workspace:*"`) and pnpm-lock.yaml (by `pnpm install --offline`, that one entry only)
- apps/client/src/views/settings/data-imports/match/changes.ts, match/sureness.ts (new)
- apps/client/test/data-imports-changes.test.ts, data-imports-sureness.test.ts (new)

## Do not change

- The server, the contract, `packages/intake`. A wish for one is `STATUS: BLOCKED` with the exact change.

## Interfaces

**`changes.ts`** (Q40.740): `withChange(state, change) → { plan, open, checked, takesOut: { what, isSettled }[] }`: the one save that also takes out what no longer holds. `state` is the last answer of `plan.get` with `tables`; nothing in it is changed.
A change is one of: a table gets the `object` and `open` of `plan.suggest`; a table is left out (`checked` gets `{ table, column: null }`, also when the plan has no object for it); a column gets the `field` of `plan.suggest`, and with it, when it shares a new field, one for each other column that has the same key (case 9); a column is left out; a column was looked at; a part named by an issue is taken out.
What goes is named in `takesOut`, never silently; `isSettled` is true when the person had settled it themselves (`settled` without `withType`). Questions that stay go into `open`, only for tables and columns this save changes, or the server refuses (`unknown_open`). Cases, **a test each**:
1. a table whose file was removed; 2. a column a replaced table no longer has;
3. references of other tables to a table that gets another type or is left out;
4. the field another column had;
5. a column that gave a currency; 6. one that was the source's own id;
7. **one of several joined columns** (`from.columns`): the others lose their place with it, stand in `takesOut` and in `open`;
8. **a column that fills several fields**: changing one of them keeps the others, leaving the column out takes them all out, each named;
9. **a new field that two tables of one type share**: another type or label changes it in every table that uses it, named first, with `isSettled` of each; or, if the person wants it only here, the field gets its own key (`newFieldKey`).
   A new label alone is written into all of them. **For another type each of those columns has to be read anew**, or `planIssues` answers `transform_not_for_type` for the other table: so the change carries a suggested `field` for each of them. Is there none for one (its `suggest` said `ask` or `cannot`), the field gets its own key here, the others stay as they are, and the answer says so. Never two meanings under one key: `planIssues` refuses that as `duplicate_target`;
10. **a reference that would close a circle**: not made; the answer names the circle by its tables.

**`sureness.ts`** (Q40.727): `surenessOf(...)`, pure, the first that fits:
- *left out by you*: settled, not `withType`, and the plan does not use it (a table: `(table, null)` settled and no object);
- *please check*: in `checks`, or in `open` and not settled;
- *you chose this*: in `settled` **without `withType`**. With `withType` the person chose the type of the table only, so the column goes on to the next lines. Entries of TIMPC's settling count like the person's;
- *sure*: `matchHeaders` reason `key`, `label`, `concept`; *likely*: `similar`, `kind`, or any other. Word and reason, never a number.
Also here, pure: `openOf(answer)`, the open places in the order of the tables: columns by `open` without what is settled; **tables without a type by `tables` (`target === null` and no settled `(table, null)`)**, not by `open`, because a file read later adds nothing there; and `fieldsOfColumn(plan, table, column)`, every field that reads it, each with the columns it is read together with.

- **From the review of S02** (`autobuild/reports/TIMPSCS02.review.md`, notes 1 and 2): `plan.suggest` can answer `cannot: not_readable` for a column that already has a field in the plan, because the rules give "Email", "Website" and "Phone" their field by the header alone. A change on such a column is judged by the plan, never by the assumption that `suggest` gives its field again.

## Done when

- `pnpm install --offline --frozen-lockfile`, then `pnpm test apps/client/test/data-imports-changes.test.ts apps/client/test/data-imports-sureness.test.ts` passes: each case above; for case 9: two tables share a text field and one makes it a number, then the other is a number too, read as one; the same without a field for the other, then the changed one has its own key and the other is untouched
- Every plan `withChange` makes in the tests passes `planIssues` of `@erp/intake` without an error; a second test walks every column of three `intake-map` cases, leaves it out, gives its field to a neighbour, and asks the same
- The two files import nothing of React and nothing of `apps/client` but types; the parts are not in the first load (`pnpm bundle:report`, then the gate's `chunks page files`)
- typecheck, lint, check pass; the gate's `owns TIMPSCS06a`, `untouched` pass
- The report has `Lock file:` (its whole diff in words), `First load:`
- **This step has its own full run**: report first, then `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS06a --detach`, and end
- Reviewer's faults, each red: `open` left out after a new type; a reference left on a table that lost its type; a joined column that vanishes without a word; a `withType` column called "you chose this"; a table of a later file not counted; a shared field whose type changes in one table only

## Out of scope

- Every screen, the queue and the saving (S06b); the drawer and the AI (S07).
