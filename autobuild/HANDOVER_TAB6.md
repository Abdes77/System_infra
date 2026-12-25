# Hand-over of TAB6 (25 December 2026, first milestone done)

Parked: read autobuild/PAUSED.md, then autobuild/steps/TAB6-session.md.

- Done, reviewed, gated and pushed: TAB6S01a, S03a, S04a, S02, S05a, S09a, S11 (7 of 17). S05a's review is the one of S11.
- **The stop before TAB6S10** (TAB6-session.md, 2): at every check-in only `node autobuild/steps/tab6-needs.mjs remote`. While it exits 1, nothing else; when it exits 0: `node autobuild/ab.mjs resume`, then `next`.
- The briefs hold the `Plan changes needed:` of TAB6S11 (TAB6-common.md, S05b, S06, S09b).
- `origin/main` 6dac108cf is merged (5025458ec, read independently). `pnpm kpi:billing` and the browser suites are owed at the closing merge.
- Second readings: autobuild/reports/{TAB6S03a,TAB6S02,TAB6S05a}.fable.md, repaired in S11. Later Fable reviews: only S10 and S05b, one each, under 70 % (orders 871 to 877).
- For the chain session: four functions of TAB1 (`experiments_open`, `experiment_unit_note`, `experiment_index_put`, `experiment_off`, migration 4303) have no row in docs/THREAT_MODEL.md.
