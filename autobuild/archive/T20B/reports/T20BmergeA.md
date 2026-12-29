STATUS: DONE

Merge of origin/main b97228fce into claude/final-build-t20b, between T20BS07 and T20BS08. Merge commit 41d03b036fa2655e6b0dfcade3c40b55c2b22263 (parents e84b0dff7 and b97228fce). Not pushed. `autobuild/state.json` keeps its uncommitted change and is not in the merge.

## Proof

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each; `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`.
- Tests of packages/config, permissions, api-contract, builder, of packages/server/test/{isolation,permissions,procedures,files,network,portal,workflows} and `apps/client/test/members-roles.test.tsx`: 348 files, 23250 passed, 2 skipped, 0 failed.
- `pnpm test:contract` (the whole suite on this repository): 74868 passed, 1 failed, 1909.88 s. The one failure is F11 below, caused by the merge and repaired before the merge commit; that file and the rule's test then passed alone, and the full verify below ran both.
- `pnpm kpi:k2 --gate`: 100 %, 20921 of 20921, exit 0. K2 seconds: 88 of 100.
- `pnpm kpi:k1 --gate`: 0 leaks, 2844 cases, tables 105 of 105, procedures 257 of 257, jobs 54 of 54, exit 0. K1 seconds: 256, over the suite's 240 (F12).
- One full verify on the committed code, label T20BS07, run 17: 1804 files, 74869 tests passed, 0 failed.

Verify: exit 0 in 2044 s

## Conflicts

1. `packages/config/src/resolve.ts`: main builds the pages after the record types and cuts what names a hidden field (§5.9, TS10A), and adds data sources (T09F); this track has the audience. The result has main's order and `pagesFor`, which now takes the audience and asks `showsTo`; `trimBlocks`, `hiddenIn`, `hiddenInPreview` are main's. `pagesAsStored` (the print path) uses the same audience.
2. `packages/config/src/server/loader.ts`: only the import lines clashed. The audience is still in `resolvedKey` and in the key of `heldRolesOf`; main's `copyStoredPages` stands in `keepResolved`, which a portal result passes too.
3. `packages/config/src/index.ts`, `src/server/index.ts`: both export lists and comments.
4. `docs/contracts/configuration.md`: merged word by word, both sides' changes compared again with each parent. Both sides made a §5.12: main's "Data sources" keeps the number, this track's "The portal audience" is §5.13; references in the contract, the code and the tests follow. Added to §5.13: `dataSources` is absent.
5. `packages/server/src/procedures/files.ts`: main moved the checks of start and complete to `files/complete.ts`, this track moved info and download to `files/held.ts`. Both stand. Main did not change the bodies of info and download, nor `mapped`, so nothing had to be carried into `held.ts` or `store-errors.ts`.
6. `packages/server/test/isolation/world.ts`: both imports and both ids. Main's new seeds (fake Graph API, WhatsApp and widget channels, scheduled import, AI conversations) now run in this track's two tenant builds at once; read for shared state: the fake is started once behind one promise, its ids are random per call, all rows are per tenant.
7. `docs/DECISIONS.md`: main's text, then the section of T20B, last in the file, because a record line must follow the lines it names and steps append to that section.
8. `tools/contract-frozen.json`: `pnpm contract:record`; merge lines for `permissions.md` and `tenancy.md`. `records.md` is main's.
9. `autobuild/kpi.json`: main's readings, K1 and K2 measured again here. `pnpm-lock.yaml`: `pnpm install`, nothing to change. `pnpm db:setup`, `pnpm db:migrate`: 22 files on the local database. `pnpm api:openapi`: written.

## Silent problems found

