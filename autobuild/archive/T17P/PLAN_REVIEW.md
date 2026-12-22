# Plan review of track T17P

`node autobuild/ab.mjs validate`: valid, no errors, no warnings (after round 1).

## Notes for the track session

- **Closing a step on time only** (`autobuild/CHAIN_C.md`, difference 5): before closing any step
  whose gate failed only on the 1,000 s `pnpm verify` limit, run every entry of that step's
  `checks` in `autobuild/plan.json` by hand, plus one `pnpm test` without a time limit, and record
  each result in the step's report and the `docs/DECISIONS.md` line. A step with any failing check
  or test is never closed this way.
- **Protect lists name sibling files** (round 1, H): T17PS04 protects `src/grni.ts` and the
  matching tests of T17PS03; T17PS05 also those of T17PS04; T17PS06 those of T17PS04 and T17PS05.
  A protect path that does not exist makes `git add` fail and disables the whole guard of that
  step (tested: the hash becomes the empty tree). If one of those steps is blocked, drop its
  paths from the later steps' `protect` before they start.
- **Fable:** `plan.models` is `haiku`, `sonnet`, `opus` (ab.mjs accepts three tiers; its retry
  ladder and third-try reviewer then top out at opus, CHAIN_C difference 4). No step or review
  names Fable, so `autobuild/FABLE_OWED.md` gets no line.

## Deviations from the spec outline

- T17PS06 depends on T17PS03 only, not also on T17PS04: the generated sequences use no VAT code,
  so a blocked T17PS04 must not skip them.
- T17PS01 has no review (spec: sonnet medium): its eight checks prove every line, and T17PS02's
  review reads the package files again. T17PS05 runs at medium (spec: sonnet high). T17PS09's
  review is opus medium (spec: sonnet medium).
- T17PS09 has kind `accept` (spec: docs): it writes the build report with the KPI verdicts,
  which the planning guide gives to the last `accept` step, and so the plan ends on an accept
  step as `validate` expects; it stays after T17PS08 because it copies T17PS08's readings.
- T17PS08 and T17PS09 set `skip_verify`. T17PS08's gate runs `check:selftest` (after
  `node tools/db/ensure.mjs`), the fast KP1 and surface checks, `test:e2e`, `--floor`,
  `frozen:reviewed`, `e2e-gate:reviewed`, `pnpm kpi:k6 --gate`, and `verify` last, so a failure on
  time alone leaves every other reading (about 80 to 90 minutes). T17PS09 runs
  `node tools/db/ensure.mjs && pnpm check` and `node tools/checks/frozen.mjs --reviewed`.
- The acceptance run adds CHAIN.md's `test:e2e`, `--floor`, `frozen:reviewed` and
  `e2e-gate:reviewed` to the spec's `verify,check:selftest` and `pnpm kpi:k6 --gate`.
- Q17.8's GRNI rule is checked as it can hold (T17PS06): within one half of the exact uninvoiced
  value (an exact half rounds away when cleared, so the rest rounds toward zero), and only after
  steps that clear GRNI (invoices, credits, re-averaged reversals), not after receipts.
- KP1 goes to docs/KPI_LOG.md only: the id is also used by T10P, T18P and T20A.
- `node tools/checks/report.mjs --extras` is not a gate check: it fails on main today for other
  tracks' rows (the first `verify` row; suites `kpi:logs`, `logs:slow`, `test:logs-v2`). T17PS08
  and T17PS09 run it and report its output.
- Rules the design leaves open, fixed in the briefs: `invoicedAfter === 0` clears 0 before the
  full-clear rule; `checkReceiptReversal`, `grniClearing`, `roundDiv` and `allocate` throw
  `out_of_range` outside their domain; `parsePercent` takes `@erp/tax`'s order of checks (range
  before precision) with its own grammar (an optional `-`, trailing zeros ignored); the quantity
  issue wins over the price issue; VAT rows sort by code, then id; `paymentStateOf` takes the
  total net of credit notes; stated VAT goes to the domestic row with a rate above 0 and the
  largest absolute tax.
- Spec facts checked against the code: the rounding sentence of records.md §6.7 is its
  money-average rule; `packages/stock` (T16V) is not on main, `packages/tax` and
  `packages/money` are and serve as models; the package lands in vitest's browser project with no
  change to `vitest.config.ts`; starter codes are not built (re-cut U5).

