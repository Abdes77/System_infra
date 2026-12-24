# TIMPKS02B · Fixtures: the Swedish and the mixed tables

## Outcome

The fixture set is complete: at least 60 tables in three groups, a third of each held out, with the totals
asserted. The mixed group is the hardest and decides what the measure is worth. (Q40.10)

## Read

- packages/intake/test/fixtures/targets.ts, fixtures/index.ts, test/fixtures.test.ts, test/score.ts (types), and as the
  example the first 5 tables of fixtures/tables/english.ts
- autobuild/steps/TIMPKS02.md: "Tables", "Expectations" and "Titles" hold here word for word
- docs/design/part-40.md 14.3, "Columns"; autobuild/reports/TIMPKS02.review.md (what was corrected)
- **Do not read** the rules of TIMPKS03 and TIMPKS05 (the reason is in TIMPKS02).

## Owns

- packages/intake/test/fixtures/tables/swedish.ts, mixed.ts, fixtures/held-out/swedish.ts, mixed.ts (new), fixtures/index.ts,
  test/fixtures.test.ts (added), docs/DECISIONS.md (added lines)

## Do not change

- The targets, the scorer and its test, the English tables, packages/intake/src/**. What seems wrong there goes under
  `Fixture findings:` for your reviewer.

## Interfaces

- At least 20 tables per group, 7 of them held out. As before you write headers, value pools and expectations, and a
  throwaway seeded script writes the cells: about 12 rows, 25 or more only where a choice needs them.
- `swedish`: Swedish headers and values: org.nr, postal codes with a space, `1 234,50`, `kr`, `ja`/`nej`, `5 maj 2024`, national phones.
  Exactly 3 lists of people whose full name stands under `Namn`, one held out and one with a `Företag` column.
- `mixed`: headers in capitals, with trailing spaces, abbreviated (`Tel`, `Org.nr`, `Addr 1`), without a header (`column_3`),
  repeated (`Email_2`), misspelt, two languages in one table; two date orders in two columns; dates that cannot be told
  apart; both decimal signs; amounts with codes and signs; numbers whose comma cannot be read (`1,234` only); plain
  amounts such as `1234.50`, all different; phones in national form; a colleague's address in an e-mail column (`Handled by`);
  zero-padded article numbers; headers that look like another field (`Contact date`); columns nobody has a field for.
- **Totals over all groups**, asserted in `fixtures.test.ts` with exactly these titles, held-out tables included:
  - `count: tables`: at least 60, 20 a group, 20 held out and at least 6 of them a group; at least 5 with `type: null`,
    at least 12 of each type
  - `count: columns`: at least 480
  - `count: columns with a field`: at least 250; 70 a group; 60 for `person`, 60 for `organisation`, 50 for `sale`; 80 in the held-out ones
  - `count: fields`: every writable field of the three targets except `reference` and `user` ones is expected at least twice
  - `count: kinds`: every kind at least 4 times
  - `count: formats`: day-first, month-first and year-first dates; `/`, `.` and `-`; month names in both languages; a two-digit
    year; a date with a time; an order that cannot be told; both decimal signs; grouping by space, `.`, `,`; an open
    comma; an ISO code, `€` and `kr`; each separator `;` `|` `,`; yes and no in both languages
  - `count: full names`: at least 6 lists of people under a bare `Name` or `Namn`, 3 a language, 2 held out

**Decisions to write:** one line for anything you had to settle about a kind, a format or a field.

**Reviewer.** Print 12 tables of both groups, 5 of them held out, with `pnpm exec tsx packages/intake/test/fixtures/show.ts <id> …` (not the
files in full), work out their columns yourself, then compare with `--answers` (`Review sample:`: ids and differences).
Then read the rules of TIMPKS03: where a rule and an expectation differ, settle it against design 14.3: correct the
fixture, or write `Rule finding: R<n>: <the new reading>, because …` in your report, which binds TIMPKS03. From now on a
fixture found wrong is corrected only by a review step, with the reason in its report.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS02B').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS02B.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS02B:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `fixtures.test.ts` passes with the seven `count:` titles above and those of TIMPKS02
- the report has `Counts:` (as TIMPKS02's, for all groups) and `Fixture findings:` (or "none")

## Out of scope

- Detection, matching, dictionaries; asserting KIMP2a or KIMP2b.
