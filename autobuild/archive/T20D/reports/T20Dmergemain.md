STATUS: DONE

# T20D: merge of main 5067f0a71 (29 December 2026)

Merge commit 549c63100 (parents 0767ec9ae and 5067f0a71), repairs d9000c3bc, this report after them. An independent review is due
(`autobuild/reports/T20Dmergemain.review.md`, named by the CONTRACT line of permissions.md §5.8); none has seen this work.
`autobuild/state.json` had an uncommitted change of the session (the watchdog id) before the merge; it is untouched and in no commit.

## Conflicts

- `autobuild/kpi.json`: main's readings and this track's `KP4`. K1, K5 and K6 of this track (3994 cases; 6.62 s; 323.38 kB) are out.
- `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`: both sides, main's first.
- `docs/contracts/permissions.md`: both added §5.7. Main's ("The assistant") keeps it, "Public links" is **§5.8**; every reference in
  code, tests, design and threat model follows. A merge record line and a record line are in `docs/DECISIONS.md`.
- `tools/contract-frozen.json`: `pnpm contract:record`.
- `contract.test.ts`: the tables of parts 14, 15 and 20, main's list of keys with `portal.links`. `fair-use.test.ts`: 22 keys.
  `tenant-tables.test.ts`: 73 `keep` (68 beside the feed and the payments), 65 `restore`. `billing-stage/matrix.test.ts`: the reads
  of both. `isolation/portal.test.ts`: 15 member procedures. `limits.ts` and `quota.test.ts`: the count of live links with main's
  `billedBeyond`.
- `pnpm-lock.yaml`, `docs/acceptance/suites.json`, `openapi/v1.json`: as main has them; `pnpm install` and `pnpm api:openapi` changed
  nothing.

Renumbered migrations: none. Main has no tenant migration 20NN but 2000; `2001_portal_links.sql` stays.

## What main broke without a conflict, and what it asks for

1. **A wider link (would have been a leak).** Main gave a branch of a link rule an `action` (`update`: only through a record the holder
   may update). `restrictRecord` rebuilt each branch from field and condition and dropped the action, so a link would have shown rows its
   role does not. It now keeps the action and refuses a rule with an unknown one. `closeUnreachable` drops a branch that asks for
   `update`: a link updates nothing.
2. **The creator.** Main judges with `applied` whether somebody covers a role (a condition on a field hidden from them is not covered).
   `creatorCoversLinkRole` does so now, when a link is made and on each request.
3. `portal.linkMaxDays` 0 allows no new link (main's one rule of a limit); it gave 90 days before.
4. Rows for the assistant: `portalLinks.create`, `.options`, `.revoke` are `never`; `.list` is `read` with grounds `overflow`.
5. `KEYS` of `feature-keys.ts`: `portal.links`.
6. A link's configuration leaves out `autoNumber.at` and the setting `convertMoney` (board, chart, figure, list).
7. The export of a workspace: the columns of `portal_links`, without `token_hash`.
8. `limits-zero.test.ts` (migration 0646): the three rates of links and `portal.linkMaxDays` are newer than it, their 0 stays.

Items 1 and 2 have tests that fail without the repair (tried: 4 red). The restore manifest class (`keep`) and the K1 row stood already.

## Looked at and unchanged

- Removal of members: main has no new path that takes a membership or roles away, but the restore below. `clearLeftRoles`, `giveRoles`
  of single sign-on, SCIM and the accepted invitation still end the links; main's seat rules only wrap the writing of a membership.
- Rate limits: a limit of 0 refuses every link request with 429. Links count by `clientIp`, as main's open routes do; main's sign-in
  counts by the stricter `countedAddress`.
- Portal: main changed the sign-in and the answer for a busy tenant (`busySeconds`), nothing on the path of a link.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the last code. `node tools/checks/frozen.mjs`: ok, 54 files.
- `pnpm db:setup`, `pnpm db:migrate`: exit 0.
- `pnpm test` of packages/server: portal, procedures, limits, scim, sso, auth, billing-stage, billing, assistant, network: exit 0, 269
  files, 5,424 tests (before the last test and list changes).
- `pnpm test` of permissions, config, db, api-contract, blocks, i18n, server isolation and export, server-admin lifecycle and restore,
  k1.test.ts: exit 1, 34,717 passed, 7 failed: items 6 and 8, and a wrong value in a new test. All repaired, and run again below.
- After the repairs: config, permissions, api-contract, `link-config`, `limits-zero`, the two table tests of db: exit 0, 150 files,
  23,435 tests. Server portal, the portal files of procedures, domains, request-path, webhooks and tools/checks: exit 0, 90 files,
  1,678 tests.
- Not run: full `pnpm verify`, `pnpm test:e2e`, any `kpi:*`.

## Findings

Finding: T20D-F5 stands. Main rewrote the restore by staff (`packages/server-admin/src/auth/tenant-restore.ts`, `restore/access.ts`); it
still removes and gives back members without ending links, and gives `user_roles` back with the snapshot.
Finding: T20D-F6: packages/server-admin/src/restore/roles.ts (low): `boundTo` and `boundIds` tell the staff what is bound to a role that a
restore gives back otherwise (API keys, portal users, webhook endpoints), but not its public links, which the restore keeps too. The role
itself is listed. Not repaired: the file is main's and not this track's.
Finding: T20D-F7: `node tools/checks/report.mjs --extras` is red on one row, `test:e2e` in `docs/BUILD_REPORT.md`; both files are main's.

## Where an independent reviewer must look

- Permissions: `packages/permissions/src/portal.ts` (`branchesOf`, `branchLike`, `linkedRule`, `tiedRule`) against main's
  `policy.ts`, `delegation.ts`, `rule-compare.ts` and `packages/records/src/store/condition.ts`.
- `packages/config/src/server/portal-link.ts` (`closeUnreachable`, `creatorCoversLinkRole`), `packages/config/src/link-config.ts`,
  `packages/server/src/procedures/portal-links.ts` (`publishedNow`), `docs/contracts/permissions.md` §5.8.
- Sign-in and membership, merged by git: `packages/server/src/sso/membership.ts` (`giveRoles` beside main's seats),
  `packages/server/src/auth/instance.ts`, `packages/server/src/procedures/members.ts`, `packages/server/src/scim/provision.ts`.
- Tenant isolation: `packages/server/test/isolation/portal.test.ts` and `world.ts`; `packages/db/src/tenant-tables.ts`;
  `packages/server-admin/src/lifecycle/export-columns.ts` (what of a link reaches the customer).
- The assistant: `packages/server/src/assistant/rules/portalLinks.ts` (`list` shows everybody's links to who holds `manageMembers`).