## Round 1 (three critics: completeness and architecture, step design, model and cost)

| Finding | Outcome |
| --- | --- |
| A. The dependency-cruiser check could never pass (the loop gives every folder `script-sdk`) | Applied: the check skips `script-sdk`; T17PS01 and the T17PS09 section-2 bullet say why; the loop is untouched |
| B. Remove `fable` from `plan.models` | Applied: ab.mjs accepts three tiers |
| C. No builder runs a full `pnpm verify`; retry rule for a verify time-out | Applied in every brief (`node tools/verify.mjs --only typecheck|lint|check` and `pnpm test packages/purchasing`; no background process; the retry section) |
| D. T17PS08 `skip_verify`, check order with `verify` last, 80 to 90 minutes, stop servers | Applied |
| E. T17PS09 `skip_verify` with `pnpm check` and `frozen.mjs --reviewed`; review opus medium | Applied |
| F. Hand-run every check before closing a step on time only | Applied (notes above) |
| G. T17PS01 review `null` | Applied |
| H. Protect earlier sibling steps' files | Applied, with the note above on missing paths |
| I. Surface check parses the export clauses | Applied in the plan check and in `surface.test.ts` |
| J. Re-average GRNI at a receipt reversal with `qty: 0n, netBase: 0n` | Applied: T17PS03 contract and cases, spot table, harness (`reaveraged`, `left` checked after reversals), T17PS08 chain item, the 6e text (checked for `qty: 0n`) |
| K. `not_received` only for `qty > 0`; `grniClearing` refuses a credit still beyond received | Applied: T17PS03 rule, cases, DECISIONS line, spot table, reference, T17PS08 chain item (D11/D15 gap) |
| L. Generated VAT test against the `Frac` reference | Applied: `vat-generated.test.ts` in T17PS07, required by the KP1 check |
| M. `determinePurchaseTax` for EU entities only | Applied: T17PS04 brief, doc comment, DECISIONS line, 6e, T17PS08 chain item |
| N. Merge collisions with T16V and T18P | Applied: `'purchasing'` after `'permissions'` in layout.mjs, no count; chain item to re-letter `## 6x.` and keep both sides |
| O. `invoiceStateOf` `'full'` means everything received is invoiced | Applied: T17PS02 DECISIONS line and doc comment, sentence in 6e |
| P. T17PS07 may correct a wrong expected value | Applied: the `*-cases.ts` files are no longer protected in T17PS07 (runners and harness are); every earlier case check runs again, so no case can be dropped |
| Q. Reference quantity issue without division | Applied |
| R. Greps that match comments | Applied: import greps read only import and export lines; the purity grep names `process.env` and the like, `new Date(`, `globalThis.`; the index header in T17PS01 never contains the literal wildcard export |
| S. Builders cannot see the plan checks | Applied: every brief's "Read" names its `checks` in plan.json, to run with `sh -c` |
| T. T17PS02 `parsePercent` Read line | Applied; this review corrected (order of checks only) |
| U. Stated VAT on negative rows: largest absolute tax | Applied: T17PS04 rule, spot table line, the T17PS07 expected result |
| V. `EDGE_CASES` coverage of functions and codes | Applied |
| W. Planted faults on 500 sequences in the test, all 3,000 in the plan check; a 15,000 ms gate check | Applied |
| X. Drop the plain package test where the KP1 check covers it; T17PS07 reads only deviations and open findings | Applied |
| Y. T17PS05 effort medium | Applied |
| Z. A `skip_verify` step's first check starts the database | Applied (`node tools/db/ensure.mjs &&`) |
| Downgrade T17PS02 and T17PS04 builds to sonnet | Not applied: exact arithmetic where one minor unit off is a defect, and a failed attempt costs a gate of about 1,000 s, so opus at high stays |

Outside the repository, the plan's spot tables (T17PS02 to T17PS05, with round 1's new lines) were
run against a scratch implementation of the briefs: all pass, and a broken rounding fails them. The
KP1, surface, planted-fault, case and duration checks were run against stand-in files and stand-in
vitest JSON reports, to prove their logic and shell quoting; every check of the plan parses.
