# TLFKS02b: review

No expected number was wrong. Two gaps in the cases were closed; no existing case, name or export was changed.

## Problems found

1. **Medium, fixed: a fall was tested against one bound only.** `funds_fell` had cases only where bound 2 decides, `budget_fell` and `ceiling_fell` only where bound 1 does, and no fall had other rows open. A model whose falls ask only "their own" bound, forget `othersOpenMinor`, or (budget and funds) forget the ceiling passed all 108 cases, and would leave more granted than there is money for. Added for each of the three falls: `<type>: both bounds in turn`, in which other rows, the ceiling, the money received and the budget each decide once (360, 300, 260, 200).
2. **Low, fixed: switched off, `claimedMinor` of a closed month and of a month not asked for.** A `guardView` that counts them while `isOn` is false passed. Added the view `switched off, a closed month` (claimed 40, open 65).

The table now holds 80 histories and 32 views, 112 cases. All changes are in `packages/finder/test/money.cases.ts`. **TLFKS09 has to take over this file**: it is being built against the version without these four cases.

## What was checked

- Every rule of money-rules.md, all 16 worked examples and every trap of the brief against the cases.
- A second throwaway model, written by the reviewer from money-rules.md alone and kept outside the tree: no difference in any step or view, before and after the additions. 15 single faults put into it: before the additions three faults of the falls passed (own bound only, others forgotten, ceiling forgotten); now all 15 are found. The two faults of the switched-off view were tried only after its case was added; each is found by exactly one case.
- `money-cases.test.ts` works no event out, asserts what the brief asks, and nothing is skipped.
- Design 4.3: it says that the old row "closes with its last hold"; money-rules.md keeps it `closing` until the last charge is booked. The cases follow money-rules.md, rightly: `types.ts` says the same, and a closed month counts 0, so an unbooked charge would vanish from `open`, against the design's own rule that a booking moves nothing the guard sees.
- The two places without a case (a price between 0 and 1; `release` or `lose` of a charged or lost approach in a closed row) are open in the rules, move no money and stand in `docs/DECISIONS.md`.

## Commands

- `node packages/finder/test/gate.mjs purity surface internal internal.node money-cases`: `gate ok`, exit 0. This is the full command; the builder could not run it while TLFKS01b was missing.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says.

## Left as it is

The two files are 818 lines together, above the "about 770" of the track's rule (798 before the review). The money cases are worth more than the 48 lines.

No frozen contract file was changed; nothing was copied from elsewhere.
