# Independent review: second merge of `main` into `claude/final-build-t01a`

Reviewed: merge commit `eae7e00` (parents `9e0a7bc` T01A, `41a52e0` main; merge base `b544253`)
and the repair commits `05c7c68`, `cc98bd0`, `fe628b7`, `234d001`, `e128ec7`, `b2f5fd5`. The
reviewer did not make the merge and did not see the work. Date: 2026-12-09. Model of the review:
Fable 5.2 (`claude-fable-5-2`).

## Verdict

The merge keeps both sides in the files of sign-in, tenant isolation and permissions. Nothing of
T01A's read-only stage, of `main`'s grant list or of either side's isolation cases was dropped or
weakened, and no procedure is classified `read` that changes data. One browser-test edit of the
repairs was wider than it had to be and was put back (finding 1). No defect in product code.

## Findings

1. **Repaired (a browser test's allow-list, `234d001`).** `e2e/rtl.spec.ts`, "the admin tenants
   page in the test language", lets the names and subdomains of the listed tenants stand
   unwrapped. The repair raised that list from the first 20 tenants to the first 50, with the
   reason "50 to a page ... it was 20, fewer than the page shows". The page shows 20
   (`PAGE_SIZE` of `apps/admin/src/api.ts`; 50 is `DEFAULT_LIMIT` of `tenants.list` when no
   `limit` is given, which the page never does). So the test also let the names of up to 30
   tenants stand that are not on the page. Put back to `limit: 20` with a comment that names
   the page size; the other half of that repair (wait for the first row, not for `acme`) is right
   and stays. Shown in a full run: 23 tenants existed when the test ran (`acme`, `globex` and
   `gallery` on the second page of 20) and it passed; `pnpm test:e2e` 164 passed. A new line in
   `docs/DECISIONS.md` corrects the record. There is no test "that fails without it": the change
   makes a test stricter, and the proof is that the suite still passes.
2. **No defect: the read-only stage.** `stageRefusal` is T01A's, unchanged by the merge (only an
   import line conflicted in `rpc.ts`). All 51 procedures of the contract set `effect`. `main`'s
   new ones: `connections.types`, `connections.list`, `connections.calls` are `read`, and their
   handlers and store functions (`connectorTypes`, `listConnections`, `listCalls`) only read;
   `connections.create`, `update`, `remove`, `test` (it calls out and writes `recordTest`) and
   `builder.themeUpload` (it stores a file) are `change`. `builder.draftGet` and
   `builder.versions` stay `read` and `main`'s new `draftWithLayers` only reads. The other
   handlers `main` changed (`branding.get`, `me.get`) gained no write. `matrix.test.ts` calls
   every tenant-host procedure in each of the four stages from the contract itself, so the new
   ones are in it; its pinned list of reads grew by exactly the three reads above. Shown by
   changing the code: `connections.test` as `read` and `builder.themeUpload` without `effect`
   fail "every procedure of the contract sets an explicit effect" and "classifies the procedures
   the design names" (then restored).
3. **No defect: grant list and `effect` together.** `ProcedureMeta` has both fields; the builder
   procedures carry `main`'s grants (`reader`, `editor`, `publisher`, `themer`) and T01A's
   effects. `holdsAnyGrant` passes a single key (every T01A procedure: `staffAccess.list`
   `manageMembers`, `domains.*` `customize`) and a list alike; an empty list refuses. `customize`
   implies the five `config.*` keys, never the other way, so a role with only a `config.*` grant
   reaches no T01A procedure. The stage is decided before the grant, from `lockExempt` and
   `effect` only. `ctx.grants` (published grants) is set in both places a context is built
   (`rpc.ts`, the staff context of `server-admin`) and filled by `withAccess`.
4. **No defect: the read-only display (`05c7c68`).** `readOnlyView` already turned every key of
   `config.grants` off; only the test changed, from the two old keys to all seven of
   `GRANT_KEYS`, for the admin all `true` before and all `false` in `restricted`. That is
   stricter than before.
5. **No defect: isolation world and inputs.** `world.ts`, `isolation-inputs/types.ts` and
   `tenant-rows.ts` are the union: the staff access row and the `http` connection with a secret
   are both built, both in `TenantIds` and in `ownIds`; `tenant-rows.ts` has `staff_access` and
   `main`'s four new tables. `client-role.extras.json` is the union; the `tenant.search_index`
   line the resolution removed was `main`'s duplicate of a line still in the file. K1 counts 22
   of 22 tenant tables, 51 of 51 procedures, 5 of 5 jobs. `main`'s four migrations protect their
   tables with `tenant_fn.protect` and touch nothing of schema `auth`.
