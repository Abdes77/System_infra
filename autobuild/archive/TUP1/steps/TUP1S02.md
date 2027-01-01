# TUP1S02 · Laying together: the menu and a page in the user's order

## Outcome

Two pure functions take what the role gives and the user's layout, and give what is drawn: the user's order, without what they hid, with everything new of the admin visible at its place. An empty layout costs nothing and changes nothing.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once for TUP1S02, on the commit that closes TUP1S02, and the last gate of TUP1S03 asks for it. `whole` in your gate is about TUP1S01; what it says is red is repaired by the reviewer of this step, with a case and an `Also changed:` line. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S02: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: the types, "Rules that hold for every step", Q47.102, Q47.103, Q47.111; docs/design/part-47.md section 5 (the whole of it)
- packages/config/src/personal/lists.ts (TUP1S01), own.ts, limits.ts; packages/config/src/contract.ts (`ResolvedConfig`, `ResolvedNavItem`, `ResolvedPage`, `BlockNode`)
- packages/config/src/format/refs.ts (`nodesOf`: `children`, then `slots` by name)
- packages/config/test/gen.ts (`deepFreeze`, `copy`)

## Owns

- packages/config/src/personal/layout.ts (the types), places.ts (the containers of a base), apply.ts (new); export lines in packages/config/src/index.ts
- packages/config/test/personal-apply.test.ts, packages/config/test/personal-support.ts (new); docs/DECISIONS.md (`- TUP1S02:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`.

## Interfaces

The spec, word for word (layout.ts holds all types, those of TUP1S03 too):

```ts
export interface PersonalOrder { order: string[]; hidden: string[] }            // ids; at most 500 each
/** Key: `root` or a nav item id for the menu; `<nodeId>/<slot>` (`children` or a slot's name) or `<nodeId>#<list>` for a page. */
export type PersonalLayout = Record<string, PersonalOrder>;
export type PersonalBase = { nav: readonly ResolvedNavItem[] } | { page: ResolvedPage };
export type PersonalOp =
  | { op: 'hide'; container: string; id: string }
  | { op: 'show'; container: string; id: string }
  | { op: 'place'; container: string; id: string; after: string | null };       // null: first
export function applyPersonalNav(items: readonly ResolvedNavItem[], layout: PersonalLayout, own: PersonalOwn): ResolvedNavItem[];
export function applyPersonalPage(page: ResolvedPage, layout: PersonalLayout, own: PersonalOwn): ResolvedPage;
```

**The rules, for one container.** R is the role's list. (1) The ids of `order` that are in R, or are the user's own and may stand here, in the user's order, each once. (2) Every other id of R stands behind its nearest predecessor in R that is placed; without one, first. Several such ids keep their order of R. (3) The ids in `hidden` are left out.

- **Menu.** Containers: `root` (the top items) and each item id (its `children`). A group whose children are all left out is left out; an item with a `pageId` of its own stays. `own.pages` belong to `root` alone: each once, placed by `order`, else at the end in their order. **The spec's `PersonalOwn` holds only ids**, so an own page is the item `{ id, key: id, label: {}, children: [] }` with no `pageId`; the menu of the runtime draws nothing for such an item until track TUP3 gives it title and address. Say so in the comment and in a DECISIONS line.
- **Page.** Containers: `<nodeId>/children`, `<nodeId>/<slot name>`, and `<nodeId>#<list>` by `PERSONAL_LISTS`. The root block itself is in no container and always stays. A hidden block goes with all it holds. A container emptied of blocks becomes an empty array.
- **Sections** (Q47.111): one order and one `hidden` for all fields of a `detail` or `form`; each section sorts the fields it holds. Rule 2 is laid within a section: a new field stands behind its nearest placed predecessor **of its section**. A section left without a visible field is left out, never the last one.
- **Own fields** (Q47.103): only those whose `typeId` is the block's record type (`settings.typeId`, compared as text). In `columns`: placed ones where the order says; unplaced ones nowhere. In `fields` of a `detail`: a placed one stands in the section of the nearest field **of the app** before it in `order`, with none before it first in the last section; unplaced ones at the end of the last section, in the order of `own.fields`. Not in `form`, `board`, `tabs`. Never past `max` or `groupMax`: what does not fit is left out, own ones first, never one of R.
- **The last one stays**: when `hidden` would leave a list of `columns`, `fields` or `tabs` below its `min`, the first by the laid order stays. For `tabs`, a tab with a `feature` may not be drawn at all (the block leaves it out when the workspace lacks the feature), so when the list has a tab without one, one of those stays. What the workspace keeps visible is not known here: TUP1S03 cuts such marks before the answer.
- **Nothing to do is nothing done**: an empty layout with nothing of `own` to add returns the input object itself; a container without an entry, and every block above which nothing changed, is the same object as before. Never changes its input.
- **Hostile layouts**: layout and own come from a request or an old row. Any shape that passes the type (ids twice, unknown ids, an id of another container, `__proto__`, 500 ids) gives a valid result and never throws. Read with `Object.hasOwn`, build with `Map` or `Object.fromEntries`; no recursion (an own stack), one pass over the tree: work grows with the tree plus the layout, never with their product.
- places.ts gives TUP1S03 one reading of a base: container key to its groups of ids, what kind it is, which own ids may stand in it. Apply and change must never judge by two readings.
- Rule 14: use `PERSONAL_LISTS`, `nodesOf` where its order fits, and the types of contract.ts.

## Tests

packages/config/test/personal-apply.test.ts; builders of small menus and pages in personal-support.ts. Titles `<name> <n>: ..`:

- `nav` 8: empty layout is the same object; order; hidden; a new item behind its predecessor; a new item first; two new ones keep their order; an emptied group goes; a group with its own page stays.
- `page` 8: empty layout is the same object; children; a named slot; a hidden block with all inside; columns keep `total`; card fields; tabs with their slots kept; untouched branches are the same objects.
- `own` 9: (1) a page without a place stands at the end; (2) a placed page; (3) a page named twice stands once; (4) a column only when placed; (5) a field of another record type nowhere; (6) unplaced fields of a detail at the end; (7) nothing in a form; (8) the 31st column left out and none of the role's; (9) hidden own ones gone.
- `sections` 8: order within sections; a field never changes its section; a section emptied goes; the last one never; an own field behind a field of the second section; with none before it; a new section of the admin; the role hides the first section and the order still holds.
- `hostile` 6: ids twice; an id of another container; `__proto__`, `constructor` as container and id; all tabs, columns, fields hidden; the tab with a feature is not the one that stays; 5,000 nested blocks do not overflow, with the number of visits counted, not timed.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-apply.test.ts 'nav=8' 'page=8' 'own=9' 'sections=8' 'hostile=6'` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S02` passes
- The report has `Rule 14:` and `Interfaces kept:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S02` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: a new id put at the end in place of behind its predecessor; rule 2 laid over all sections at once; an unplaced own field added to `columns`; the record type of an own field not compared; the last tab left out; a copy returned for an empty layout; a lookup without `Object.hasOwn`.

Ask: by which layout does the result hold an id that was in neither input? Does any block of the result fail its schema? What happens to an id that is a child of another container, or stands in two places (row 5 of design section 9)?

## Out of scope

- Operations, cutting, `keepVisible` (TUP1S03); generated proofs (TUP1S04); server and runtime.
