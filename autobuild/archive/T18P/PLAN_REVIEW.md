# Plan review of track T18P

Three read-only critics (cost; completeness and architecture; step design) read the planning guide,
the spec, design part 18, the plan and the briefs. Chain C runs no Fable: the completeness critic ran
on opus at high (line in `autobuild/FABLE_OWED.md`). Every finding was applied as the coordinator
decided; P3 was decided otherwise. `node autobuild/ab.mjs validate`: valid, no errors, one warning
(below).

## Round 1

| # | Critic | Level | Finding | Outcome |
| --- | --- | --- | --- | --- |
| C1 | cost | MUST | builders and reviewers must not run `pnpm verify` (1,000–1,200 s) | Applied: every brief has a "Commands" section (typecheck, biome, `pnpm test packages/ledger`; `pnpm check` for S01 and S12) |
| C2 | cost | MUST | S11 runs verify twice | Applied: `skip_verify` on T18PS11; acceptance split into `--only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (900 s) and `--only verify --strict` (1,100 s), quick checks first; `why` and the S12 DECISIONS line updated |
| C3 | cost | SHOULD | retry note for verify time-outs | Applied in every brief (CHAIN_C.md difference 5) |
| C4 | cost | SHOULD | generated suites: data once, one `it` per property, 30 s timeout, first 20 failing indices, about 2 s per file | Applied (S04, S05, S06, S09); S10 checks the whole run at most 15 s and no file over 3 s from vitest's JSON report |
| C5, D7 | cost, step design | SHOULD | timing probes out of the fast suite | Applied: `test/edge.slow.test.ts` with `ERP_SLOW_TESTS=1 pnpm test …`; `edge.test.ts` keeps correctness probes (about 10,000 lines, no time bound) |
| C6 | cost | SHOULD | T18PS07 on sonnet | Applied: sonnet/high, review opus/medium |
| C7 | cost | SHOULD | no review for S01 and S12 | Applied: both `review: null`; their commands prove them |
| C8, D11 | cost, step design | SHOULD | `test:e2e` and `--floor` belong to the closing (step 6c) | Applied: dropped from S11; the E2E KPI entry removed; S12 writes it under `Not verified`; each split check has its own timeout |
| C9 | cost | SHOULD | 1,000 random ranges in all | Applied in S06 |
| P1 | completeness | MUST | `VatFigure.amount` signed, debit positive, as `TaxFigure` (part 14 P5) | Applied in S07 with a DECISIONS line; S11's chain-session note says T18V maps `category` and `purchaseKind` |
| P2, D3 | completeness, step design | MUST | type exports unchecked; S07's "checks by type" vacuous | Applied: a check of `export type { … }` names per step, the full list in S10 and S11; the S07 item deleted |
| P3 | completeness | SHOULD | align kinds with T14C's branch | Decided otherwise: CHAIN_C.md difference 2 forbids touching that branch; design kinds kept; S11's chain-session note asks T18L's vocabulary test to compare kinds as well as keys |
| P4 | completeness | SHOULD | purity check | Applied: the grep in S10 and a test in `edge.test.ts` |
| P5, D4 | completeness, step design | SHOULD | `protect` is silently lost when a path is missing | Applied: `git diff --quiet HEAD -- <earlier steps' test, case, generator, helper, golden files>` in S02–S10 (plus `src/rules/invoice.ts` in S05); S03's two entry checks run again in S04 and S05 |
| P6 | completeness | SHOULD | `EcInputRow.amount` debit positive, negated by `ecSalesList` | Applied: brief, plan spot cases and a DECISIONS line |
| P7 | completeness | SHOULD | components table of ARCHITECTURE section 1 | Applied in S12 with a grep check |
| D1 | step design | MUST | public surface checked only in S10 | Applied: the import rule in every brief from S02 and the grep check in S02–S09 |
| D2 | step design | SHOULD | per-step export checks miss stray exports | Applied: each fails on a value outside S10's 27 names |
| D5 | step design | SHOULD | generated ledgers' `at` | Applied: `fiscalYearStart <= at <=` year end, checked |
| D6 | step design | SHOULD | issues per SIE line | Applied: at most one per line, first in field order, `syntax` excludes others |
| D8 | step design | SHOULD | mulberry32 under rule 14 | Applied: written from the public-domain algorithm, no search, no package, no `THIRD_PARTY.md` row |
| D9 | step design | SHOULD | invoice `RangeError`, shared receivables, product accounts | Applied: both `RangeError` cases in the plan check and the brief; shared receivables and product accounts that are role accounts are errors in the generated check |
| D10 | step design | SHOULD | test-file rules only in T18PS03 | Applied: T18PS03's paragraph is in the Read lists of S04 to S07 |

## Warning

"the last step should be kind accept": the documents step T18PS12 follows the acceptance step
because it writes the readings that T18PS11 produces (KP1, KP2, K6 and the suite results), as the
spec's outline orders it.
