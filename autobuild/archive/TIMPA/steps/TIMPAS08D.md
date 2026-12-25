# TIMPAS08D · Amounts in thousands or millions

## Outcome

A money column whose header says that its amounts are in thousands or millions is a question, never a silent amount that is 1,000 or 1,000,000 times too small. Today `kEUR` is read as EUR, and `MEUR` and `Tkr` as the workspace's currency. (Q40.64; the chain session's order of 24 December 2026, which opens `packages/intake` for this repair too)

## Read

- packages/intake/src/shapes.ts: `headerCurrency`, `WORD_CODES`, `HUMPS`; propose.ts: `currencyOf`, `isHeaderDenied`, `openColumns`; packages/server/src/intake/ai-map-request.ts: `readHeader`, `headerCurrency`, `isRulesCurrency`; ai-map-answer.ts: `currencyOf`
- docs/DECISIONS.md, the lines `- TIMPAS08B:` and `- TIMPAS08C1:`; packages/intake/test/header-currency.test.ts, packages/server/test/intake/ai-map-header-currency.test.ts

## Owns

- packages/intake/src/shapes.ts, propose.ts; packages/server/src/intake/ai-map-request.ts, ai-map-answer.ts
- packages/intake/test/header-scale.test.ts (new), packages/server/test/intake/ai-map-header-scale.test.ts (new)
- docs/design/part-40.md, docs/DECISIONS.md: added lines only

## Do not change

- Any other file of `packages/intake`: no export, no exported type or shape, no new kind or member in `OpenItem`, no change to `MATCH_TYPES`, `KEY_CASES`, the dictionary, `applyPlan` or a fixture. If it cannot be done without that: `STATUS: BLOCKED`, saying what is missing.
- Any other file of `packages/server/**`; `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- Existing tests, cases, checks: the gate refuses a removed or changed line in them. If one holds the old reading of such a header, leave it, name it under `Test findings:`, and if that stops the step, `STATUS: BLOCKED`.
- **Never open** `packages/intake/test/fixtures/held-out/` or `fixtures/fresh/`, nor print a cell, header, id or miss of them: figures only. Nothing is tuned for a figure of these tables.

## The rule

1. A header **says a scale** when one of its words, split as `headerCurrency` splits them, is
   - an ISO code of the package's list with a mark before it: `k`, `K`, `t`, `T`, `m`, `M`, `mm`, `MM` (`kEUR`, `TEUR`, `MEUR`, `KSEK`, `MSEK`, `MMUSD`, `teur`), or a mark before a sign (`k€`, `M$`, `T€`);
   - `tkr`, `mkr`, `kkr` in any case;
   - a word that says thousands or millions, in English or Swedish: `thousand(s)`, `million(s)`, `tusen`, `tusental`, `miljon(er)`, `mn`, `mln`, `mio`, `000s`, `'000`; or `k`, `t`, `m` alone directly before or after a code or sign (`EUR k`, `SEK m`). A bare `k`, `t` or `m` anywhere else says nothing. Take from this list only what is no ordinary word of a money header, keep it short, in one place in the source, and say under `Left out:` what you left out and why.
2. **A whole token that is itself an ISO code is that code, never a mark**: `KES`, `MUR`, `MKD`, `TND` and every other code of the list. The new rule must not change the reading of any plain code; test all codes of the list, in the spellings of TIMPAS08B.
3. A money column under such a header is **not mapped**: it is `column_unmatched` in `open`, whatever the cells, the currency column or the workspace say, also when no currency is known. Nothing is multiplied by us. `open` has no member for a reason and gets none: the header itself, which `open` carries, says it. Write that under `For the chain session:`.
4. **Marks in the cells**: find out what `100 tkr`, `1,5 mkr`, `12 kEUR` and `3 MSEK` give today, in the rules and in `applyPlan`. If one gives an amount, it is the same fault: make the column a question in the rules, and report what `applyPlan` does. If none gives an amount, only a test.
5. A number field (not money) keeps such a header as before: a new field of unmarked amounts is a number and its label still says the scale. Say so in the report. Text fields likewise.
6. **The answer of the model.** `mergeProposal` refuses to map a money field under such a header with `bad_currency`, also when the model names the currency: no answer can say a scale, so the amounts would be wrong. The server's reader and the package's stay alike, proven over one list of headers.
7. Every other header is read as before.

## Documents

- docs/design/part-40.md, beside TIMPAS08B's paragraph: the rule in two sentences.
- docs/DECISIONS.md, at the very end under `## Final build, track TIMPA`, lines starting `- TIMPAS08D:`: the rule, that it replaces the part of TIMPAS08B's line `(left open)` on thousands and millions, that currencies as words (`Pris i kronor`, `Price in euro`) stay open, and who allowed the change.

## Tests

`packages/intake/test/header-scale.test.ts`, titles starting `header scale:`, at least 12: each form of the rule; the four real codes and then all codes; the header against marked cells, against a currency column, without a workspace currency; marks in the cells; an ordinary header with `k`, `t` or `m` in it (`Price per m`, `Total t`) as before; a number field.
`packages/server/test/intake/ai-map-header-scale.test.ts`, titles starting `header scale:`, at least 3: the merge refuses a money field with and without a currency named; a number field is taken; both readers agree on one list.

## Working on this machine

- `packages/intake/test/kpi-mapping.test.ts` prints a list of misses with headers of held-out tables on every run. Send the output of every test run to a file and look only at its figures and failures (`grep -E 'Tests|FAIL|%'`), never at that list.
- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- Before you change the source, note the figures that `packages/server/test/ai-eval/intake-map-ceiling.test.ts`, `intake-map-fresh.test.ts` and the package's KPI tests print, and again at the end.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS08D').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas08d-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas08d-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS08D.md`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave. Try at least fifteen headers that are not in the tests, in Swedish and English, among them ordinary ones that must stay as they are.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- the new test files pass, and all of `packages/intake`, `packages/server/test/intake` and `packages/server/test/ai-eval`; `node tools/kpi/intake-map.mjs --print --gate` exits 0
- the report has `Exports changed:` (none is the aim), `Left out:`, `Figures:` (before and after, a difference with its cause), `Test findings:` ("none" if none) and `For the chain session:`

## Out of scope

- Converting amounts; currencies written as words; a scale named in a sheet's title or another row.
