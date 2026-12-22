# Plan review of track TSET

One round, three read-only critics in parallel, all on `opus` at `high` (owner, 9 and 17
December 2026: reviews on Opus, never Fable; the completeness critic's Fable run is recorded as
owed in `autobuild/FABLE_OWED.md`).

| Critic | Angle | MUST | SHOULD |
| --- | --- | --- | --- |
| 1 | Completeness and architecture | 2 | 10 |
| 2 | Step design | 6 | 9 |
| 3 | Model, effort and cost | 3 | 9 |

All findings were sent to the planning agent and applied; `node autobuild/ab.mjs validate`:
11 steps, 0 errors.

## Main changes

- `models` is `haiku, sonnet, opus`: retries never climb to Fable (Fable builds nothing).
- Reset keeps a tombstone row so versions keep counting; concurrent sets with the same
  `expectedVersion` give one success and `CONFLICT` for the rest; a racing first insert maps to
  `CONFLICT`, not a 500.
- The database size check is a 32,768-byte backstop; the app and contract keep 16,384 bytes of
  canonical JSON.
- The preset-name function returns only the assigned name; `plan:<key>` comes from the request's
  runtime plan key.
- `@erp/workflow` gets an additive `./canonical` subpath so the browser-safe registry does not pull
  in the workflow engine.
- Staff audit redacts the preset `value` input; staff `set` refuses an unknown plan; `list` is paged.
- `entry.test.ts` reads imports with a regex (TypeScript 7 has no compiler API).
- Not `tenantEditable` gives plain `FORBIDDEN`; TSETS05 adds its row to ARCHITECTURE section 10.
- Slow KPI gates left to the gate, not run by builders; the KT1 5 ms bound runs only with `KT1=1`.
- TSETS08 and TSETS10 have no review (TSETS09 independently reviews TSETS08; acceptance is proven
  by commands). `test:e2e` is left to the closing step 6c, which runs it after merging `main`.
- `autobuild/SPEC.md` (the track copy) updated to the 11-step outline, screens under TSETS07,
  the K1 target as `k1.mjs` counts it, `.assign` and the second platform function.

## Accepted warning

`validate` warns that the last step should be kind `accept`. TSETS10 is the acceptance step;
TSETS11 is the documents refresh, kind `docs`, which CHAIN.md step 3 puts last.

## Not applied

`tools/checks/index.json` is not sorted, so `settings-docs` goes right after `egress-only`
instead of in sorted position.