- Main's rule for data sources ("without `roles`: for everyone") would have given a portal user the name, params and columns of a member's data source wherever `resolveConfig` is asked with `datasources.core` and the audience `portal`. `loadPortalAccess` leaves that feature out, so no answer of the portal showed it. Closed in `resolveConfig` itself, test in `portal-resolve.test.ts`.
- The golden file of T20BS01 held results from before main's §5.9 and §5.12, so 20 of its cases failed. Written again by main's own code in a separate copy of b97228fce, not by the merged code. Compared case by case with the old file: only `pages` (300 results) and `dataSources` (113 results) differ. The test then passed against main's copy and against the merged code.
- `packages/server/test/procedures/portal-users-roles.test.ts` made a staff member and did not remove it, which main's new rule asks for (F11).

## Access-related decisions

- No data source in the portal, also one whose `roles` name a portal role (no portal call gives its rows).
- §5.9 holds in the portal by the portal roles held; test added.
- Members: `dataSources.rows` judges with `heldRoleIds` of the member's resolved configuration, which has no portal role; a portal role id in `user_roles` opens no data source limited to it (test at `resolveConfig`, not through the API).
- Hosting gate (TS6A): portal create, update and remove write through `commitChange` and answer 503 `TENANT_MOVING`, writing nothing, in `read_only`, `incoming`, `restored` and `moved`; reads answer in `read_only` only. New case in `portal/writes.test.ts`. The load of the portal's access runs before the handler, so its refusal goes through the app's `onError`, which main made answer the same.
- Network list (T12F): this track adds no route and no member session; `network/harden.test.ts` and `network: 6` of the isolation suite pass unchanged, portal sessions stay exempt.
- Read for raw role ids in packages/server and packages/server-admin: `getUserRoleIds(`, `rolesOf(`, `roleIdsOf(`, `heldRoleIds`, `loadAccess(`, `resolveConfig(`, `covers(`. Main's new callers (data sources, scheduled imports through `recipientAccess`, provisioning, AI access digest) go through the members' audience or only add the admin role; none needed a change. Main added no role variable and no named action.
- Audit (T12GS06b): this track writes no audit row that counts records.

## Findings

Finding: T20B-F11: packages/server/test/support/staff-member.test.ts, every test file that makes one removes them at its end: main's new rule met `procedures/portal-users-roles.test.ts` of this track; repaired by adding `afterAll(removeSupportStaff)` there.
Finding: T20B-F12: kpi:k1, the suite's limit of 240 s in tools/accept/suites.json: `pnpm kpi:k1 --gate` took 256 s after the merge; main b97228fce alone took 297 s on this machine right after (2776 cases), a plain run of the merged suite 240 s. The growth comes from main; the limit is not raised. `t20b-checks.mjs within kpi:k1` in T20BS09 and T20BS09b and the K1 suite in T20BS10 can be red on time alone.
Finding: T20B-F13: kpi:k2, the suite's limit of 100 s: 88 s after the merge, 54 s in T20BS07; T20BS09 has 12 s left on this machine.

## Deviations

- `configuration.md` has a full record line, not a `merge of` line: the merged file says more than its two sides (§5.13, no data source). Its review is `autobuild/reports/T20BmergeA.review.md`, which the independent reviewer writes; until then `frozen.mjs --reviewed` names it. That command also names lines 3815 to 3819, older merges this shallow clone does not hold.
- SPEC.md, the plan and earlier lines of DECISIONS still say §5.12 for the portal audience; a DECISIONS line says so.

## What an independent reviewer must look at

1. `packages/config/src/resolve.ts`: `resolve`, `pagesFor`, the audience and the data sources; the preview as portal roles together with `hiddenInPreview`.
2. `packages/config/src/server/loader.ts` and `portal.ts`: the audience in both cache keys, `copyStoredPages` on a portal result.
3. `docs/contracts/configuration.md` §5.12, §5.13, §5.9, §8.3 against both parents.
4. The golden file: write it again from b97228fce and compare.
5. `packages/server/src/procedures/files.ts` with `files/complete.ts` and `files/held.ts`.
6. `packages/server/src/portal/{rpc,access,data}.ts`: hosting refusals inside and outside the handler.
7. `packages/server/test/isolation/world.ts`: main's seeds in the parallel build.
