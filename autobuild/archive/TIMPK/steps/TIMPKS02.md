# TIMPKS02 · Fixtures first: targets, scorer and the English tables

## Outcome

Before any detection or matching code exists, the package holds three made-up targets, the code that scores an implementation, and at
least 20 English tables with what a careful person would say of each column. They are the example TIMPKS02B follows for the Swedish and
mixed ones. The later steps are judged by these figures and may not edit them: this is the measure of the track (KIMP2a, KIMP2b).
(Q40.10)

**How the tree stays green.** Nothing here asserts a target. TIMPKS03 adds the assertion of KIMP2a, TIMPKS09 that of KIMP2b, each with
the code that meets it. Nothing is skipped or expected to fail.

## Read

- autobuild/SPEC.md: Q40.3, Q40.10, "KPIs of this track"
- docs/design/part-40.md 14.1 and 14.3 from "What the caller says" to the end of "Columns" (not "Headers")
- autobuild/steps/TIMPKS04.md, only its section "Concepts"; packages/intake/src/types.ts, src/table.ts
- **Do not read** the rules of TIMPKS03 (how a kind is found) and TIMPKS05 (how a header is matched): a measure written from them would
  only show that the code follows its brief. Your reviewer compares the two.

## Owns

- packages/intake/test/fixtures/** (new), test/score.ts, test/score.test.ts, test/fixtures.test.ts (new); docs/DECISIONS.md (added lines)

## Do not change

- packages/intake/src/**, package.json, any other path.

## Interfaces

**Targets** (`fixtures/targets.ts`, `TARGETS: TargetType[]`): general words, English and Swedish labels, concepts from TIMPKS04's list,
`indexed` where a match field makes sense. A field carries every concept that means it for its type (`organisation.name` also
`record.name`; `organisation.phone` also `person.phone`).
- `person`: `first_name` (required), `last_name`, `email`, `phone`, `mobile` (phone), `job_title`, `organisation` (reference), `status`
  and `language` (choice, with options), `birthday` (date), `street`, `postal_code`, `city`, `country`, `newsletter` (boolean), `note`
  (longText), `created` (dateTime, not writable)
- `organisation`: `name` (required), `number` (text), `email`, `phone`, `website` (url), `industry` (choice), `employees` (number),
  `turnover` (money), `street`, `postal_code`, `city`, `country`, `tags` (multiChoice), `note`
- `sale`: `name` (required), `amount` (money), `stage` (choice), `probability` (number), `person` and `organisation` (references),
  `close_date` (date), `source` (choice), `owner` (user), `note`, `number` (text, not writable)

**Tables.** `fixtures/tables/<group>.ts`, and a third of each group in `fixtures/held-out/<group>.ts` (here `english.ts`: at least 14 and
7). `fixtures/index.ts` gives `FIXTURES` (all), `HELD_OUT` and `toTable`. All TypeScript:

```ts
export interface FixtureColumn { kind: ColumnKind; format?: ColumnProfile['format']; field: string | null; note?: string }
export interface FixtureTable { id: string; group: 'english' | 'swedish' | 'mixed'; name: string;
  type: 'person' | 'organisation' | 'sale' | null; columns: string[]; expect: FixtureColumn[]; rows: string }
```

`rows` is one template string: a line per row, cells separated by `¦`, nothing trimmed, an empty piece is `null`.
- **You write headers, value pools and expectations; a throwaway seeded script in a scratch folder writes the cells.** The committed file
  is its plain output. About 12 rows a table; 25 or more only where a `choice` or `multiChoice` column needs them (design: at most a
  fifth of the filled cells distinct). Invented data, `example.com` addresses, no real person, nothing copied.
- Tables as exported by address books, simple CRMs, invoice programs and self-made sheets, 5 to 16 columns; at least 160 columns, 85 of
  them with a field. Exactly 3 are lists of people whose full name stands under `Name`, one of them held out and one with a `Company`
  column (`type: 'person'`, the name's `field: null`). At least 2 are `type: null` (products, bookings).
- `fixtures/show.ts <id>… [--answers]` prints headers and 8 rows of a table; the expectation only with `--answers`.

**Expectations.** `kind` as design 14.3 defines it on the cells, `format` in this notation, absent when it says nothing:
- `date`: a `date-fns` pattern, two letters for day and month (`dd/MM/yyyy`, `yyyy-MM-dd`, `dd.MM.yy`), `MMM` for every month name
  (`d MMM yyyy`, `MMM d, yyyy`); with a time `yyyy-MM-dd HH:mm`, `…'T'HH:mm:ss`, `… h:mm a`. When the order cannot be told:
  `dateAlternatives` (day-first, month-first) and `date` the first of them.
- `decimal`, `thousands` (`space` as ` `): for numbers and money; whole numbers without grouping `decimal: '.'` alone, also when they are
  all different and so an `identifier`; when `1,234` could be both, neither member.
- `currency`: the ISO code when the marks mean one currency, else the sign (`$`, `kr`); none for a mix or no mark.
- `separator`; `trueValues` and `falseValues`: the words of the pair, lower case.
- An amount or a measure (decimals, a sign, grouping) is a `number` even if all values differ; an `identifier` names a row.

`field` is what a careful person picks from header and cells, whatever matching code will manage: `null` when no writable field of the
type means it, when the person would have to ask, when the table has no type, for a full name in one column, for a column that would fill
a `reference` field, or a `user` field with anything but e-mail addresses, for the source's own id (reason in `note`).

**The scorer** (`test/score.ts`, pure; imports no implementation):

```ts
export const LIMITS = { kinds: 95, right: 60, wrong: 2, type: 80 } as const;
export type Detect = (t: SourceTable) => ColumnProfile[];
export interface Mapped { typeKey: string | null; fields: (string | null)[] }          // one per column
export interface KindScore { columns: number; right: number; share: number }
export interface MappingScore { withField: number; right: number; wrong: number; rightShare: number; wrongShare: number;
  tables: number; typeRight: number; typeShare: number }
export function scoreKinds(detect: Detect): { all: KindScore; heldOut: KindScore; misses: string[] };
export function scoreMapping(map: (t: SourceTable, targets: TargetType[]) => Mapped):
  { all: MappingScore; heldOut: MappingScore; misses: string[] };
export function kindFailures(detect: Detect): string[];      // figures under LIMITS, `all` and `heldOut`, as text
export function mappingFailures(map: (t: SourceTable, targets: TargetType[]) => Mapped): string[];
```

Percent with one decimal, rounded down for `right`, `type` and kinds, up for `wrong`. A kind is right when `kind` and every member of
`format` are equal, a missing one included; the two word lists as sets. A field is right when it equals the expected one and the type is
right; wrong when any field was given and it is not the expected one, columns that expect `null` included; both shares are of
`withField`. `misses` are lines (`en-07 "Org.nr" expected … got …`) without cells, and **never name a held-out table**: of those only the
figures leave this file.

**Titles.** `fixtures.test.ts`: `count: …` (the English numbers above), `rows: …` (a cell per column, `assertTable`), `field: …` (exists,
writable, once a table), `expect: <kind> …` (one for each of the 14 kinds, the design's own condition on the cells). `score.test.ts`:
`limits: …`, `score: …` (fakes: the expectation, nothing, one wrong column, a wrong type), `held-out: …` (a miss there is not listed).

**Decisions to write:** the runner asserts nothing itself, TIMPKS03 and TIMPKS09 do; wrong fields are counted against the columns that
have a field, right fields under a wrong type as wrong; reference columns, and user columns without e-mail addresses, expect no field;
the held-out third.

**Reviewer.** Print 7 tables with `show.ts` (not the files in full), work out their columns yourself, then compare (`Review sample:`).
Then read the rules of TIMPKS03: where a rule and an expectation differ, settle it against design 14.3: correct the fixture, or write
`Rule finding: R<n>: <the new reading>, because …`, which binds TIMPKS03.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS02').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS02.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS02:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `fixtures.test.ts` and `score.test.ts` pass with the titles above, nothing skipped
- the report has `Counts:` (tables, columns, columns per kind, columns with a field, tables per type; held-out apart)

## Out of scope

- Swedish and mixed tables (TIMPKS02B); detection, matching, dictionaries; asserting KIMP2a or KIMP2b.
