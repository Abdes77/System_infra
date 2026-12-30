STATUS: DONE

# T20D: merge of main 13d894911 (29 December 2026, closing merge)

Merge commit 6c271f401 (parents 3854c6588 and 13d894911), then 76cf8ec2e (one test, one row of the threat model) and f6a6f1e2e
(readings, one row of the build report, decisions), then this report. When the last checks ran, `origin/main` was still 13d894911.

## Conflicts

- `docs/contracts/permissions.md`: both added §5.8. Main's ("A shared screen holds references", track TAS5) keeps it, "Public links" is
  **§5.9**, its text unchanged. The references in code comments, tests, `docs/design/part-20.md`, `docs/ARCHITECTURE.md`,
  `docs/BUILD_REPORT.md`, `docs/THREAT_MODEL.md` and `autobuild/FINDINGS.md` follow. Left as written: the older lines of `docs/DECISIONS.md` (a new line
  says what they mean) and the archived reports and briefs of T20D, which say §5.7 or §5.8.
- `tools/contract-frozen.json`: `pnpm contract:record`. The new merge line stands in `docs/DECISIONS.md`.
- An older record line had to change its form: this track's merge line of the last merge (0414e790) and a merge line of track TS9C both
  name main's 5d1f92e1 as a parent, and `frozen.mjs` allows a hash to be a parent once. Ours is a change record now, as other tracks did
  before; its review is `T20Dmergemain.review.md`, which read that merge. That report was written before the line took this form.
- `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`, `docs/BUILD_REPORT.md`, `autobuild/FINDINGS.md`: both
  sides, main's first.
- `autobuild/kpi.json`: main's readings and this track's `KP4`; K1 and K2 measured again. This track's K3, K4, K5 and K6 readings are only
  in `docs/KPI_LOG.md` and `docs/BUILD_REPORT.md`.
- `docs/acceptance/suites.json`: main's file whole (CHAIN.md, rule 8). It holds `kpi:k1` and `kpi:k2` as stopped at their time limits, so
  the row `kpi:k1` of `docs/BUILD_REPORT.md` says `fail` again, with this track's complete run beside it.
- `contract.test.ts`: main's list of keys with `portal.links`. `tenant-tables.test.ts`: 75 `keep` (72 before, main's two of TAS5, ours),
  70 beside the feed and the payments, 65 `restore`.

`pnpm install` and `pnpm api:openapi` changed nothing beyond the merge.

## Migration 2001

Not renumbered. Main's 2100 was already in the last merge. The migrator applies every file that is not recorded, whatever its number. Tried on
two scratch databases (dropped again): all files but 2001 (269, the last tenant file 4640), then the full folder: only
`2001_portal_links.sql` was applied, a third run applied nothing, and the table is the same as in `erp_dev`.

## What main broke or widened without a conflict

No product code needed a repair. Read by diff from 5067f0a71 to 13d894911:

- **Regions (TS7B).** The portal's host stage asks `refusedHere` before anything of the tenant is read, a link request included, and a
  refused database (`WrongRegionError`) is `NOT_FOUND` in the portal. §5.9 needs no change ("the tenant is served"). Main had no case with a
  link: added in `links.test.ts` ("a link of a tenant another region serves is answered as an unknown host, before its row is read"). It
  passed at once; it was not tried with the guard taken out.
- **Reports on stored totals (TS9C).** A store may now answer from stored totals on the reporting copy too. The stores of links and of the
  portal pass no `rollups` and use no reporting handle, so nothing changes for them.
- **Shared screens (TAS5).** Two `keep` tables, member procedures, no entry in the portal's contract; no block got a setting.
- **Configuration.** Published template documents are parsed once and shared (`keepParsed`). `packages/config/src/resolve.ts` is unchanged by main.
- **Unchanged by main:** `packages/permissions/src`, the rate limits, `left-roles.ts`, `portalLinks.ts` of the assistant, `tenant-restore.ts`.
- **Invitations** (`auth/instance.ts`): main wrapped the check before acceptance to note a lost database; the path that ends links stays.
- **Export, deletion:** `portal_links` stays in the export without `token_hash`; the new list of kept tables does not name it.

## Changes of permissions, tenant isolation or sign-in code

By this merge's own hand: comments only (the clause number) in `packages/config/src/link-config.ts`, `packages/config/src/server/portal-link.ts`,
`packages/server/src/portal/link.ts`, `packages/server/src/portal/rpc.ts`, `packages/server/src/procedures/portal-links.ts`,
`packages/api-contract/src/contract/portal-links.ts`. Joined by git without a conflict and holding code of both sides:
`packages/server/src/portal/app.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/src/schema/tenant.ts`,
`packages/server-admin/src/lifecycle/export-columns.ts`, `packages/config/src/features.ts`, `packages/server/src/procedures/index.ts`.
No independent reviewer has seen this merge; no `T20Dmergemain2.review.md` was written, and no record line asks for one.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the last code. `frozen.mjs --reviewed`: ok, 54
  files. `e2e-gate.mjs --reviewed`: ok. `report.mjs --extras`: ok (red after the merge on the row `kpi:k1`, repaired).
