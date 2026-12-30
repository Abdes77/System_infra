# TUP1S01 · The lists inside the settings of blocks

## Outcome

One closed table says, for each kind of block that holds a list in its settings, how the ids of the list are read, how they are put back, and how few and how many there may be. A test fails when a block is registered that the table does not know.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once for TUP1S01, on the commit that closes TUP1S01, and the last gate of TUP1S02 asks for it. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S01: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: "Where the track starts", Q47.101, Q47.106, Q47.111; docs/design/part-47.md section 5
- packages/config/src/personal/ids.ts and own.ts (the tone and size of a file of this folder), packages/config/src/index.ts lines 75 to 85
- packages/blocks/src/blocks/<type>/settings.ts of `list`, `detail`, `form`, `board`, `tabs`; packages/blocks/src/standard.ts and registry.ts
- packages/config/test/personal-ids.test.ts (form of a test here)

## Owns

- packages/config/src/personal/lists.ts (new); one export line in packages/config/src/index.ts
- packages/config/test/personal-lists.test.ts and packages/blocks/test/personal-lists.test.ts (new); docs/DECISIONS.md (`- TUP1S01:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. No block's settings schema.

## Interfaces

Names are **final**; TUP1S02 to TUP1S04 and tracks TUP2 and TUP6 use them.

```ts
export interface PersonalList {
  /** The list's name in a container's key: `<nodeId>#<list>`. */
  list: 'columns' | 'fields' | 'cardFieldIds' | 'tabs';
  /** Least and largest number in the whole block; `groupMax`: in one group (a section). */
  min: number; max: number; groupMax: number;
  /** Whether an own field of the block's record type may stand here. */
  own: boolean;
  /** The ids in the order of the settings, by group: a section of `fields`, else one group. Null: no list here. */
  read(settings: unknown): string[][] | null;
  /** The settings with the list as `groups` says, one entry for each group `read` gave; an empty section goes. */
  put(settings: unknown, groups: readonly (readonly string[])[]): unknown;
}
export const PERSONAL_LISTS: Readonly<Record<string, PersonalList>>; // by block type
```

| Block | list | group | min | max | groupMax | own |
| --- | --- | --- | --- | --- | --- | --- |
| `list` | `columns` (`{ field, total? }`, id = `field`) | one | 1 | 30 | 30 | yes |
| `detail` | `fields` (all `sections[].fields`) | a section | 1 | 1200 | 60 | yes |
| `form` | `fields`, the same | a section | 1 | 1200 | 60 | no |
| `board` | `cardFieldIds` | one | 0 | 3 | 3 | no |
| `tabs` | `tabs` (id = `id`) | one | 1 | 20 | 20 | no |

- The spec says "`list` 1 to 30 columns" only. The code has more, and the brief follows the code: a `list` with a `viewId` may have no columns, and `cardFieldIds` may be empty. **An empty list is no list**: `read` gives null. **A `list` with a `viewId` is none either**, whatever its `columns` say: `listWithView` (packages/blocks/src/blocks/view.ts) puts the columns of the view in their place, so an arrangement would be stored and never seen, and the functions of this folder are not given the views. None of the 16 lists of templates/crm has a `viewId` today (count again); a `- TUP1S01:` line in docs/DECISIONS.md says this and the count. A board may lose all its card fields (min 0): its settings stay valid.
- Settings come raw from the configuration, by the block's version `v`. A shape that is not the expected one (no object, no array, an item without a text id, an id twice in the block) gives null and never throws. An id is any text: a system field's name too, `__proto__` too.
- `put` keeps each remaining item as the very object it was (a column's `total`, a tab's `label` and `feature`), and every other member of the settings; for an own field it makes `{ field: id }` in `columns`, the id in `fields`. It never changes its input. `put(s, read(s))` answers settings equal to `s`. A section with no id left is left out. A section keeps its `title`.
- Look up by `Object.hasOwn(PERSONAL_LISTS, type)`: a block type called `constructor` has no list.
- `@erp/config` cannot import `@erp/blocks` (blocks imports config). So the numbers stand here, and the test in packages/blocks holds them to the schemas of the blocks.
- Rule 14: reuse the types of ../contract.ts; the line `Rule 14:` of the report names what you looked for and reused.

## Tests

- packages/config/test/personal-lists.test.ts, titles `lists 1: ..` to `lists 9: ..`: (1) each of the five reads its ids in order; (2) sections as groups; (3) `put` of what was read is equal; (4) a new order keeps each item whole; (5) an own field in `columns` and `fields`; (6) an emptied section goes, the others keep their titles; (7) an empty list is null, and so is a list with a `viewId`, with columns and without; (8) damaged shapes, ids twice, `__proto__` and `constructor` never throw; (9) nothing is changed in place (`deepFreeze` of packages/config/test/gen.ts).
- packages/blocks/test/personal-lists.test.ts, titles `registry 1: ..` to `registry 4: ..`: (1) every block of `registerStandardBlocks` is in the table or in `WITHOUT`, a map in the test from the type to one sentence why (datasource.table, chart, timeline and the others), and no line of `WITHOUT` is of a block that is gone or in the table; (2) for each of the five, the block's own schema takes settings with `min` and with `max` ids and refuses one less (where min is 1) and one more, per section too; (3) what `put` makes passes the schema; (4) an array of ids in the settings of a block in `WITHOUT` is not overlooked: the test lists the array members of each schema it can see and wants each named in the sentence.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-lists.test.ts 'lists=9'` passes
- `node autobuild/steps/tup1-checks.mjs cases packages/blocks/test/personal-lists.test.ts 'registry=4'` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass, one after the other
- `node autobuild/steps/tup1-checks.mjs surface TUP1S01` passes
- The report has `Rule 14:` and `Interfaces kept:` (each name above as built, or what differs and why)

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S01` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: a column's `total` lost by `put`; the max of `columns` 31; a block taken out of both tables; an id twice accepted; `put` that writes into its input; the empty list read as one empty group; a list with a `viewId` read by its columns.

Ask: does each number stand in the block's schema? Is there a sixth block whose settings hold a list a user would want to order? Is a sentence in `WITHOUT` true?

## Out of scope

- Laying together, operations, anything drawn or stored. Lists that hold no ids of fields or tabs (sort, filters, quick actions).
