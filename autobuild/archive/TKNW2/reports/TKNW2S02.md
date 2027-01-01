STATUS: DONE

TKNW2S02: tenant table `knowledge_playbook_overrides` (3710), platform table `knowledge_playbooks` with
`platform_api.knowledge_playbook_published` (3711).

Verify: exit 0 in 1435 s

## What was built

- The two migrations, their Drizzle descriptions, `platformApi().knowledge_playbook_published(segment)` with the type
  `KnowledgePlaybookPublished` in `packages/db/src/contract.ts`.
- `TENANT_TABLES` entry (`restore`), row factory, two `client-role.extras.json` lines, the isolation arguments, the `SURFACE` line,
  the `CF-8 (TKNW2S02)` row of `docs/THREAT_MODEL.md`, two lines in `docs/DECISIONS.md`.
- `packages/db/test/knowledge-playbook-tables.test.ts` (13 tests).

## Done when

1. Full `pnpm verify` (detached, by `tknw2-gate.md`), first run: `exit 0 in 1435 s`; `Test Files 1500 passed | 26 skipped (1526)`,
   `Tests 57623 passed | 48 skipped (57671)`. This step adds no skip. Before it, `node tools/verify.mjs --only typecheck`, `--only lint`,
   `--only check`: each exit 0.
2. `pnpm db:migrate && pnpm db:migrate`: `ok, 33 file(s) applied`, then `ok, 0 file(s) applied` (the dev database was behind).
   `pnpm db:migrate --target test` twice: applied `platform/3711` and `tenant/3710`, `ok, 2 file(s) applied`, then `0 file(s)`.
   `pnpm check:migrations`: `migrations ok: 148 migration files`.
   Filled database: `erp_test`, which holds about 2,600 tenants. Empty database: the full verify's "a database migrated from empty
   starts split" case, which runs every migration.
3. `pnpm test packages/db/test/knowledge-playbook-tables.test.ts`: `Tests 13 passed (13)`; wall time 7.6 s with the global setup
   (the file itself 0.25 s in the full run). One bad value or more per check, the factory row as `erp_client`, the unique indexes,
   42501 for the four verbs, the function's answer; the platform rows are seeded once in `beforeAll`.
4. `pnpm test` of `tenant-tables.test.ts`, `packages/db/test/security`, `client-functions.test.ts`, `restore/outside.test.ts`, run
   together with `isolation/platform-api.test.ts`: `Test Files 10 passed (10)`, `Tests 690 passed (690)`.
5. `pnpm test:contract` of the four named files: `Test Files 4 passed (4)`, `Tests 1043 passed (1043)`.
6. `node tools/checks/findings.mjs --schema`: `findings ok`, exit 0.
7. `pnpm kpi:k1 --gate` and `K4_STEP=TKNW2S02 pnpm kpi:k4 --gate`: not run, left to the gate as the brief says.

## For the next steps

- `published_at` is required for `published` and `retired` and not forbidden for other statuses (the brief says "exactly" for
  `document` and `error_code` only).
- A JSON `null` in `document` counts as a document for the check (it is not SQL null), and neither the shape of `document` nor the
  size of `sources` has a check, as in the brief: the writers (TKNW2S05b, TKNW2S06) must validate both.

## Code reuse

No package search: platform-specific code. The shape follows migrations 3790 and 3791 and their test.

Deviations: `packages/db/test/tenant-tables.test.ts` is not under "Owns", but it counts the entries of `TENANT_TABLES` by kind: 53
`restore` became 54 for the new table, as TSETS03 and TKNWS03 did.

Skipped: none.

UI: none (no screen in this step).
