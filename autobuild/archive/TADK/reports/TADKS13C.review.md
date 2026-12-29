# Review of TADKS13C

One fault of the step mended in `src`; one finding of the build that reaches further than it says, written down, not mended
(`worstCase` is frozen here). The three rules themselves are right.

## Found and changed

1. **Medium (money), mended.** Whether a change is raising was asked of the dearest month alone. A campaign without an end day
   counted 35 budgets at Meta before a change, so a change that makes the real next month dearer looked like none and passed
   without a look at the caps, a stop or the funds. Meta, 1,000 a day, begun on 31 January, a first end day on 20 February:
   February goes from 29,750 to 30,750, and with a limit between the two it was allowed. Before the step it was refused.
   `guard.ts` now also compares the real next month (`nextAsItIs`); the caps and the figures of a verdict stay those of Q41.119.
   - This is stricter than the words "raising or not" in Q41.119. The price: such an end day is refused while the dearest
     month is over the limit. A pause always passes.
   - Test in `later.test.ts`, "a change that makes the real next month dearer"; it fails without the mending.
   - 58,805 generated single changes, the guard before the step against the one now: 9 let through that were refused before,
     now 0.
2. **Low, written down, not mended.** The build says the estimate at LinkedIn can be 36 budgets on the 1st, against 35. It is
   more. With `from` at the first unsettled day or the 1st, the week the month begins in is cut, and only the rule of a day holds:
   - Meta without an end day: up to 38.5 on the 2nd to the 7th (3 March 2027: 6 x 1.75 + 21 + 7); with one 39.25 against 36.25.
   - LinkedIn without an end day: up to 40 on the 1st to the 7th (3 December 2026: 6 x 2 + 21 + 7).
   - The other four platforms, and LinkedIn with an end day, never pass `D`.

   No platform spends it. But for those days a raise can be refused and the watchdog say `near`. With `from` reaching back to the
   first day of that week it never happens: checked on every day of 2026 to 2033. The property test of the step uses such a `from`.

Mended: packages/ads/src/guard.ts: a change that makes only the real next month dearer was not raising any more
Plan changes needed: Q41.110, the comment on `GuardAccount.from`, and whoever builds the caller (KAD1): `from` reaches back to the first day of the platform's week in which the month begins, at Meta as well as at LinkedIn
Settled details: the two lines "TADKS13C review" in docs/DECISIONS.md

## By hand, from the text of the spec

- Microsoft, `p` 1,000 without an end day, `c` 100: 31 x 1,000 + 28 x 100 = 33,800. As the code.
- Meta: 4 days (7) + 3 weeks (21) + 6 days (7) = 35. `c` in February 2027: 7.25 + 3 x 7.25 + 1.75 = 30.75. 38,075. As the code.
- TikTok: 5 x 1.25 + 21 + 5 x 1.25 = 33.5. `c`: 7 + 21 + 1.25 = 29.25. 36,425. As the code.
- LinkedIn: 35 without an end day, 31 x 2 = 62 with one; `c` 28 x 2 x 100 = 5,600. 40,600. As the code.
- In flight, 1,000 to 1,200 at Microsoft: 31 x 1,200 + 2,800 = 40,000. As the code.
- Lifetime budget: 29,000 left is less than 31,000; with `c` 31,800. As the code.
- An end day at most 35 days ahead leaves at most 7 days in the month after the next (31 January to 7 March): at LinkedIn 14
  budgets against 56 for February. So the exception for such campaigns is safe.

## Checked

- `D` for all six platforms, with and without an end day, by a script of its own with a greedy and an even platform, on every day of
  2026 to 2033 and not only on the 1st: equal to the table when the first week is known.
- Old code against new, 15,000 generated inputs: `worstCase` and `watchSpend` never differ; this month in a verdict never differs,
  next month is never lower. 995 changes are refused that were not before, 982 of them with `no_figures`.
- `Fixture corrected: guard/A first end day at Microsoft is not raising`: right. 31,000 before, 28,000 after, the higher one stands;
  also not raising by the real month (28,000 both).
- `Reference corrected: Q41.114`: right, the two conditions are those of the text. The third (a person's campaign none of whose
  budgets is known) is stricter and matters only in the hours of a month end.
- `Mended:` guard-cases.test.ts, guard.test.ts, month-inputs.ts: they compare with `judgedCosts`, typed from the table; cases,
  seeds and counts are unchanged, nothing is loosened.
- "Never read": each of the six points read against the code; the answers hold. `ranUnseen` refuses no start of an idle account and
  none after `itemAfter` wrote a row. Left as the brief decided: a connected account read long ago in which nothing ran then.
- When accounts stand in two months, an older total that is no longer known drops `total_cap` for a change that costs nothing this
  month (3 of the generated changes). That is the text of Q41.118.
- Nothing copied from elsewhere, no frozen contract file changed, no secret, no stub.

## Commands

- `pnpm test packages/ads/` (by `time 16`, three runs, all passing): 3,505 tests, median 10.8 of 16 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
- `tadk-checks.mjs`: `cases guard TADKS13C` 245; `run spend item guard watch` 561; `spot` ok; `kept` 457 and 3 corrected; `exports`,
  `signatures`, `hardlimit` ok; `speed 4` 0.82 and 0.82 ms

Checks: exit 0
No full verify: only files in `packages/ads` and documents changed (TADK-common.md, "For the reviewer").
