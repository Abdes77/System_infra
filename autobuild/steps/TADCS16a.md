# TADCS16a · KAD5: twice, or lost without a word

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1729. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1729`

## Outcome

10,000 sales over 50 tenants and five platforms, with at least 500 killed processes, end with nothing counted twice and nothing
lost without a word, and the tool finds each fault that is planted.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.3 4.5 4.7 4.8 4.11 4.25 4.26 4.27 4.28
  4.31 4.33` (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section
  4)
- with `req`: Q41.1729; autobuild/SPEC.md "KPIs of this track"
- TADS's and TADI's measurements as the frame: `tools/kpi/{ads-server,ads-leads}.mjs`, their `-run.ts`, `tools/kpi/lib.mjs`
- `packages/server/test/advertising/results/planted.json`, `packages/server/test/advertising/results/oracle.ts`;
  `packages/server/test/advertising/sim/results.ts`

## Owns

- `tools/kpi/ads-results.mjs`
- `tools/kpi/ads-results-run.ts`
- `tools/kpi/ads-results-kad5.ts`
- `tools/kpi/test/ads-results.test.ts`
- `packages/server/src/advertising/results/*.ts`
- `packages/server/test/advertising/results/*.test.ts`
- `docs/KPI_LOG.md`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `node tools/kpi/ads-results.mjs --only <KPI> [--results <n>] [--seed <n>] [--plant <name>|all] [--gate]`: the frame for KAD5,
  KAD36, KAD37, KAD38. **The frame (`ads-results.mjs`, `ads-results-run.ts`) finds each measurement by its file name,
  `ads-results-<kpi>.ts`**, so that the later steps add a file and do not touch the frame: a reading is kept as long as nothing
  it stands on has changed (`tadc-checks.mjs kpi`). Reuse the frame that is there; one scratch database per child, all removed
  at the end, also after a failure. It writes `autobuild/kpi.json` and docs/KPI_LOG.md with the seed. At most 20 minutes on 4
  processors for KAD5.
- As Q41.1729: 5 % lost answers, 5 % refused batches, `SIGKILL` at least 500 times at the six named places **and around a tie**,
  two workers in a quarter of the runs, sales changed, erased, won again, accounts closed and connected again, the feed reset
  and overflowing, all by the set clock. **And** (from the review of the plan): sales made up to 120 days before they are won
  inside a gap; leads that said no with only a phone and get an address inside a gap; an imported old customer edited after its
  import was swept; 12 hours in which each platform in turn is down and two days in which it takes no payment (the end of every
  row by the table of default 31); accounts connected again at Google and LinkedIn.
- **LinkedIn in the run** (defaults 25, 26): new ad groups appear after the rule, an account with more than 200, 5 % lost and 2
  % refused ties. `untied` (a result taken for a pair that was not tied) is 0; at no time more than one rule per kind that is
  not gone; a refused or lost tie is no cause of `unsure`: those rows end `sent` later, or `too_old` where the run refused the
  tie for ever, counted beforehand. A result sent after 7 days because its ad group never became ours (default 33) ends `sent`,
  `untied`, and is counted apart from a pair that should have been tied, exactly as many as the run made.
- **By the simulator's count**: counted twice 0; lost 0 (allowed by the oracle, not taken there, and neither our row nor
  `unmatched` says so). `unsure` per platform and cause; the causes are those of Q41.1729 **and default 11, an answer with
  outcome `unknown` and 8 attempts in question among them**, each counted by the run beforehand from its own knowledge of what
  it killed, lost and changed; any other is a failure. **Every result the oracle allows ends `sent`** but for these and the
  planted bad entries. A run in which a kill point or a state never occurred fails.
- The faults of `planted.json` for KAD5 (the spec's sixteen and `send_untied`) are seams in the code of the run, chosen by the
  child's environment, that no product path can switch on; each must be found by its `foundBy`; a planted run is smaller and
  stops at the first find.
- **You and the reviewer run a small size** (`--results 500`, a fixed seed, planted faults too); the gate alone runs the full
  size. A defect is mended in the product, never in the check, with a fixed case in `pnpm test`.

- **From the review of TADCS09a.** One more allowed cause of `unsure`, counted beforehand: a row in question whose person has no lead or no address any more when it is matched again (TADCS12a).

## Done when

- at the small size both commands exit 0; the report has seed, kills by place, `unsure` by cause, ties sent, lost and refused
- `ads-results.test.ts`: the arguments, a run that misses a kill point fails, every name of `planted.json` for KAD5 has its seam
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  tools/kpi/test/ads-results.test.ts`, `node autobuild/steps/tadc-checks.mjs scope TADCS16a`; run by the gate alone, not by you:
  `node autobuild/steps/tadc-checks.mjs kpi KAD5`, `node autobuild/steps/tadc-checks.mjs kpi KAD5-planted`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- KAD36 (TADCS16b), KAD37 and KAD38 (TADCS17a).

## Review

By an agent that did not see the work, on Opus at high effort. Plant a fault of your own that is not in the list and see whether
it is found. Look for a comparison that takes our own table as the truth. Do not run the full `pnpm verify` (section 1).
