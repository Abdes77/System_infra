# Plan review of track T15X

Three read-only critics, as `autobuild/CHAIN.md` step 4 prescribes, read `autobuild/PLANNING.md`, the
spec, design part 15, the plan and the briefs, and looked for problems only. Owner's rule of
9 December 2026: no agent runs on `fable`, so all three ran on `opus` at `high`:

- completeness and architecture (A1 to A14);
- step design (B1 to B12);
- model, effort and cost (C1 to C11).

The first plan had 9 steps, following the spec's outline. After round 1 it has 12:

- The spec's three build steps for the invoice writer, the credit-note writer and the rule checker
  are each split into a tests-only step and a code step (C6, C7).
- The mandate check moved from the first step to the documents step (B10).
- Every step was renumbered in build order.

Spec to plan:

| Spec step | Plan step |
| --- | --- |
| T15XS01, T15XS02 | T15XS01, T15XS02 |
| T15XS03 | T15XS03 (golden files) and T15XS04 (writer) |
| T15XS04 | T15XS05 (golden files) and T15XS06 (writer) |
| T15XS05 | T15XS07 (faults) and T15XS08 (rules) |
| T15XS06 to T15XS09 | T15XS09 to T15XS12 |

Requirements are unchanged.

`plan.models` is `["haiku","sonnet","opus"]`. With `fable` listed, the retry ladder of `ab.mjs` would
move third and fourth attempts, rescues and failed reviews' retries onto Fable. Track T15T did the
same (its PLAN_REVIEW item 1). No step, review or retry is on Fable or at `max`.

The track changes no tenant isolation, sign-in, permissions or frozen contract, and adds no migration,
online step or UI.

## Round 1

