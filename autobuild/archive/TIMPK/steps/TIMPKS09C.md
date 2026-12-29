# TIMPKS09C · A fresh set of tables, made before anything is measured on it

## Outcome

At least 21 new fixture tables, 7 English, 7 Swedish and 7 mixed, in files of their own (`FRESH`). They are the independent proof of the
proposal by rules: the limits of its type rule were chosen with the figures of the held-out tables in view, so those prove nothing about
the limits any more. TIMPKS09D measures the fresh tables; this step measures nothing. (Q40.10, KIMP2b)

**The set is worth only what its independence is worth.** You write what real files look like and what a careful person says of them,
without knowing how the code works, what it finds hard, or which words it knows.

## Read

- docs/design/part-40.md 14.3: only "What the caller says about the workspace" and "Columns" (the kinds and formats), up to "Headers"
- packages/intake/test/fixtures/types.ts, fixtures/targets.ts, `toTable` in fixtures/index.ts, fixtures/show.ts
- packages/intake/test/fixtures/tables/swedish.ts, the first 4 tables: the format and the difficulty
- autobuild/steps/TIMPKS02.md, only "Tables", "Expectations"; autobuild/steps/TIMPKS02B.md, only the bullets `swedish` and `mixed`

**Do not read** (your reviewer neither), and do not search in them: packages/intake/src/**, packages/intake/dictionaries/**,
packages/intake/test/fixtures/held-out/**, the other tests of the package; the lines on headers, scores and O1 to O10 in docs/DECISIONS.md;
autobuild/reports/TIMPKS*.md, autobuild/failed/**, `git stash`, the other briefs of this track, autobuild/PLAN_REVIEW.md, autobuild/plan.json (print your checks with the
command below). If you saw one of them, say so under `Not read:`. Add to docs/DECISIONS.md with `printf … >>`, without opening its end.

## Owns

- packages/intake/test/fixtures/fresh/english.ts, swedish.ts, mixed.ts, index.ts, show.ts; packages/intake/test/fresh.test.ts (all new)
- docs/DECISIONS.md (added lines)

## Do not change

- Every other file of packages/intake. `FIXTURES` and `HELD_OUT` keep their tables and counts (61 and 21): `FRESH` is never added to them,
  and fixtures/index.ts does not export it.

## Interfaces

- `fixtures/fresh/index.ts` exports `FRESH: FixtureTable[]` (type from `../types.ts`). Ids `fresh-en-01` …, `fresh-sv-01` …, `fresh-mx-01` …;
  `group` is `english`, `swedish` or `mixed`. The three targets of targets.ts, unchanged.
- **You write headers, value pools and expectations; a throwaway seeded script in a scratch folder writes the cells**, as TIMPKS02 did.
  5 to 16 columns, about 12 rows, 25 or more only where a choice needs them. Invented data, `example.com` addresses, nothing copied.
- **Each group of 7**: 2 lists of people, 2 of organisations, 2 of sales, and 1 that is none of the three (`type: null`, every `field` null;
  three different subjects, such as equipment, courses, vehicles).
- **The hard ones, as many as in the existing groups:**
  - at least 3 lists of people with the full name under a bare `Name` or `Namn`, one a group, one of them with a `Company` or `Företag`
    column. Type `person`, the name's `field: null`;
  - at least 3 more tables, one a group, in which people and organisations are easy to confuse: an organisation list under a bare
    `Name`/`Namn` with e-mail, phone and town; organisations with a contact person's columns; people with several columns about
    their employer. The type is what the cells show a careful person. Name them in the report under `Ambiguous:`.
- **Mixed or untidy**: capitals, trailing spaces, abbreviations, a column without a header, repeated and misspelt headers, two languages, signs and
  separators mixed, columns nobody has a field for. The other two groups are ordinary exports, not all tidy.
- Choose the headers as different programs and people write them, not from one style, and not the lists of the example file again.
- `field` and `kind` follow "Expectations" of TIMPKS02 word for word: `field: null` when no writable field means it, when a person would have to ask, for a
  full name in one column, a reference, the source's own id, a `user` field without e-mail addresses.
- `fixtures/fresh/show.ts <id>… [--answers]`: as fixtures/show.ts, for `FRESH`. For you and your reviewer only.
- `fresh.test.ts`, **validity only**: it imports no detection, matching or proposal and asserts no target, so the tree stays green. Titles:
  - `fresh: count of tables`: at least 21, 7 a group, 6 of each type, 3 with `type: null`; ids unique and starting `fresh-`; none in `FIXTURES`
  - `fresh: count of columns`: at least 190, 5 to 16 a table; at least 120 with a field, 30 a group
  - `fresh: count of bare names`: at least 3 `person` tables with a column `Name` or `Namn`, one a group, its `field` null; one also has
    `Company` or `Företag`; at least 1 `organisation` table with a bare `Name` or `Namn`
  - `fresh: rows`: `assertTable` passes, a cell and an expectation per column, at least 10 rows
  - `fresh: fields`: exist in the target, writable, no reference, once a table; a `user` field only on kind `email`; none when `type` is null
  - `fresh: no table repeats the headers of an earlier one` (a failure names only the fresh id)

**Decisions to write:** that the fresh tables were made without sight of the code, the dictionaries, the held-out tables and any figure;
that nobody may change one after TIMPKS09D measured it.

**Reviewer.** Print 9 tables, 3 a group and the ambiguous ones among them, with `fresh/show.ts` (not the files in full), work out type, kinds and fields yourself,
then compare with `--answers` (`Review sample:`: ids and differences). Settle a difference against design 14.3 and "Expectations", never by asking what the
code would do. Is the set as hard as the example, neither a trap nor a gift? This is the last chance to correct a table. Do not run `proposePlan`,
`matchHeaders`, `rankTypes` or `detectColumns` on a fresh table; nor may the builder.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS09C').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair your new files. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS09C.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS09C:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `fresh.test.ts` passes with the six titles above, nothing skipped; `fixtures.test.ts` passes unchanged
- the report has `Counts:` (tables, columns, columns with a field, tables per type, by group), `Ambiguous:` (ids, and why) and `Not read:` (that
  none of the listed files was opened, or which was)

## Out of scope

- Measuring anything on these tables, the scorer, the proposal (TIMPKS09D); changing an existing table.
