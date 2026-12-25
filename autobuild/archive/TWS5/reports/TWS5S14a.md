STATUS: DONE

**The speed reading of item 6 missed its target: TWS5-SPEED p95 20.5 ms (target at most 20 ms; last reading 17.2 ms).** It was read once, as the brief says. The ask `empty`, which does not run `FACTS_SQL`, rose by the same share (p95 10.4 to 13.2 ms), so the reading points at a slower machine and not at this change; this is an inference, not a second measurement. Row TWS5-TWS5S14a-1 in `autobuild/FINDINGS.md`.

What changed: facts are now ordered by origin as own (`manual`, `answer`, `import`, `file`), then `website`, then `public`. `originRank` in `packages/knowledge/src/rank.ts` gives 0, 1, 2 and its comments name the order. The three orderings of `FACTS_SQL` in `packages/server/src/knowledge/read.ts` take it from one constant, `ORIGIN_ORDER`.

## Done when

1. `Verify: exit 0` (full `pnpm verify`, detached; test files 2127 passed, 33 skipped; tests 84290 passed, 62 skipped).

Verify: exit 0 in 2713 s

2. `pnpm test packages/knowledge/test packages/server/test/knowledge packages/server/test/isolation/knowledge-readers.test.ts packages/server/test/isolation/knowledge.test.ts`: `Test Files 34 passed (34)`, `Tests 742 passed (742)`.

3. `node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate`: exit 0; `KWS14: 0 (target met; 70 cases, 0 failed)`, `KWS15: 0 (target met; 27 cases, 0 failed)`.

4. Item 6, `KWS_STEP=TWS5S14a node tools/kpi/knowledge.mjs --only TWS5-SPEED`: `TWS5-SPEED: 20.5 (target missed)`; p50 / p95 ms: empty 10.1 / 13.2, core 12.6 / 16, search 12.7 / 16.6, categories 12.1 / 14.9, everything 15.4 / 20.5; at most 3 queries a call.

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each exit 0.

## Cases added (none changed)

- `packages/knowledge/test/rank.test.ts`: one case for `byDisplayOrder`, one for `rankFacts` (word matches of equal score, with the cut at the limit).
- `packages/server/test/knowledge/read.test.ts`, "the order of origins": core facts, asked categories and a tied search; then the cut of a limit at each place (categories limit, search limit, the 60 core facts, the 6 facts of an asked category).
- With `rank.ts` and `read.ts` put back to their committed state, all four new cases fail (`4 failed | 69 passed`); with the change they pass.

Reused: the existing `originRank`, the test support `knowledgeTenant` and `seedFacts`.

Deviations:

- `docs/HOWTO.md` is unchanged: "Read the knowledge base" says nothing about order, and item 5 asks for the sentence only if it does.
- The measurement runs also wrote `autobuild/kpi.json` and `docs/KPI_LOG.md` (the gate run's KWS14 and KWS15 rows carry the label `TWS5S11`, the tool's default without `KWS_STEP`).

Skipped: none.