| # | Finding | Outcome |
| --- | --- | --- |
| A1 | MUST: every sample member needs a record source; due dates; deliveryCountry; discounts from a percent; BT-111 from convertAmount; recompute with calculateDocument; chain-session list | Applied. T15XS03 maps each model member to its column in design 3.2/3.3 and part 14 §3.2. Members with no source are null in every sample: `taxRegistrationId`, the seller's `email`, `paymentTerms`, `city`, `postalCode` and a line's `description`. Every sample has a due date. `deliveryCountry` is the buyer's country for K or G. A discount is round(q×p) − net from a percent with at most 4 decimals. `SAMPLE_INPUTS` holds the record inputs, and `samples.test.ts` plus a plan check recompute lines, rows and totals with `calculateDocument`, and BT-111 with `convertAmount`. The T15XS11 report lists the members with no source for T15S, checked by its `taxRegistrationId` line. |
| A2 | MUST: Peppol check digits R040/R041/R042/R043/R049 | Applied. T15XS02 adds GS1, modulus 11, DK prefix and modulus 97 rules, with refusals `0192:923609017`, `0088:7300010000002` and `0208:0123456748` in the spot check (re-run in T15XS10). T15XS07 must plant R040, R041, R043 and R049, and the fault checks of T15XS07, T15XS08, T15XS10 and T15XS11 require them. |
| A3 | MUST: white-space-only text is empty (R008) | Applied. `leaf` returns null for XML white space only; it is in the fixed-tree check and the `toUbl` spot check. The fuzz test (T15XS10) expects such texts to leave no element. |
| A4 | SHOULD: BR-S-02, BR-AE-02, BR-IC-02, BR-G-02, BR-O-02, R120; category O in the architecture section | Applied. They are in T15XS07's list and in the required ids of every fault check. T15XS12's 6d section explains what `buildEInvoice` does for category O, and its check greps for `BR-O-02`. |
| A5 | SHOULD: run the official Schematron at build time with Saxon-HE and schxslt | Partly. The Peppol example files are on the Read lists of T15XS03 and T15XS05 (read only). The Schematron check itself was not added: running the downloaded Saxon jar was refused by the permission system in this planning session, so the command could not be proven, and a check that cannot be proven could block an opus step. Design section 8 keeps the official validation with the owner (HUMAN_TODO item from T15XS12). The UBL 2.1 schema check and the hand-listed order and placement checks remain. |
| A6 | SHOULD: check where the business terms sit | Applied. A placement check reads each golden file with `readXml` and compares about 40 BT paths with the sample: parties, BT-9 of a credit note under `PaymentMeans/PaymentDueDate`, BT-80, BT-83/84/86, totals, rows and lines. It runs in T15XS03 to T15XS08 and T15XS10. |
| A7 | SHOULD: "not reachable" lines and the HUMAN_TODO re-check | Applied. T15XS03, T15XS05, T15XS07 and T15XS12 write a `not reachable` DECISIONS line when pages fail. T15XS12's check then requires a section 9 item `(from T15XS12)` with "Re-check". |
| A8 | SHOULD (= B1): the rule steps may correct samples | Applied. T15XS07 and T15XS08 may correct a sample proven wrong against a rule page: the sample, its inputs and its golden file change together, with a DECISIONS line and a report line `Samples corrected:`. The golden, invariant, schema and placement checks run again in both steps. |
| A9 | SHOULD (= B8): internal `luhnOk` | Applied: `src/luhn.ts` (`luhnOk`, `luhnDigit`) in T15XS02, not exported. The spot check proves it is internal. T15XS08 uses it. |
| A10 | SHOULD: export `RULE_IDS` | Applied. `src/index.ts` exports eight values. The export checks of T15XS08, T15XS10 and T15XS11 are updated, and so are the 6d section words and a DECISIONS line (deviation from 4.2). |
| A11 | SHOULD: `server` continuation line and server-only note | Applied in T15XS12, checked by grep. |
| A12 | SHOULD: `samples/` row in docs/README.md | Applied in T15XS12 (added line, grep check); docs/README.md is no longer protected there. |
| A13 | SHOULD: no code 58 for SEK | Applied. `reverse-charge-de` and `export-no` use 30 with IBAN and BIC; only `eur-from-sek` uses 58. The invariant check enforces "58 only for an IBAN in EUR". |
| A14 | Answer the validator warnings | Applied: see "Warnings". |
| B1 | MUST: R003, BR-CO-25, R010 for every sample; sums; S05 may correct samples | Applied. The invariant check over all samples (T15XS03, T15XS05, T15XS07, T15XS08) covers the buyer endpoint and scheme, a buyer or order reference, the due date, line nets and tax rows recomputed (half away from zero) and inclusive = exclusive + tax = payable. Each sample spec states these. For correcting samples see A8. |
| B2 | SHOULD: typecheck the tests | Applied. `tsconfig.json` has include `["src","test"]` and types `["node"]`, as `packages/print`. `SAMPLES` is `Record<string, EInvoice>` and `FAULTS` is typed against `EInvoice`. Checked by the package check. |
| B3 | SHOULD: fuzz expectations only for emitted members | Applied in T15XS10. Conditional members are listed: `bic` only with an IBAN, absent aggregates, BT-111 only with a tax currency. For `quantity` and `rate` any `RangeError` is accepted. |
| B4 | SHOULD: reader white-space rule | Applied in T15XS01: a childless element's text is returned exactly, and indentation is the only text allowed between elements. The plan check reads `"  x  "` back exactly. |
| B5 | SHOULD: hand-listed child orders; cache and download hardening; quote the output | Applied. An order check over every element uses the sequences of 30 aggregates taken from the UBL 2.1 schema files and runs even when the schema cannot be downloaded. The cache test also looks for `xsd/common/UBL-CommonAggregateComponents-2.1.xsd`. A failed download or unzip removes `.tmp/ubl-2.1`. The `Schema:` report line quotes the check output. |
| B6 | SHOULD: K6 baseline | Applied. T15XS11 records both `autobuild/kpi.json` and the last K6 row of KPI_LOG, plus `git diff --stat <merge-base> -- apps packages ':!packages/einvoice'` under `Code outside the package:`. T15XS12 judges "not worse" from that. |
| B7 | SHOULD: one command printing a step's checks | Applied in every brief's "Done when". |
| B9 | SHOULD: participantOf fallback | Applied. The fallback rule is in the brief, and `po("SE","5560360794","SE556036079301")` is in the spot check. |
| B10 | SHOULD (= C3): move the mandate check to the documents step | Applied (T15XS12; `Mandates:` report line, DECISIONS line containing "mandate", checked). |
| B11 | SHOULD: K1, K3, K4 never measured | Applied: dropped from `plan.kpis`. The build report still states main's readings for K1 to K7. |
| B12 | SHOULD: exact base commit, no HEAD fallback | Applied: `--grep='^T15XS11: Acceptance run of track T15X$'`; the check fails when that commit is not found. |
| C1 | MUST: reader malformed-input check; S01 review opus/high | Applied. The check covers fifteen malformed inputs and reads the writer's fixed tree back. The review is opus/high. |
| C2 | MUST: no opus/medium reviews on S01, S04, S07 | Applied. Those steps are now T15XS01, T15XS05/06 and T15XS10, all reviewed at opus/high. The only opus/medium reviews left are T15XS02 (C4) and the documents step (C10). |
| C4 | SHOULD: S02 review opus/medium and EAS diff | Applied. |
| C5 | SHOULD: credit-note writer review opus/high | Applied (T15XS06). |
| C6 | SHOULD: golden files before the writer | Applied for both writers: T15XS03 and T15XS05 are tests-only steps (opus/high, review opus/high, `skip_verify`, checked by schema, order, placement and invariants). T15XS04 and T15XS06 build the writer with the golden files protected. With the result fixed, the credit-note writer (T15XS06) dropped to sonnet/high with an opus/high review. |
| C7 | SHOULD: faults before the rules | Applied. T15XS07 (tests only, opus/high, review opus/high) writes faults with rule id and severity. T15XS08 (opus/high, review opus/high) writes `rules.ts` with the faults protected, and `RULE_IDS` must equal the faults' rule set. |
| C8 | SHOULD: harden at opus/high | Applied (T15XS10, build and review). |
| C9 | SHOULD: samples step without review | Applied (T15XS09: review null; its always-run checks prove it). |
| C10 | SHOULD: documents review opus/medium | Applied (T15XS12). |
| C11 | SHOULD: consider max_attempts 3 | Not applied. The chain is nearly linear: T15XS03 to T15XS12 each depend on the step before. A step blocked after three attempts would skip the rest of the track, which costs far more than a fourth attempt on opus. Kept at 4. |

## Warnings

- "step T15XS01: brief is over 140 lines": 47 of its 163 lines are the exact `model.ts` contract.
  Every later step, and track T15S, builds against that contract, so it is written out in full. The
  build work (package wiring, a small writer, a test reader) is small and each part has its own
  check. The mandate check that made it a second concern has moved to T15XS12.
- "the last step should be kind accept": deliberate. CHAIN.md step 3 orders the acceptance run first
  and then the refresh of the documents. T15XS12 needs the readings the acceptance gate writes and
  compares against the acceptance commit. T15T and T14P have the same order and warning.
