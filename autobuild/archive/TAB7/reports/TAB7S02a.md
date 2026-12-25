STATUS: DONE

The expected answers of lead, verdict, rates, split and forecast are frozen as 181 cases, with a second calculation (`test/reference.ts`) and one runner. No function of `src` was written or changed, and every type fits its cases.

Done when:

1. `node packages/experiment-rules/test/run-cases.mjs --self lead verdict split forecast` -> exit 0:
   `lead: 71 of 71`, `verdict: 66 of 66`, `split: 22 of 22`, `forecast: 22 of 22`.
2. `node packages/experiment-rules/test/run-cases.mjs lead` -> exit 1: `lead: 0 of 71`, `lead: the function leadOf is missing`. `test/cases.test.ts` ("the runner") shows with stand-in functions that a wrong figure, a changed input and a fourth disputed entry fail; also a wrong condition, a member too many or too few, a wrong error, too few cases, and disputed entries with an unknown name or group, a repeat or no reason.
3. `pnpm test packages/experiment-rules` -> `Test Files 4 passed (4)`, `Tests 72 passed (72)`.
4. `node tools/verify.mjs --only typecheck` exit 0, `--only lint` exit 0, `--only check` exit 0 (run again after the lines in docs/DECISIONS.md). The package's `tsconfig.json` covers `src` only, so I also ran `tsc` strictly over the test files with a config outside the repository: no error. No full `pnpm verify` (rules section 12).
5. Which line has which cases: below. Every case also names its section and line in `why`.

## Cases per line of the rules

`lead.json`, 71 (55 with figures, 16 that throw), section 2. Kinds overlap:
- all stages at 80/20: 13; all at 95/5: 7; growing shares: 7; basis points [S5]: 4; a stage where one share is 0: 4; no units [S7]: 1; another challenger beside the two: 4
- one stage 39, two 11, three 5; `amount` 17; `less` 9; small, usual and large `error`
- `enough`: 7 below and 7 at or above. Units 49 (3) and 50 (2); expected 14.95 (2), exactly 15 (1) and 15.05 (2); hits 99 (2) and 100 (2); short in the challenger and in `a`
- `uncut` [S8]: 8. Above zero, below zero, `less`, two stages, null for units of the challenger, units of `a`, no `uncutBaseline`, another measure
- `TypeError`: not finite or negative 6 (one in `uncut`), not whole 2, hits above n 1, something with n 0 1, squares too small 1, sum above n 1, `error` 0 and 0.5, key `a` 1, measure `rate` 1 [S9]

`verdict.json`, 66 (51 with units, 15 of rates):
- section 3 line 1: 3 (before a drop; before a winner, by the second of three counts; uneven within chance)
- line 2: without `enough` on the winner goal and on a guard goal; before `minDays`; guard goal 1 and 2; both goals, listed once [S6]; two dropped and one left; the guard error on both sides of 0.0125 and 0.00625 through the number of guards and through `c`; `c` stays 3 against 2 with the same totals [S4]; the same totals with and without `watching` [S1]; the guard error while `watching`; an amount without a second total
- line 3: no challenger given; both dropped
- line 4: days 14 and 13; `complete`; `less`; the largest lead; equal leads; the largest one dropped by a guard; a larger lead that is not proven; `low > 0` without `enough`; never `no_difference` while ahead [S11]; while `watching`; `uncutLead` above, below (with and without `complete`), exactly 0 and null; the second does not take the first one's place [S11]
- `leadsDiffer`: just below and just above the tolerance, not finite, only for a winner
- line 5: inside; without `enough` [S12]; high end outside; low end outside; one of two outside; one dropped and the other inside
- line 6: `complete`, not `complete`, no units
- section 4: `b_better` 4 (one on the last day, one at z just above 2.81, one at exactly 7 days), `a_better` 1, `no_difference` 2 (`maxDays` 28 and 14), `too_early` 5 (among them days 27.9 and 6.9), `undecided` 3

`split.json`, 22, section 5: neighbouring counts on both sides of p = 0.0001 for df 1 (50/50, 80/20, 95/5), df 2 (60/20/20) and df 3 (four equal, four unequal): 12; 80/20 as asked and given out as 50/50; a share of 0 (2); a missing count; no units; one and no version with a share; negative and not whole count throw.

`forecast.json`, 22, section 6: the six medians with `within: 0.25`; 2 and 3 `challengers` and the default; without `hitShare`; each minimum number deciding (50, 15, 100) and a share above one half; exactly 3,650 days and 3,651; only the small lead null; no units per day; baseline 0; throws for measure `rate`, `hitShare` 1.75 and `challengers` 2.75.

## How the answers were made

- Figures come from `reference.ts`: single values, `g` per unit, Welford, R rewritten in t · r², the split by Σ count² / expected − units, the forecast by weighted units and counting `t` upwards. It gives the printed values of section 5 and the units of section 6 (3,087, 5,043, 3,597, 6,312; 2,440, 5,000, 4,652, 7,596 and 3,891, 8,139, each at most one above the printed figure).
- The answers of all verdicts were written by hand from the rules beside the printed figures. Only afterwards I wrote a throwaway version of the functions outside the repository, straight from the formulas: it agreed with all cases at the first run and no answer was changed because of it.
- With that version I made 49 single wrong changes (a constant, a sign, a missing condition). 47 were caught; two were not (`≥ 15` read as `> 15`; `u` without `1 − q`). One case was added and one changed, and now all 49 are caught.

## Choices the rules file left open (also in docs/DECISIONS.md)

- A share without a total in a stage counts as 0 units.
- `drop` stands in the order of `challengers`, not of the goals.
- A total that contradicts itself in two members may be refused by the name of either.
- `no_difference` does not wait for `minDays`.
- "`no_difference`: the same" in section 4 is the state of that name.
- `forecast` throws for a `hitShare` above 1 and `challengers` that is not whole.
- Whole or real `t`: exact forecast cases are the same either way, and `--self` enforces it.
- `within` holds for `daysFor50` only, because the medians are for 0.5 · m.
- The brief's "40 … and 10 more" and "36, 12 of them for rates" are asked for per kind.
- A group counts as not built only while none of its functions is exported.

Existing code (rule 14): `simple-statistics` has a chi-square table down to 0.005 only, so the chance is summed directly, with its `gamma`; it has no weighted running variance, so Welford is ten own lines. One look in npm found `jstat`, `chi-squared` and `@stdlib/stats-base-dists-chisquare-cdf`; none was added. No file copied.

Deviations:
- I opened section 7.2 and 5.2 of `docs/design/part-43.md` although the brief says it is not needed: the rules file quotes neither the signatures of the functions nor how the revenue rows (sigma, cut at the 90th percentile) were made, and the cases need both.
- Cases hold two aids beside the named members, `guards` and `figures`; both are checked by `--self`.
- For S02b: `limits`, `guard` and `move` stand in `GROUPS` of `test/cases-run.ts` with their functions only. Their numbers (`least`), `call` and `self` are to be added there; until then these groups fail with a message.

Skipped: none.
