# TIMPKS09 · The proposal by rules, with KIMP2b asserted

## Outcome

`proposePlan` puts the pieces together: tables in, a valid plan and a list of open questions out, with no AI.
The fixtures show how good it is, on all tables and on the held-out ones (KIMP2b). (Q40.8, Q40.10; the signatures
were built in TIMPKS05, the generated tables and the readings command follow in TIMPKS09B)

## Read

- docs/design/part-40.md: M3, 14.3 "The proposal by rules"; autobuild/SPEC.md: Q40.8, Q40.10, "KPIs of this track"
- packages/intake/src/types.ts, src/headers.ts, test/score.ts, test/plan-samples.ts
- autobuild/reports/TIMPKS05.md: only the lines `KIMP2b interim:` and `For TIMPKS09:`
- not needed in full: `findOption(map, text)` of src/transforms.ts gives the `OptionRef` or `undefined` (T12);
  src/plan.ts exports `planSchema` (zod), `planIssues(plan, { tables, targets })`, `loadOrder(plan)`

## Owns

- packages/intake/src/propose.ts, src/index.ts (export `proposePlan`); src/headers.ts within its rules; test/propose.test.ts,
  test/kpi-mapping.test.ts, test/map-with-plan.ts (new); added headers in dictionaries/*.json and added lines in
  test/language-differences.json; docs/DECISIONS.md (added lines)

## Do not change

- packages/intake/test/fixtures/**, test/score.ts and every earlier test: they are the measure. A wrong fixture is
  listed under `Fixture findings:`; only your reviewer may correct it, with the reason. tools/**.
- **Do not open test/fixtures/held-out/** nor print its cells or misses: only its figures are yours.

## Rules

- **O1 Type.** The first of `rankTypes` when its score is at least 0.5 **and at least 0.1 above the second**, both with all
  columns and once more without the columns whose concept is `record.name` (a bare `Name` or `Namn`; if no other column is
  left, or the first is then another type, it is not settled). Else no object for the table and `type_unknown` (its columns are not
  listed one by one). So `Name, Email, Phone, City`, with or without `Company`, is a question and never a list of
  organisations. Also `type_unknown`: a table whose name another table already has, and every table after the fiftieth object.
- **O2 Transforms** from profile and field type: `text` for `text` and `longText`; `email`; `url`; `phone` with
  `hints.defaultCountry` when `libphonenumber-js` knows it; `number` with the profile's signs; `date` with `format.date`; `dateTime`
  with `format.date` and `hints.zone`; `boolean` with the profile's lists; `user` by email. Where something the transform
  needs is missing, there is no field and the column is `column_unmatched`: `decimal` is absent; no valid `hints.zone`; no
  valid country while half or more of the phone cells lack a leading `+` or `00` (each would be dropped as
  `invalid_phone`). A wrong or lost value is worse than a question. `onError` is `skip_value`.
- **O3 Money.** Currency: a column of the table whose concept is `money.currency` and whose cells are all ISO codes (exactly
  one such column; it then counts as used), so a mark that disagrees shows as an issue; else the profile's ISO code; else
  a valid `hints.defaultCurrency`, which a profile's sign (`$`, `kr`, `¥`) must allow. A `money` column with a mix of marks and
  no currency column, and everything else, is open.
- **O4 Choices.** Every distinct value of the whole column gets a key (its first spelling; values equal in lower case
  share it): the option whose label is equal by T12's finding, else `{ newOption }`. `other` is `new`. `multiChoice` uses
  the profile's separator, `;` when it has none. Over 2,000 keys, or a value over 200 characters: open.
- **O5 `sourceId`**: the only column of kind `identifier` whose concept is `record.id` **and whose filled cells, trimmed, are all
  distinct in the whole table** (the profile saw only a sample; a repeat would let later rows overwrite earlier
  records). It is then not listed as open; with any repeat `sourceId` stays unset and the column is open.
  `match` is always `{ by: 'link' }`.
- **O6 Owner.** A column with concept `record.owner` or `record.owner_email`, kind `email`, that no field took, fills
  `{ system: 'ownerId' }` by `user`, one column only.
- **O7 References.** A column matched to a `reference` field is looked up in the other proposed objects whose type is
  `referenceTo`. By `sourceId` when all its distinct values are in that table's `sourceId` column; else by the one
  column there whose cells, in the whole table, are all distinct and hold all of them. Exactly one object and way must
  fit, and the reference must not close a cycle with those already placed (table order, then column order); else no
  field and `reference_unresolved`. A table may point at itself.
- **O8 New fields** (`allowNewFields`): a column with data, a header (H2), no match and no contest (`isContested`) becomes a
  `newField` of its kind (`identifier` as `text`), key from the header (`normalizeHeader`, other letters to `_`, a letter first, at
  most 40, `field_<n>` when nothing is left, `_2` and on when taken), label the trimmed header cut to 200. Else it is open.
- **O9 `open`** in table order, then column order. `date_order` is listed for a field whose profile has
  `dateAlternatives`; the field is mapped with the first. `empty` columns are never listed.
- **O10 Always valid.** The answer passes `planSchema` and `planIssues` finds no error (warnings may stay). A table with more
  than 200 usable columns fills the first 200; a plan over the byte limit loses its largest maps, then its last fields,
  until it fits; what is dropped is `column_unmatched`. Invalid hints count as absent. No input is changed.

## Interfaces

- `proposePlan(input: { tables: { table: SourceTable; profiles: ColumnProfile[] }[]; targets: TargetType[]; dictionary:
  Dictionary; hints?: ProposeHints }): { plan: IntakePlan; open: OpenItem[] }`.
- `test/map-with-plan.ts` exports `mapWithPlan(table, targets): Mapped`: a proposal (dictionary `en` and `sv`, hints SE, SEK,
  Europe/Stockholm, no new fields) as the scorer reads it. `kpi-mapping.test.ts` prints `KIMP2b …` for all and held-out
  tables and the misses; `KIMP2b: all tables` and `KIMP2b: held-out tables` assert `mappingFailures(mapWithPlan)` empty, each with
  `LIMITS.right`, `LIMITS.wrong` and `LIMITS.type` of test/score.ts; a third test proves O10 for every fixture.
- **To raise the figures**: at most **three rounds**, before any full verify: correct the code within the rules, or add a
  header people usually write (D1 to D5 of autobuild/steps/TIMPKS04.md), never because a fixture has it. List each under
  `Dictionary additions:` with the reason; your reviewer strikes what is not general. **The wrong fields win**: a stricter
  reading that maps less but prevents a wrong field is taken, never the other way round. If a limit is still missed after
  the third round, report `STATUS: BLOCKED` with the misses sorted by cause (rule, dictionary, fixture), without a verify.
- `Time:` in the report: `proposePlan` for a table of 500 columns and 1,000 rows against 50 targets of 200 fields (aim under 10 s).

**Decisions to write:** O1's margin and the bare name, O2's open signs, zone and country, O3's order, O4's `other`, O5's whole
column, O6, O7, O8, O10's cutting, and `full names in one column stay open: rules do not split them (TIMPP and TIMPA may)`.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS09').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS09.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS09:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `propose.test.ts` passes: at least 45 tests with titles starting `O1:` … `O10:`, each rule at least twice, O1 at least 5 times (the
  two tables above, in both languages), O5 with a repeat outside the sample of 1,000, O7 with two tables
- `kpi-mapping.test.ts` and `kpi-kinds.test.ts` pass, on all tables and on the held-out ones
- the report has the lines `KIMP2b:`, `Fixture findings:`, `Dictionary additions:`, `Rounds:` and `Time:`

## Out of scope

- Generated tables, the readings command (TIMPKS09B); the AI's proposal (TIMPA), vendor profiles (TIMPP), new types.