6. **No defect: the other browser-test edits.** `e128ec7`, board: the count of 3 is now of the
   columns with a status (`data-column-id` not empty), and each of `draft`, `open`, `closed` must
   exist once. The column it leaves out is the board's own "No value" column (`NO_VALUE = ''` in
   `packages/blocks/src/blocks/board/model.ts`), which appears when an item without a status is
   on the page; `e2e/blocks-actions.spec.ts` leaves such an item. A fourth column with any other
   id still fails. `e128ec7`, support: the mail count is taken before the session starts and the
   wait is 30 s; the test still asks for exactly one mail with that subject after the count, and
   for the three checks of its text. Counting earlier can only catch more. `cc98bd0`: host
   constants to `tenantHost()`, no assertion touched. `234d001`: see finding 1.

## What was checked

**Method.** `git merge-tree --write-tree eae7e00^1 eae7e00^2` rebuilds the automatic merge: 23
files had conflicts and the merge commit differs from that tree in exactly those 23, so nothing
was changed outside a conflict. Each resolution was read (`git diff <tree> eae7e00`), then the
merged files as a whole, then each repair commit.

- `packages/server/src/middleware/rpc.ts`: both import lists joined; `stageRefusal`,
  `holdsAnyGrant`, the error reporter and `grants: noGrants()` all present. Order of the path:
  scope, session, tenant state, stage, feature, access, grant.
- `packages/server/src/middleware/context.ts`: `BillingStage` (T01A) and `GRANT_KEYS`, `Grants`
  (main) both imported; `TenantState` and `grants` both in the context.
- `packages/api-contract/src/meta.ts`, `contract/builder.ts`, `contract/index.ts`: see findings
  2 and 3; `staffAccess` and `connections` are both in the contract and in
  `packages/server/src/procedures/index.ts`.
- Files both sides changed without a conflict (46 in all): `packages/server/src/context.ts` is
  `main`'s alone; `procedures/me.ts` reports the published grants beside T01A's stage and dates;
  `provision.ts`, `app.ts`, `testing.ts`, `apps/client/src/api.ts` hold both sides.
- The frozen contract: no contract file was changed by both sides in this merge; the manifest
  takes each side's hashes for its own files. `node tools/checks/frozen.mjs --reviewed` and
  `node tools/checks/e2e-gate.mjs --reviewed` pass.
- The egress gate of `main` refuses `TENANT_DOMAIN` (T01A's workspace domain) beside
  `APP_DOMAIN` (`packages/egress/src/request.ts`), so a connection cannot name a workspace
  address.
- Rule 8: `test:e2e` and `test:a11y` were run after the merge and the floors raised (164, 27);
  T01A's suites have entries of 9 December.

## Left as it is (for the chain session)

- The record line of `234d001` in `docs/DECISIONS.md` also says "more than 50 tenants exist
  before it runs"; in a full run it is 23. The line is left as written; the new line below it
  gives the right numbers.
- In the read-only stage the shell still shows the links to the builder, the members and the
  connections (they follow `me.get`, which reports the published grants on both sides); a change
  made there is refused by the server with `TENANT_READ_ONLY`. It was so on T01A before the merge
  for members and domains; `main`'s connections page joined it. Display only.
- `docs/DECISIONS.md` has the heading "Final build, track T01B" twice (older than this merge).

## Commands

- `git show --cc eae7e00`, `git merge-tree --write-tree eae7e00^1 eae7e00^2`,
  `git diff <tree> eae7e00`, `git show 05c7c68 cc98bd0 fe628b7 234d001 e128ec7 b2f5fd5`
- A script that prints path, scope, feature, effect, lock exemption and grant of every procedure
  of the contract (51 lines; not kept)
- `pnpm verify` before any change: exit 0 (496 test files passed, 10 skipped; 20,828 tests)
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` before any change: exit 0 each
- `pnpm vitest run packages/server/test/billing-stage/matrix.test.ts` with two effects changed
  (2 failed), then restored
- `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`: ok
- `pnpm accept:run --only test:e2e --strict` with the repair: pass, 164 passed (20.9 min);
  `node tools/accept/run.mjs --floor`: ok
- After the changes: `pnpm verify`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` (results below)

## Files changed by this review

- `e2e/rtl.spec.ts`: `limit: 20` and the comment
- `docs/DECISIONS.md`: one T01A line
- `docs/acceptance/suites.json`: the entry of `test:e2e` (the run above)
- this report

## Results after the changes

- `pnpm verify`: exit 0 (496 test files passed, 10 skipped; 20,828 tests passed, 19 skipped).
- `pnpm kpi:k1 --gate`: exit 0. K1: 0 leaks (783 cases, 0 failed; tenant tables covered 22 of 22;
  tenant procedures covered 51 of 51; tenant jobs covered 5 of 5).
- `pnpm kpi:k2 --gate`: exit 0. K2: 100% (6627 of 6627 matrix cases pass, 0 fail; frozen matrix
  737, preview matrix 5890).
- `pnpm test:e2e` (through `pnpm accept:run --only test:e2e --strict`): 164 passed, 0 failed; the
  floor stays 164.
- `autobuild/kpi.json` and `docs/KPI_LOG.md` did not change: the readings are those of `b2f5fd5`.
- No server was left running (ports 3000, 3001, 3100, 3101 free after the browser run).
