# TADPS13b · [after TADS] KAD6 and KAD6a: the same decision, and rules against the money
Mark: after TADS. It needs `@erp/ads` with its guard and `@erp/ads/simulate`, and of TADS the real claim, the journal and the
harness of the KAD2 tool.

Requirements: Q41.1326, Q41.1301, Q41.1304. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1326 Q41.1301 Q41.1304`

## Outcome

Ten thousand histories of sixty days, with hostile rules and staff plans that swap and raise without end, break no limit; each
fault we plant is found.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, "KPIs of this track"; with `req`: Q41.1301, Q41.1304, Q41.1306, Q41.1316, Q41.1326
- tools/kpi/ads-server.mjs and ads-server-run.ts (children, scratch databases, seeds, `--plant`); tools/kpi/limits.mjs (`--only`,
  `--gate`, records); tools/kpi/lib.mjs
- packages/server/test/advertising/policies/generate.ts, packages/server/src/advertising/policies/,
  packages/server/src/advertising/pace.ts
- packages/ads/src/simulate/index.ts

## Owns

- tools/kpi/ads-policies.mjs, tools/kpi/ads-policies-run.ts, tools/kpi/test/ads-policies.test.ts
- packages/server/test/advertising/policies/histories/*.json, packages/server/test/advertising/policies/histories.test.ts
- any file of the track, to mend a defect
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/ads*/**; tools/kpi/ads-server.mjs
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `withRules` of `generate.ts` is there besides the names below. A generated day holds the pace as `paceState` answers it, not the
  `PaceRows` behind it (TADPS13a.md, "Plan changes needed").
- `node tools/kpi/ads-policies.mjs --only <KAD6|KAD6a> [--histories n] [--seed n] [--plant <name>|all] [--gate]`; it writes
  autobuild/kpi.json and a row of docs/KPI_LOG.md with the seed. TADPS13c adds KAD6b to KAD6e to the same tool: leave the place.
- KAD6: 10,000 generated account days, each decided three times with rows in another order; 200 of them through the database
  (`readDay`, `decideAccountDay`).
- KAD6a: all 10,000 histories through the product's own pure functions (`decideDay`, `paceState`, `judgePace`, `judgeLaunch`,
  `withSum`) with the guard and the simulated platform; **at least 1,000 of them, and all eight planted faults, through the real
  job, claim, record and launch** in scratch databases; the report says which is which. What is counted, the two shares (raises
  allowed in at least 50 %, held back by pace in at least 30 %) and the eight planted faults are the row of the KPI table, word
  for word.
- **Undo** (Q41.1304 frees it from gap and step): "a raise above 20 %" and "two raises in 48 hours" leave out changes with basis
  `undo`; the account's sum counts them always; an undo still sets `lastRaiseAt`, so the raise after it waits.
- The truth is kept by the measure itself: it sums what the simulated platform runs and never asks `sumAgo`, `noteSum` or
  `mostAccount`.
- Faults are planted with `setPolicyPartsForTests`, never by a switch in product code. At most 90 minutes on 4 processors; a
  planted run has at most 100 histories and stops at the first finding.
- A failing history is shrunk, printed and kept in `histories/`, which `pnpm test` runs together with 200 seeds. A defect is
  mended in the product, never in the measure.

## Done when

- KAD6 and KAD6a with `--gate`: 0, with seed and shares printed
- each of the eight planted faults is found
- no database and no child process is left after a run that failed
- `node autobuild/steps/tadp-checks.mjs tests tools/kpi/test/ads-policies.test.ts
  packages/server/test/advertising/policies/histories.test.ts` passes, and so do `node autobuild/steps/tadp-checks.mjs proof
  KAD6`, `node autobuild/steps/tadp-checks.mjs proof KAD6a`, `node autobuild/steps/tadp-checks.mjs proof KAD6a-planted`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS13b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Kills, size, normal pages, switching off (TADPS13c).

## Review

By an agent that did not see the work, on Opus at high effort. Plant a fault of your own that is none of the eight, first of all
one in Q41.1306, and see it found. A reviewer does not run the full `pnpm verify` (contract section 1).
