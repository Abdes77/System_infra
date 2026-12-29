# TS7B: hand-over, 29 December 2026

Every step (21 of 21) is built, reviewed and archived here. Nothing is half done in the tree.

## Where it stands

- Pull request 192, branch `claude/final-build-ts7b`. Head of the code: the commit "Merge main (261b64f3) into TS7B"; the commit after it brings the test files of this track under main's new layout, the one after that only documents. It holds `main` `261b64f3a` (pull request 196, TVSP2: how the test suite is organised). That merge is not tests alone: it touches two product files, `packages/config/src/format/document.ts` and `packages/config/src/server/tenant-store.ts` (`keepParsed`: a published template version is checked once per process), both main's own, reviewed there and unchanged here.
- TS6C is joined (merge `b57e42c36`): the workers' lists of databases know the region. TS6C is gone from `OPENING_WAITS_FOR`. How: `reports/TS7B-merge-main-4.md`.
- Seven security reviews, nothing above low open. The fifth covers the head `ca9bbc496`, the sixth everything after it (the repairs and the joins with `main` `6e466b920`); its two low points stand under TS7B-F4. The seventh covers the merge of `217c2c8ae`; its one point is main's own and stands as TS7B-F12. The merge of `261b64f3a` came after it: no code of this track and no region rule changed. The joined contract `docs/contracts/tenancy.md` was reviewed in the state `1e698245` (`TS7BmergeMain5.review.md`).

## Measured

- Full `pnpm verify` on `ad04a901e` (`main` `3e7bada16`): exit 0, 6,460 s, 144,090 passed, 0 failed.
- On `95f0ba6ac`: typecheck, lint, `pnpm check`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `report.mjs`, and the tests of regions, registry, jobs, tenant payments, lifecycle, export and deletion, standby and acceptance tools.
- On `e5b460050`: typecheck, lint, `--only check`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `report.mjs`, and the tests named in the last section of `reports/TS7B-merge-main-4.md`.
- On the merge of `261b64f3a`: what the last section of `reports/TS7B-merge-main-4.md` names.
- `pnpm rehearse:restore` passes (`0dddf9dcf`).
- KPIs, on the merge of `5067f0a71`: K1 0 leaks of 4,565 in 289 s (over the 240 s of its suite, as on `main` alone), K2 in 96 s, K4 0 failed of 5,114.

## Not measured, not done

- No full verify and no KPI on `95f0ba6ac`, `e5b460050` or the merge of `261b64f3a`; GitHub's run on the head counts. No browser suite here since `main` `5067f0a71` came in.
- Nothing hosted (Vercel, Neon, DNS), nothing with TS6B.

## Open findings (autobuild/FINDINGS.md)

- Before North America opens: TS7B-F2 (Meta's one webhook address), TS7B-F3 (generated migrations of registry databases), TS7B-F4 (staff deletion, export and restore; until then a closed tenant of `na` is never deleted and goes on settling). F2 and F4 have no track yet.
- For TS6B: TS7B-F5, TS7B-F6. Low: TS7B-F7 (`main`'s own), TS7B-F8 (place catalogue), TS7B-F10 (`reporting.status` for a copy outside `eu`), TS7B-F12 (`main`'s own: the sign-in host of a connection is not asked again after the save), TS7B-F13 (`main`'s own: a case of `rebuild-grown.test.ts` red once). There is no F11.
- TS7B-F9 is repaired on `main` and closed.

## What the next session does

1. At the head of the lane: merge `main` by the rules of `autobuild/CHAIN.md` and what the reports `TS7B-merge-main-1.md` to `-4.md` checked: every new client pool, loop over tenants or databases, way to sign in, open webhook route and one-region assumption. `node tools/checks/region-sweeps.mjs` and `packages/server/test/isolation/regions.test.ts` say most of it. Tell TS6B the new head.
2. Before the release: the read-only query of docs/HUMAN_TODO.md 9.TS7B-4 shows no region but `eu`.
3. After the merge: TS6B joins by `autobuild/specs/TS7B-JOIN.md` (J1, J2). North America stays closed until every name in `OPENING_WAITS_FOR` (tools/regions/set.mjs) is gone.

## Traps

- **A new test file** that stubs, mocks, spies or calls a seam starts and ends with fresh modules (the block at the top of `packages/db/test/regions/guard.test.ts`); put it right after the imports, so that its `afterAll` runs last. Without it the file is not wrong, it runs in a process of its own.
- **A local database that applied `3112_tenants_region_idx.sql` before `b0cfd45f7`** refuses to migrate (`MigrationChangedError`): `main` now asks for `if not exists` there. Once per local platform database: `delete from meta.schema_migrations where kind = 'platform' and name = '3112_tenants_region_idx.sql'`, then `pnpm db:migrate`. No hosted database has it.
- A hash can be a merge parent once: when `main` brings a merge line of `docs/contracts/tenancy.md` that names a parent of ours, our line becomes a change record with its review (`docs/HOWTO.md`; done twice here).
- A step report's line `Verify: exit 0 …` must start its line; the gate of `ab.mjs` does not see an indented one, and the next attempt deletes the report.
- The acceptance suites have hardly any room left under the core cap (12,594 of 12,600 s).
