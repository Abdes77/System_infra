# TIMPAS08E · One rule for a scale in a header

## Outcome

No header that says a scale, thousand, million or billion, however written, lets an amount through that is too small by that factor. TIMPAS08D did it for a list of thousands and millions, to which its review had to add four more; this step makes it one rule. (Q40.64; the chain session's order of 24 December 2026, which opens `packages/intake` for this repair too)

## Read

- packages/intake/src/shapes.ts: `saysScale`, what stands above it, `headerCurrency`; packages/server/src/intake/ai-map-request.ts: the same reader, `readHeader`; ai-map-answer.ts: `numberTransform`
- autobuild/reports/TIMPAS08D.md, `Left out:`; TIMPAS08D.review.md; packages/intake/test/header-scale.test.ts, packages/server/test/intake/ai-map-header-scale.test.ts; docs/DECISIONS.md, the lines `- TIMPAS08D:`

## Owns

- packages/intake/src/shapes.ts; packages/server/src/intake/ai-map-request.ts; packages/intake/src/propose.ts and packages/server/src/intake/ai-map-answer.ts only if needed
- packages/intake/test/header-scale-rule.test.ts (new), packages/server/test/intake/ai-map-header-scale-rule.test.ts (new)
- packages/intake/test/header-scale.test.ts: only the two headers `Price 1,000 SEK` and `Price 1'000 SEK` leave the list of those that read as before, and stand in the new file as questions (at most two lines of the old file change); name it under `Tests corrected:`
- docs/design/part-40.md, docs/DECISIONS.md: added lines only

## Do not change

- Any other file of `packages/intake`: no export, no exported type or shape, no new kind or member in `OpenItem`, no change to `MATCH_TYPES`, `KEY_CASES`, the dictionary, `applyPlan` or a fixture. If it cannot be done without that: `STATUS: BLOCKED`, saying what is missing.
- Any other file of `packages/server/**`; `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- Existing tests, cases, checks, but for that list: the gate refuses a removed or changed line in them. If one holds the old reading of such a header, leave it, name it under `Test findings:`, and if that stops the step, `STATUS: BLOCKED`.
- **Never open** `packages/intake/test/fixtures/held-out/` or `fixtures/fresh/`, nor print a cell, header, id or miss of them: figures only. Nothing is tuned for a figure of these tables.

## The rule

Under a money field, a header that holds a currency **and anything that reads as a scale** is a question: `column_unmatched`, and the model's money field is refused with `bad_currency`. A scale word alone is one too, as TIMPAS08D has it. Three things read as a scale:

1. **A scale word**, English or Swedish, and the short forms that stand in files: TIMPAS08D's, and `billion(s)`, `bn`, `mrd`, `mdr`, `md`, `mia`, `milliard(s)`, `miljard(er)`, `mdkr`, `mdkr.`, `tusentals`, `miljontals`, `in thousands`, `i tusental`.
2. **A scale letter fused to a code or a sign, on either side**: `k`, `t`, `m`, `mm`, `mn`, `b`, `bn` (`TEUR`, `KUSD`, `BUSD`, `USDM`, `EURK`, `EURm`, `SEKbn`, `$m`, `€bn`), also with digits after it (`TEUR2024`, `USDM_2024`). The letter may also be joined to the word before the code (`pricekEUR`, `BeloppkSEK`), and may stand after `in` or `i`, with or without brackets, in a header that names a currency (`USD (in M)`, `EUR in k`, `SEK (i M)`). A whole token that is an ISO code is that code.
3. **A power of ten from a thousand up**, 1,000, 1,000,000 or 1,000,000,000, plain, grouped (`1 000`, `1,000`, `1.000`, `1'000`) or cut to its noughts: `1000s`, `1000 SEK`, `i 1000 kr`, `1000-tal kr`, `x1000`, `×1000`, `'000`, `(000)`, `€000`, `000s`, `SEK 000`. This replaces TIMPAS08D's exception for `1 000 SEK`; its test of `Price per 1 000` and `Pris/1 000 st` stays.

**Reads as before**: a header that holds only a currency, or a currency with a year, another number or a plain word (`Budget EUR 2024`, `Pris SEK`, `EUR 2000`, `Q1 SEK`, `Konto 3000 SEK`); what follows `per` or a slash is a unit and no scale (`Pris per 1000 st SEK`, `SEK/m`); real codes that only look like a scale (`KES`, `MUR`, `MKD`, `TND`, `MMK`, `KMF`, `MGA`, `TMT`, `BND`, `BMD`, each with a test, and then every code of the list in the spellings of TIMPAS08B). For fused letters, look for ordinary English and Swedish words made of a code and such a letter, as TIMPAS08D did for marks before a code, and treat them the same way.

Write it as one rule with three small parts, in one place in each reader, not as a longer list of whole tokens; both readers stay alike, proven over one list of headers and over generated ones. Where doubt remains, a question is the better error: it costs a look, a silent amount costs money.

## Documents

- docs/design/part-40.md, beside TIMPAS08D's sentences: the one rule, in two sentences.
- docs/DECISIONS.md, at the very end under `## Final build, track TIMPA`, lines starting `- TIMPAS08E:`: the one rule, which lines of TIMPAS08D it replaces, what is still read as a plain amount, and who allowed the change.

## Tests

`packages/intake/test/header-scale-rule.test.ts`, titles starting `header scale rule:`, at least 12: every form named above; each of the ten real codes, and then all codes; years, other numbers, plain words and units as before; a currency column, marked cells and no workspace currency under such a header.
`packages/server/test/intake/ai-map-header-scale-rule.test.ts`, titles starting `header scale rule:`, at least 3: the merge refuses the money field with and without a currency named; a number field is taken; both readers agree on one list and on generated headers.

## Working on this machine

- `packages/intake/test/kpi-mapping.test.ts` prints a list of misses with headers of held-out tables on every run. Send the output of every test run to a file and look only at its figures and failures (`grep -E 'Tests|FAIL|%'`), never at that list.
- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- Before you change the source, note the figures that `packages/server/test/ai-eval/intake-map-ceiling.test.ts`, `intake-map-fresh.test.ts` and the package's KPI tests print, and again at the end.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS08E').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas08e-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas08e-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS08E.md`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave. **Run** the step's tests and try to break them: at least thirty headers that are not in the tests, in Swedish and English, among them ordinary ones that must stay as they are; put the old source back for one run and see the new tests fail. Follow each new or changed function to **all** its callers. List in your report, under `Ran:` and `Read:`, what you ran and what you read.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- the new test files pass, and all of `packages/intake`, `packages/server/test/intake` and `packages/server/test/ai-eval`; `node tools/kpi/intake-map.mjs --print --gate` exits 0
- the report has `Tests corrected:`, `Exports changed:` (none is the aim), `Still read:` (forms that are still a plain amount), `Figures:` (before and after, a difference with its cause), `Test findings:` ("none" if none) and `For the chain session:`

## Out of scope

- Converting amounts; currencies written as words; a scale named in a sheet's title or another row; scales in other languages.
