# TIP9S07c · The shared suite as the real server meets it

## Outcome

`unitsSuite` asks nothing a correct server could not do, and lets through none of the wrong servers a reading from the side of TIP2, TIP3 and TIP7 found. Requirement Q48.907.

## Read

- packages/units/src/testing/harness.ts, pretended.ts, src/testing/suite/ (all), test/testing/pretended.test.ts, test/testing/faults.test.ts
- docs/DECISIONS.md: the section `## Track TIP9: the pure rules of a unit`, that section only
- docs/design/part-48.md: D16, D19, D21, D22, D23; 4.1 (the pack's classes); 10.2; section 18
- autobuild/reports/TIP9S07b.review.md: it repaired some of this already (point 2, and `unitHolder` of point 8 among them) and marked the `bringInUnits` cases `unit`; what is right is not done again, only named in the report as found done

## Owns

- packages/units/src/testing/**, packages/units/test/testing/**
- docs/DECISIONS.md: your lines at the end of the track's section, and the one line reworded under 10

## Do not change

- packages/units/src/*.ts (the rule files, types.ts, api.ts), test/surface.test.ts but for a name you add to `src/testing/index.ts`

## The points

Prove each by a planted fault or a harness that behaves as described: it slips through (or fails wrongly) before, and is right after. Line numbers are those of commit 86b12136a, before that review.

1. `checks` cases need no TIP3 function: `withMoney` in `suite/desk.ts:84` is `needs === 'money'`. Test: with every function of costs, prices and sale periods throwing, all cases marked `unit` and `checks` pass.
2. `10.2 unitClass: known or unknown` (`suite/reading.ts:34`) compares `required` with the field's **key** (`requiring.fieldKey`): the pack holds keys (design 4.1). The harness of the stand-in gives an id and a key that differ, if the stand-in can be given that without a change of its rules; else a comment says why not.
3. `D26 at most 200 units: bringInUnits` (`suite/keys.ts:227`) counts only events named `unit.*`: a real change always writes an event of its own. `harness.ts` says that `events()` gives only those.
4. `days_held` stays in the `unit` cases. Decision line: `days_held` is written by TIP2 with the holdings, although Q48.305 lists it for TIP3.
5. Decision line: `unitCostEntries` and `unitSales` answer in the order the rows were written; `unitHoldings` and `unitReadings` as 10.2 says. The suite has a case for each of the two.
6. The bench gets a third legal entity whose currency is another one, `foreignEntity: string`. Case: 500 in `currency`, borne by it, on a holding of `legalEntities[0]`, has a `base` of 500 in `currency` (D21: the holding's entity decides, not who bore the cost).
7. In the whole life "bought back, then undone" the first holding has a purchase cost before its sale, the second one another; at the end the first still stands (D21: one per holding).
8. `D16 hidden: the party of a holding …` (`suite/reading.ts:107`): with `holder_person` or `holder_company` hidden, `unitHolder` and `unitHolders` answer `{ kind: 'unknown' }` for a unit another holds.
9. Two holds on one unit (`checks`): one decided, `on_hold` stays and `for_sale` is refused; both decided, it moves (D23: "while one is open").
10. The decision lines on the margin's price say: the last sale period of the present holding that is not undone; when it is sold, its price, else the asked price. In `D19 undoesSale for a unit that came back before without it` (`suite/leaving.ts:374`) the margin is checked after the unit is on sale again: the asked price, not the old sale's.
11. Decision line: archiving empties `received_on`, whoever holds the unit (cases expect it, D19 names only delivery and `to: null`).

`test/testing/faults.test.ts` gets the faults of 1, 6, 7, 8 and 9 beside its three: each makes at least one case fail.

## Rules

- `src/testing` imports only the package's own files: no `vitest`, no `node:` module, no workspace package, no wall clock, no randomness.
- A case is never loosened to pass; where the stand-in is wrong by the design, the stand-in is repaired, with the difference in the report.
- Neutral words (list: autobuild/specs/TIP1/SPEC.md line 180); not `company`, `contact`, `deal` as whole words in `src`. Every test file starts with `// @vitest-environment node`; no single case over 1.5 s.
- Builder rules 14 and 15 of autobuild/RULES.md: this product's own rules, so no search on npm or GitHub; nothing from n8n.
- For the reviewer: read the report's `Verify:` line and the gate's results; do not repeat the full `pnpm verify` or the browser suites.

## Done when

The full `pnpm verify` takes 48 to 50 minutes in this container, not the four of the rules. Run it once, last, when everything else passes, with `run_in_background` and `timeout: 7200000` from the start, its log in a file of the scratchpad; meanwhile change nothing and run no other test.

- every point above is done, and the report has a line per point: what slipped through before, and which case holds it now
- `node tools/db/ensure.mjs && pnpm vitest run packages/units` passes, none skipped, the whole package in under 30 s; the cases in reversed order pass as well
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- one full `pnpm verify` (first `pg_ctlcluster 16 main start`) exits 0; the report has the line `Verify: exit 0`

## Out of scope

- The harness on the real functions (TIP2, TIP3, TIP7); a way for a person to correct a mistyped reading (noted for TIP2 in S08).