- `pnpm db:setup`, `pnpm db:migrate`: exit 0.
- `pnpm vitest run`, exit 0 each: permissions and api-contract 64 files, 21,525 tests; config and `link-config` of blocks 82, 1,898; db 211,
  4,983; server isolation*, billing-stage and portal 119, 5,216; server procedures 97, 1,546; server-admin lifecycle and restore 49, 676;
  server billing, scim, sso, regions, limits, assistant, share, auth, records/test/owner and `k1.test.ts` 171, 4,127; i18n, server
  request-path, domains, handoff, export, webhooks, tools/checks and tools/regions 59, 1,219.
- `pnpm kpi:k1 --gate`: exit 0, 211 s, 0 leaks in 4,678 cases; tables 158 of 158, procedures 359 of 359, jobs 79 of 79.
- `pnpm kpi:k2 --gate`: exit 0, 67 s, 26,275 of 26,275.

## Not verified

- Not run: full `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, K3 to K7 on the joined tree. GitHub's run on the pull request has to show the first two.
- Test files main changed outside the folders above were not run.
- A real second region, a real reporting copy, a deployed portal: none exists here; the region case sets `APP_REGION` in one process.
- Findings T20D-F2 to F6 and F8 stand as written.

# Second merge (main 18e051dd6d and 79c123d8e2)

30 December 2026. 504068b941 merges 18e051dd6d (pull request 234: Google Sheets, Google Contacts and Outlook contacts as import
sources). While its checks ran, main moved to 79c123d8e2 (pull request 292, keeper's repairs 16); 7c786c5aba merges that one too.

## Conflicts

- First merge, six files. `autobuild/FINDINGS.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`: both sides
  had added at the same place; both kept, main's first. Compared by line with both parents: nothing is missing but lines the other side
  itself had changed. `packages/api-contract/test/contract.test.ts`: main's title of the list of feature keys, with `portal.links` in it.
- Second merge: none (ten files: tests, test tools, `vitest.config.ts`).
- Main changed no frozen contract, no file of `docs/acceptance` and not `autobuild/kpi.json`: `pnpm contract:record` had nothing to record, no record line is
  due, and this track's readings of 30 December stay. `pnpm install --frozen-lockfile`, `pnpm api:openapi` and `findings.mjs --report --write` changed nothing.
- Added: finding T20D-F9, and its number in the list of open findings in `docs/BUILD_REPORT.md`.

## Does anything main brought reach a public link

By reading the diff 13d894911..79c123d8e2. Main changed no file in `packages/server/src/portal`, `packages/permissions`, `packages/db`, `packages/blocks`,
`packages/api-contract/src`, nor `packages/config/src/portal.ts` or `packages/config/src/server/portal-link.ts`.

- **Feature keys: no.** Three new ones, `intake.google_sheets`, `intake.google_contacts`, `intake.microsoft_contacts`
  (`packages/config/src/feature-keys.ts:117` to 119). `portalFeaturesOf` passes only `core` and keys that start with `portal` (`packages/config/src/portal.ts:59` to 62),
  `portalConfigFeatures` adds only `views.core` (line 69), and a link's configuration is resolved with that (`packages/config/src/server/portal-link.ts:463`).
  A link's request asks for `portal.links` and the procedure's own key (`packages/server/src/portal/rpc.ts:90` and 91).
- **Procedures: no.** None new, for members or for the portal; the OpenAPI file is unchanged.
- **Block settings: no.** No block changed.
- **Tenant tables: no.** No migration and no table.
- **Connectors: no.** `packages/server/src/connectors/call.ts` cleans secrets from answers in another way, for every connector. No file of the portal
  names a connector or an import source. The new `import_*` operations are only for the source `import`
  (`packages/server/src/connectors/types/google.ts:136`, `packages/server/src/connectors/types/microsoft.ts:267`).

## Commands

All on 7c786c5aba; the first six also ran on the first merge before its commit, with the same results.

| Command | Exit | Result |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck` | 0 | 36 s |
| `node tools/verify.mjs --only lint` | 0 | 18 s |
| `node tools/verify.mjs --only check` | 0 | 85 s |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0 exceptions |
| `node tools/checks/report.mjs --extras` | 0 | ok |
| `node tools/checks/findings.mjs --report` | 0 | ok |
| `vitest run`: api-contract, config without the files below, i18n, `tools/checks/test`, `tools/accept/test`, `count.test.ts`, `vitest-projects.test.ts` | 0 | 92 files, 2,588 tests |

The tests ran with a scratch copy of `vitest.config.ts` that is not in the repository: without the global setup, because that one migrates and prunes the
shared test databases, and with the database addresses on a closed port.

## Not verified

- **Test files of config that need a database**, for GitHub's run: all of `packages/config/test/server`, and in `packages/config/test`
  `contract/lifecycle`, `integration/crm-roles`, `limits`, `loader/loader`, `loader/theme`, `tag-expansion-cache`, `tag-rules`, `typed-tables`. On the first merge these eight
  were tried without a database: 68 tests passed, 4 failed and 45 were skipped, every error a refused connection.
- Not run: the portal and link tests of `packages/server`, the new connector and import tests, server-admin, full `pnpm verify`, `test:e2e`, `test:a11y`, any KPI.
  The readings of 30 December are of the tree before these two merges.
- `docs/BUILD_REPORT.md`, "Final build, track T20D", still says `kpi.json` and `docs/acceptance/` hold main's readings for K3 to K6. Since c8338695f4 they hold this
  track's of 30 December. Left as written.
- T20D-F9 is written down as it was handed over; it was not reproduced here.
