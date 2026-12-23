# TADCS16b · KAD36: only what is allowed, only to the right place

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1730. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1730`

## Outcome

For 10,000 results over every combination of consent, country, ids, platform and moved account, what arrived is exactly what the
oracle allows, at the place it names, and no request of a real wire holds a person in plain.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.5 4.8 4.11 4.12 4.30 4.32 4.37` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1730, Q41.1710, Q41.1714
- `tools/kpi/ads-results.mjs`, `ads-results-run.ts`
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json` (frozen)
- the exports of the five `packages/ads-wire-*/src/index.ts`

## Owns

- `tools/kpi/ads-results-kad36.ts`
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

- **(a)** Generated facts go in as records, origins, accounts and routes, never as our own rows; the oracle gets the facts, the
  simulator what arrived. Each count of Q41.1730 is 0: without consent; hashes with `unknown`; an account that is not the
  click's or of another tenant; a target that is not the tenant's; `won` to another platform or account than its `qualified`; a
  request that holds a person erased before the claim; allowed and not sent, but for the cases KAD5 names. **The facts also
  have**: a "no" on the person record, an older origin in a protected country, a lead that changed inside a feed gap, a "no"
  while no role fitted, a connected Google account (0 `qualified` targets made there without staff). A tie holds no person at
  all: its bytes are searched too, and its campaign and rule are the tenant's own.
- **(b)** The same inputs go through `sendResults.build` of **every** `packages/ads-wire-*` found by reading the folder (fewer
  than five: a failure), and address, headers and body are searched for the plain e-mail, the phone in five spellings, the name
  and the record ids: 0 hits. The search is proven on a request that holds each of them.
- The thirteen faults of `planted.json` for KAD36, each found by its count.
- The oracle is not changed. Where it and the code disagree, the spec decides; an oracle that is wrong by the spec's words:
  `STATUS: BLOCKED` with the row.
- Small size for you and the reviewer (`--results 500`), full size by the gate.

## Done when

- at the small size both commands exit 0; the report has how many results hit each row of the oracle, none of them 0 except the rows marked `unreachable` (P07, P31, P32)
- the search over the bytes is tested with a planted e-mail and each spelling of the phone
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi tadg tadb`, `node autobuild/steps/tadc-checks.mjs tests
  tools/kpi/test/ads-results.test.ts`, `node autobuild/steps/tadc-checks.mjs scope TADCS16b`; run by the gate alone, not by you:
  `node autobuild/steps/tadc-checks.mjs kpi KAD36`, `node autobuild/steps/tadc-checks.mjs kpi KAD36-planted`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- KAD37, KAD38.

## Review

By an agent that did not see the work, on Opus at high effort. Take ten generated results and decide them yourself from Q41.1710
and Q41.1714. Then plant `hashes_when_unknown` in another way than the builder did. Do not run the full `pnpm verify` (section
1).
