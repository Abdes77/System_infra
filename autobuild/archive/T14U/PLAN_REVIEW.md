# Plan review, track T14U

- Warning "the last step should be kind accept": the spec's order puts the documents step T14US09 after
  the acceptance step T14US08 (T14C did the same); T14US09 writes only the HUMAN_TODO and build-report
  sections from T14US08's readings, and its gate runs typecheck, lint, check and requires a full
  `pnpm verify` exit 0 from its builder.
- No step runs on fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"); none would have:
  no step changes isolation, sign-in or permissions, so `autobuild/FABLE_OWED.md` gets no line.
- Gates follow `autobuild/CHAIN_C.md` difference 8: every build, test, harden and docs step has
  `skip_verify` and runs its own checks plus `node tools/verify.mjs --only typecheck|lint|check` and
  requires `Verify: exit 0 in <s> s` in the builder's report; the full `pnpm verify` runs in T14US08
  (`pnpm accept:run --only verify,check:selftest --strict`) and at closing.
- The data checks were dry-run against a throw-away stand-in pack (removed): each passes on a correct
  pack and names the value on a wrong one; with `US_PACK` deep-frozen in `PACKS`, the only existing
  test that changes is the shipped-registry test of `test/registry-run.ts`, owned by T14US05.

## Round 1

Applied (the gate bullet above is superseded by items 2 to 4):

1. Applied: `models` is `["haiku", "sonnet", "opus"]`; retries and rescue reviews top out at opus.
2. Applied: T14US08's gate runs `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (all three suite ids exist in `tools/accept/suites.json`), the three `--only` phases, and the builder's `Verify: exit 0` with its proof; no `verify` suite. The brief requires a `- T14US08:` DECISIONS line naming differences 5 and 8 (a plan check greps both). T14US08's and T14US09's briefs no longer say the gate runs the full verify or that `docs/acceptance/suites.json` has a `verify` entry.
3. Applied: full `pnpm verify` only in T14US01 to T14US05 and T14US08. T14US06 and T14US07 keep the package tests and the three `--only` phases; T14US09 runs `--only check` only.
4. Applied: `tools/verify.mjs`'s test phase writes `.tmp/verify/vitest.json` (`--outputFile.json=.tmp/verify/vitest.json`, checked). The builder copies it to `.tmp/t14u-verify-<id>.json`; a check asserts `success` true, no failed test or suite, and a passing entry whose name ends with `packages/country-packs/test/packs/us.test.ts`. Dry-run against a real vitest JSON report: passes.
5. Applied: every brief with a full verify says to run it once, last, and again only if a file changed after it.
6. Applied: `timeout_s` 300 on vitest checks, 120 on node -e and grep checks. The `--only` phases keep 600/600/900, and `pnpm kpi:k6 --gate` keeps 1500. `pnpm accept:run` without `verify` gets 600.
7. Applied: no standalone `us.test.ts` run; the package run and the vitest JSON describe-block check cover it.
8. Applied: the tax check runs in 01, 03 and 04; 05 runs tax, chart, nexus, reports and invoice; 02 to 05 each run a vitest-JSON check (no minimum) that every `us pack: ...` block existing by then has a passing test; 06 to 08 keep the 60 minimum.
9. Applied: ids `general-goods`, `general-services`, `electronically-supplied-services`, `software-as-a-service`, `digital-goods`. `US_DIGITAL_TAX_CLASSES` is exported only from `packages/tax/src/sale.ts`, not from `@erp/tax`'s entry, so the test pins the list with a comment naming its source. DECISIONS line in T14US02; `For the chain session:` item in T14US08 (the mapping in `@erp/tax`/T15U must use the hyphen ids; `docs/ARCHITECTURE.md` calls the underscore names "the ids the US pack must use", which the id shape rules out).
10. Applied: the data always keeps design P7's codes. The check asserts the ids, the supply, and a `txcd_` plus eight digits shape. A differing published list goes under `Facts differing:` plus a DECISIONS line, and then into HUMAN_TODO (T14US09, which checks for "Stripe"). The BLOCKED path is removed.
11. Applied: the registry tests and the plan check assert that `PACKS` includes `US_PACK`, that the `listPacks` ids include `us` and are sorted, that `packFor('US')` answers `us`, and that `packFor('XX')` is `no_pack`. There is no count of packs and no `se` assertion.
12. Applied: `requiredBuyerFields.when` is `any` of categories S or E; the check expects `[true, true, false]`. There is a `- T14US05:` line on reading the spec's "taxed sale".
13. Applied: the check asserts 2019 `null`, 2020, 2025 and 2026 only, on the first two threshold rows. The T14US09 HUMAN_TODO line adds each year's inflation-adjusted row from 2027; the check greps for "inflation" and "2027".
14. Applied: a `0` threshold is forbidden in the brief and the check. A state starts at its first numeric threshold, with a DECISIONS line. "Exceeds" against "at least" is listed in a `- T14US03:` line. Every nexus source topic starts with `economic nexus`, which the check enforces.
15. Applied: `src/packs/us.ts` is protected in 05, 06 and 07, and `packs/us/tax.json` in 01 and 04.
16. Applied: a same-day data change uses a `.N` suffix on `version`. The tests and the tax check require that `version`'s day is not earlier than `checkedOn`.
17. Applied: the rule 14 text says facts may be read from a package's data, but no dependency is added, because `package.json` and the lockfile are protected.
18. Applied: `Before (branch start):` reads `kpi.json` at the parent of the first `T14US02:` commit. `Deploy:` (expected `Deploy: nothing`) and `Deleted files:` are added; a check also asserts that the `--diff-filter=D origin/main...HEAD` reading is empty.
19. Applied: T14US09's review is opus/medium. The base commit is `git log -1 -E --grep='^T14US08a?: '`, and the check fails if no base is found.

Not applied:

- Merging T14US04 into T14US05: kept the spec's step outline.
- T14US07 review null: its review is kept.
- A different effort for T14US04: kept sonnet/high as the spec suggests.

`node autobuild/ab.mjs validate`: no errors. The one warning (the last step is `docs`) is answered above. All 41 inline `node -e` scripts pass `node --check`. The data checks were dry-run against a throw-away stand-in pack updated for this round, then removed.
