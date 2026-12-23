# TIMPKS03 · Column profiles: what a column of text cells holds

## Outcome

`detectColumns` says for every column what it holds and how it is written, the same answer every time, and reads at least 95 % of the
fixture columns as expected (KIMP2a). The readers of numbers and dates are their own file: TIMPKS07 reads the same texts when a plan is
applied. (Q40.3)

## Read

- docs/design/part-40.md 14.3, "Columns"; packages/intake/src/types.ts, src/table.ts
- packages/intake/test/score.ts, test/fixtures/index.ts, test/fixtures/tables/english.ts (one example is enough)
- autobuild/reports/TIMPKS02.review.md and TIMPKS02B.review.md: only the lines `Rule finding:`
- packages/money/src/index.ts (`isCurrency`); packages/server/src/inbox/leads-resolve.ts lines 60 to 83

## Owns

- packages/intake/src/detect.ts, src/shapes.ts, src/index.ts (export `detectColumns`)
- packages/intake/test/detect-run.ts, detect.test.ts, detect.node.test.ts, shapes.test.ts, kpi-kinds.test.ts (new); docs/DECISIONS.md
  (added lines)
- only if a package fits better than what is installed (builder rule 14): its lines in packages/intake/package.json,
  pnpm-workspace.yaml, pnpm-lock.yaml (`pnpm install`), tools/checks/pins.mjs and the list in test/imports.test.ts, with
  version, licence and reason under `Used:` in the report and in docs/DECISIONS.md

## Do not change

