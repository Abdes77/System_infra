# Handover: the keeper's repairs, batch 3 (tenant restore)

Branch `claude/keeper-repairs-3-c`. Ready; waits for its turn as a pull request (order 675).
The code and tests are those of a6534e0cb, which holds main fccd63fb6; the commits after it change
documents only. Accepted by the chain session at 546fdcce7. Details:
`autobuild/reports/keeper-repairs-3.md`; reviews: `autobuild/reports/keeper-repairs-3.review.md`;
decisions: `docs/DECISIONS.md`, KR3-1 to KR3-27.

## What it repairs

1. A restore, or its undo, let a record's version come back with other content, so an old save
   could overwrite a record its sender never saw. Restored rows now get a version above all earlier ones.
2. Events and invitations of a change that committed after the restore point were kept although the
   change was undone. The snapshot decides now, not the time a row was begun.
3. A save held up by the restore's swap ended as a 500. The client, portal and key APIs now answer
   429 `TENANT_BUSY`.
4. The preview names who does not come back for good (`access.membersGone`, order 452).
5. Finding C-4 of chain F (order 562, KR3-26): a role cut down since the point got its old rights
   back unseen. The preview lists each role that comes back otherwise
   (`access.roleDefinitionsChanged`, with its keys, portal users and webhook endpoints); the start
   needs `confirmAccessChanges`; the real run counts again.

## Checks at a6534e0cb, on databases built new

| Check | Result |
|---|---|
| `pnpm verify` | **exit 1**: 110,551 passed, 1 failed, 63 skipped; typecheck, lint and check passed |
| `pnpm kpi:k1 --gate` | exit 0; 0 leaks, 3,831 cases, 0 failed; tables 130 of 130, procedures 306 of 306, jobs 69 of 69 |
| the restore's own suites | exit 0; 22 files, 206 passed |
| `pnpm rehearse:tenant-restore` | exit 0; 20,000 records, swap 1,450 ms (limit 10,000 ms) |
| `pnpm rehearse:restore`; `frozen.mjs --reviewed`; `e2e-gate.mjs --reviewed` | exit 0 |
| Independent review | Closing 9: approved, no must and no should left |

No whole verify of this branch was green. The last two had one red each, a time limit in a test this
branch does not touch, and each green alone:

- `packages/server-admin/test/export-delete/export-delete.test.ts`, "archives the record table of
  the tenant's layout only": 5,009 ms of 5,000 at fbaf3fc4e; green at a6534e0cb. The chain session
  says it was split since in 77dcf59d1.
- `packages/ads-text/test/hardening.test.ts`, "letters of another script": 208 ms of 200 at
  a6534e0cb. It came with main fccd63fb6 (pull request 128, chain E). Green alone, 3 of 3 runs.

The chain session decided against a third run: GitHub's run at the pull request's turn counts.

## Open

- KR3-24: a record or import schedule made again under an id its caller chose begins at version 1.
  Red test: `autobuild/wip/restore-chosen-id.test.patch`.
- KR3-23: the staff app, SCIM, SSO, the OAuth callback and the plain routes still answer 500 for a
  save held up by the swap; that change is not written. The report's "Not repaired" says what a staff member sees.
- KR3-27: `applyTenantAccess` is missing from the list of transactions without the lock in
  `packages/server-admin/src/tenant-lock.ts`, and takes two tables in the other order than a deletion.
- For TWS5 and TWS11: the hook lines to change are in `autobuild/FINDINGS.md`, the entry of order 334.

## Deploy

No migration, nothing to run. A dry run made before the deploy is refused if a role differs: make a
new one.

## How to merge main at its turn

On 25 December main was f4948a84c (pull request 225); `git merge-tree` showed no conflict with it.

1. `git fetch origin main && git merge --no-edit origin/main`, then `pnpm install --frozen-lockfile`.
   Record files (`autobuild/FINDINGS.md`, `docs/DECISIONS.md`): keep both sides whole. Compare
   with main afterwards: no line of either side may be lost (order 250).
2. Look in what main brought for a new tenant table, a tenant migration or a writer of tenant rows.
   A new table with a `version` column needs a place in
   `packages/server-admin/src/restore/versions.ts`; a writer must go through `commitChange`.
3. `pg_ctlcluster 16 main start`, `pnpm db:setup`. Then, one after the other:
   `pnpm typecheck`, `pnpm lint`, `pnpm check`,
   `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`,
   `pnpm exec vitest run packages/server-admin/test/restore packages/server/test/isolation/tenant-restore.test.ts tools/tenant-restore`,
   `pnpm rehearse:restore`, `pnpm rehearse:tenant-restore`, `pnpm kpi:k1 --gate`.
   Run no other vitest process beside the restore's suites. A red K1 rewrites `autobuild/kpi.json`: put it back.
4. One push. The whole verify is GitHub's.
