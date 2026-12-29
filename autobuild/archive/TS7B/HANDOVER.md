# TS7B: hand-over, 29 December 2026

Every step (21 of 21) is built, reviewed and archived here. Nothing is half done in the tree.

## Where it stands

- Pull request 192, branch `claude/final-build-ts7b`. Head of the code: `e5b460050` (merge); the commits after it change only documents. It holds `main` `217c2c8ae` (pull request 284, bundle 10: TAS5 with tenant migration 4640, TIMPVH).
- TS6C is joined (merge `b57e42c36`): the workers' lists of databases know the region. TS6C is gone from `OPENING_WAITS_FOR`. How: `reports/TS7B-merge-main-4.md`.
- Six security reviews, nothing above low open. The fifth covers the head `ca9bbc496`, the sixth everything after it (the repairs and the joins with `main` `6e466b920`); its two low points stand under TS7B-F4. The merge of `217c2c8ae` came after it and changed no region rule and no code of this track; nobody else has looked at it yet. The joined contract `docs/contracts/tenancy.md` was reviewed in the state `1e698245` (`TS7BmergeMain5.review.md`).

## Measured

- Full `pnpm verify` on `ad04a901e` (`main` `3e7bada16`): exit 0, 6,460 s, 144,090 passed, 0 failed.
- On `95f0ba6ac`: typecheck, lint, `pnpm check`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `report.mjs`, and the tests of regions, registry, jobs, tenant payments, lifecycle, export and deletion, standby and acceptance tools.
- On `e5b460050`: typecheck, lint, `--only check`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `report.mjs`, and the tests named in the last section of `reports/TS7B-merge-main-4.md`.
- `pnpm rehearse:restore` passes (`0dddf9dcf`).
- KPIs, on the merge of `5067f0a71`: K1 0 leaks of 4,565 in 289 s (over the 240 s of its suite, as on `main` alone), K2 in 96 s, K4 0 failed of 5,114.

## Not measured, not done

- No full verify and no KPI on `95f0ba6ac` or `e5b460050`; GitHub's run on the head counts. No browser suite here since `main` `5067f0a71` came in.
- Nothing hosted (Vercel, Neon, DNS), nothing with TS6B.

## Open findings (autobuild/FINDINGS.md)

- Before North America opens: TS7B-F2 (Meta's one webhook address), TS7B-F3 (generated migrations of registry databases), TS7B-F4 (staff deletion, export and restore; until then a closed tenant of `na` is never deleted and goes on settling). F2 and F4 have no track yet.
- For TS6B: TS7B-F5, TS7B-F6. Low: TS7B-F7 (`main`'s own), TS7B-F8 (place catalogue), TS7B-F10 (`reporting.status` for a copy outside `eu`).
- TS7B-F9 is repaired on `main` and closed.

## What the next session does

1. At the head of the lane: merge `main` by the rules of `autobuild/CHAIN.md` and what the reports `TS7B-merge-main-1.md` to `-4.md` checked: every new client pool, loop over tenants or databases, way to sign in, open webhook route and one-region assumption. `node tools/checks/region-sweeps.mjs` and `packages/server/test/isolation/regions.test.ts` say most of it. Tell TS6B the new head.
2. Before the release: the read-only query of docs/HUMAN_TODO.md 9.TS7B-4 shows no region but `eu`.
3. After the merge: TS6B joins by `autobuild/specs/TS7B-JOIN.md` (J1, J2). North America stays closed until every name in `OPENING_WAITS_FOR` (tools/regions/set.mjs) is gone.

## Traps

- **A local database that applied `3112_tenants_region_idx.sql` before `b0cfd45f7`** refuses to migrate (`MigrationChangedError`): `main` now asks for `if not exists` there. Once per local platform database: `delete from meta.schema_migrations where kind = 'platform' and name = '3112_tenants_region_idx.sql'`, then `pnpm db:migrate`. No hosted database has it.
- A hash can be a merge parent once: when `main` brings a merge line of `docs/contracts/tenancy.md` that names a parent of ours, our line becomes a change record with its review (`docs/HOWTO.md`; done twice here).
- A step report's line `Verify: exit 0 …` must start its line; the gate of `ab.mjs` does not see an indented one, and the next attempt deletes the report.
- The acceptance suites have hardly any room left under the core cap (12,594 of 12,600 s).