- packages/intake/test/fixtures/**, test/score.ts and their tests: they are the measure, written from the design and not from the rules
  below. A `Rule finding:` of an earlier reviewer replaces the rule it names. Any other disagreement: keep the rule, list it under
  `Fixture findings:` and go on; your reviewer settles it against design 14.3, corrects the rule or the fixture, and writes the reason.
  If the 95 % fails for that alone, change only a rule that the text of design 14.3 contradicts (line `Rule changed:`, for the reviewer
  to confirm); if there is none, report `STATUS: BLOCKED` with the list.
- **Do not open packages/intake/test/fixtures/held-out/** nor print its cells or misses: only its figure is yours.

## Rules

This section settles what design 14.3 leaves open. TIMPKS05 to TIMPKS09 refer to it.
- **R1 Cells.** Every test looks at the cell after `trim()`. `null` and blank cells are empty. `filled` counts the non-empty cells of
  the whole table. With `f` of them and `s = sampleRows` (default 1,000; a value that is no whole number above 0 counts as the
  default), the sample is all when `f <= s`, else numbers `floor(i · f / s)` for i from 0 to s − 1. `distinct` (capped at 1,000),
  `examples` (first 5 distinct, cut to 80 characters without splitting a surrogate pair) and `confidence` are about the sample. A row
  that is too short has empty cells; the function never throws and never calls `assertTable`.
- **R2 Order.** The first kind that holds wins: `empty`, `boolean`, `email`, `url`, `date`, `dateTime`, `money`, `phone`, `identifier`,
  `number`, `longText`, `multiChoice`, `choice`, `text`. Kinds from `boolean` to `phone` and `number` hold when
  `reads × 100 >= sampled × 95`.
- **R3 Confidence** is `reads / sampled` to four decimals for those; 1 for every other kind (each cell reads as text). `format` has
  only the members named here and is absent when it has none.
- **R4 Length first.** Before any pattern a cell longer than the kind allows does not read: boolean 20, date and dateTime 64, number
  and money 64, phone 40, email 254, url 2,000, identifier 64. No pattern has nested repetition; each runs in time linear in the cell.
- **R5 boolean.** Pairs `true/false`, `yes/no`, `y/n`, `ja/nej`, `j/n`, `sant/falskt`, compared in lower case. `y/n` and `j/n` count
  only when their first word occurs. `1` and `0` are numbers. `trueValues` and `falseValues` hold both words, in lower case, of each
  pair seen, in this order.
- **R6 email** `^[^\s@]+@[^\s@]+\.[^\s@]+$`. **url**: starts with `http://`, `https://` or `www.` and has no space, or is a bare host
  (optional path) whose last label is in a short list in the code
  (`com net org info biz io co app dev eu se no dk fi de uk us ca nl fr es it pl nu ai`), so `anna.berg` is not a web address.
- **R7 Dates.** Shapes: three numbers with one repeated separator `/`, `.` or `-` (`S`): `yyyySMMSdd`; `ddSMMSyyyy` and `MMSddSyyyy`;
  with a two-digit year `ddSMMSyy` and `MMSddSyy`, and only for three two-digit parts with `-` also `yy-MM-dd`. Month names, English or
  Swedish, full or short, any case, optional dot: `d MMM yyyy`, `d-MMM-yyyy`, `d MMM yy`, `d-MMM-yy`, `MMM d, yyyy`, `MMM d yyyy`
  (always `MMM`, also for full names). One-digit days and months read under the two-letter form. A real calendar day only. A year of
  four digits starts at 1000; `yy` 00 to 49 is 2000 to 2049, 50 to 99 is 1950 to 1999. Eight digits in a row are a number, not a date.
- **R8 Which order.** The shape with the most reads is `format.date`. When several share the most, all are listed in
  `dateAlternatives`, in the order day-first, month-first, year-first, and `format.date` is the first of them; otherwise
  `dateAlternatives` is absent. All cells `05.06.2024` therefore list both orders, with dots too.
- **R9 dateTime.** A date shape, then a space, `T` or `, `, then `HH:mm`, `HH:mm:ss`, `h:mm a` or `h:mm:ss a`. A fraction of a second
  and an own offset (`Z`, `+01:00`, `+0100`, `+01`) after it are allowed and not part of the pattern. The pattern goes into
  `format.date` (`yyyy-MM-dd'T'HH:mm:ss`), alternatives as R8. A column mixing dates with and without a time is neither.
- **R10 Numbers.** An optional sign (`-`, U+2212, `+`) or round brackets for a negative; digits; groups of exactly three after a first
  group of one to three that is not `0`; an optional decimal part. A whole part with a leading zero (`0123`) is no number, so postal
  codes and phones are not. No exponent, no per cent sign. Formats in this order: `{.}`, `{,}`, `{, space}`, `{. space}`, `{. ,}`,
  `{, .}`, `{. '}`, `{, '}` (decimal, thousands); `space` also stands for U+00A0 and U+202F and `'` for U+2019. Keep those with the
  most reads. If they give the same value for every sampled cell, take the first (whole numbers: `decimal: '.'`). If not (`1,234` only:
  1.234 or 1234), leave **both** `decimal` and `thousands` out: the kind stands and the reading stays open.
- **R11 money.** A number of R10 with a currency mark before or after it, a space allowed between: an ISO code in capitals
  (`isCurrency`), `€`, `£`, `$`, `¥`, `kr`, `kr.`, `:-`. Holds when 95 % read as amounts and at least half carry a mark.
  `format.currency`: the ISO code when every mark can mean that one currency (`€` EUR, `£` GBP); the sign itself (`$`, `¥`, `kr`, also
  for `:-`) when only signs that several currencies use occur; absent for a mix.
- **R12 phone.** Digits, spaces and `+ - / . ( )` with 7 to 15 digits and either `+` or `00` first and valid by
  `parsePhoneNumberFromString`; or one leading `0` and 8 to 11 digits; or the shape `(ddd) ddd-dddd`, `ddd-ddd-dddd`, `ddd.ddd.dddd`.
  So `556677-8899` is a code, not a phone.
- **R13 identifier.** At least two sampled cells, all distinct, each either plain digits or a code: no white space, at least one digit,
  only letters, digits and `. _ / # : -`. **Never** when 95 % of the cells read as R10 numbers and one of them has a sign, brackets, a
  decimal part or grouping: `1234.50`, `99.95`, `-5.00` are amounts, so `number` (as `1234,50` is), distinct or not. Cases for both
  signs, `.` and `,`, grouping and `1.2`. When every cell is a whole number of R10 without grouping, `format` is `{ decimal: '.' }`, so
  TIMPKS05 may still give it to a number field.
- **R14 longText**: one sampled cell over 255 characters or with a line break. **choice**: at most 20 distinct values,
  `distinct × 5 <= sampled`, each at most 60 characters. **multiChoice**: separators `;` `|` `,` in this order; at least one cell holds
  it; the trimmed non-empty pieces meet the three rules of `choice` (counted in pieces); for `,` also some piece is a whole cell
  elsewhere, so `Stockholm, Sweden` is not a list. `format.separator` is it.

## Interfaces

- `detectColumns(table: SourceTable, options?: { sampleRows?: number }): ColumnProfile[]`, one per column.
- `src/shapes.ts` (internal): the lists of R7, R9, R10; `readDecimal(text, { decimal, thousands }): string | null` (a plain
  `-1234.50`); `splitMark(text): { amount: string; mark: string | null }`; `currenciesOf(mark): readonly string[]`;
  `canonicalMonths(text): string` (month words to the English short form). Dates are checked here with whole numbers, not with
  `date-fns` (cost: 1,000 cells × all shapes × 500 columns); `shapes.test.ts` proves that every shape agrees with `date-fns` `parse`
  (`in: utc`, reference date 1 January 2000) on at least 40 texts, titles `shape: …`, one test per date shape of R7 and joiner of R9.
- `kpi-kinds.test.ts`: `scoreKinds(detectColumns)`; prints `KIMP2a <share> % (<right> of <columns>), held-out <share> %` and its misses
  with `process.stdout.write`. Two tests, `KIMP2a: all tables` and `KIMP2a: held-out tables`, **assert**
  `toBeGreaterThanOrEqual(LIMITS.kinds)` (95, from test/score.ts). They stay from now on.

**Decisions to write:** one line each, from the rules above: R1's sample, R2's order, R5's `1`/`0`, R7's two-digit years and
`yyyyMMdd`, R8 with dots, R10's open decimal, R11's signs, R12's national forms, R13 (an amount is not an id, although design 14.3 says
"a number or a code"), R14's `,` rule.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS03').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS03.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS03:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `detect.test.ts` and `detect.node.test.ts` run the same cases in both environments; at least 70 titles start `R1:` … `R14:`, each
  rule at least twice, R7, R8, R10, R11 and R13 at least 6 times
- `kpi-kinds.test.ts` passes on all tables and on the held-out ones; `shapes.test.ts` passes; the report has the lines `KIMP2a:` and
  `Fixture findings:` (or "none")
- the same table twice gives equal profiles; a table of 200 columns by 1,000 rows is profiled in the report's `Time:` line (aim under 3
  s)

## Out of scope

- Headers (TIMPKS05); reading a value into a record value (TIMPKS07).
