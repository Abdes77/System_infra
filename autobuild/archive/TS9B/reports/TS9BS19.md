STATUS: DONE

# TS9BS19 · Documents

The shared documents now say what stored totals are, how to switch them on, what to do when something is wrong, and what a new
block or an erasure must do. Lines were only added; no code, test or tool changed.

## Done when

1. `node autobuild/steps/ts9b-checks.mjs docs`: `ts9b-checks docs : ok`. `... scope TS9BS19`: `ts9b-checks scope TS9BS19: ok`.
2. `node tools/checks/report.mjs`: `report: ok`. `node tools/checks/findings.mjs --schema`: `findings ok: ... agree`.
   `node tools/checks/runbook.mjs`: `runbook ok: docs/RUNBOOK.md has 8 sections`. `node tools/verify.mjs --only check`:
   `verify: ok in 85.6 s`, exit 0.
3. The two lines are below.

`git diff --numstat` shows 0 removed lines in each of the seven documents (`autobuild/state.json` is the orchestrator's).

Shared documents:
- `docs/ARCHITECTURE.md`: the paragraph on `loop` continuations under "**Continuations.**" (section 20, word for word from
  TS9BS16); new section `## Stored totals in the record store (track TS9B)`.
- `docs/RUNBOOK.md`: `## Stored totals: switching on, reading, repairing (track TS9B)`.
- `docs/HOWTO.md`: under "## Add a tenant table", the other `transient` tables; `## Let a new block type use stored totals`;
  `## Change record values without a version or a change-log row`; `## Test and measure stored totals`.
- `docs/BUILD_REPORT.md`: rows `test:legacy` (fail, 250), `kpi:ai` (another track's) and `test:rollups` in the first suites table;
  `## Final build, track TS9B`.
- `docs/HUMAN_TODO.md`: `## Stored totals (part 32, track TS9B)` with TS9B-1, TS9B-2, TS9B-3.
- `docs/THREAT_MODEL.md`: `## Stored totals (track TS9B)`, rows ST-1 to ST-5.
- `docs/DECISIONS.md`: one line `- TS9BS19: ...` at the end.

For the chain session:
- TS9C's spec (`autobuild/specs/TS9C/SPEC.md`) still says KT1 and KT2; they are now TS9B-KT1 and TS9B-KT2.
- T12I (erasure of one person): a redaction that changes record values without a new version and a change-log row must, in the
  same `commitChange`: take `lockTotals`, read `storedRollups(tx, { typeId })`, and call
  `rebuildRollups(tx, idsOfTheActiveOnes, 'erasure', schema)` (rollup ids, not type ids; an id that is already off would get a new
  active rollup). The old members keep the old values until purged: call `purgeBatch` for each switched-off and failed rollup
  until `more` is false, one batch per change. Import from `@erp/records/rollup-maintenance` and add the file to
  `tools/checks/rollup-importers.json`. Its erasure manifest has to hold `totals_rollup_members` and `totals_rollup_rows`.
  Whether the role `erp_ops` can write these tables was not checked; they are protected for the app roles by `tenant_fn.protect`.
- `autobuild/UI_DEFERRED.md` already holds three TS9B rows (TS9BS13 part: `TotalsNote.tsx` and texts; TS9BS14 part: the admin
  section; TS9BS16 part: the browser test). I found no other text for the closing line.

Verify: not asked by the brief (`--only check` above); no code changed since the full run of TS9BS18.

Reused: the existing documents' forms. Nothing was built, so no package search (rule 14).

UI deferred: none; this step built no screen.

Deviations:
- The planner starts at 40,000 live records (`TOTALS_PLAN_FROM`), which the architecture and runbook say; HUMAN_TODO TS9B-1 keeps
  the brief's trigger of 50,000.
- `defineTotalsShapes` is not exported from `@erp/server`, so the HOWTO says to register in
  `packages/server/src/totals/shapes.ts`.
- The HOWTO line naming the transient tables also names `records_copy_dirty`, which the old line omitted too.
- The suite row `test:legacy` was inserted above the first one there was, as the brief says; it reads `fail`.
- The sentence proposed in TS9B-3 is quoted as the brief gives it. In the code the 120 seconds apply while a change is pending;
  with nothing pending a stored answer is current as of the request (trusted for an hour after the last pass).
- `docs/RUNBOOK.md` also gives `pnpm feed:reset -- --tenant <id>` for "raise its feed epoch (`bumpFeedEpoch`)", the existing
  command that does it.

Skipped: none.
