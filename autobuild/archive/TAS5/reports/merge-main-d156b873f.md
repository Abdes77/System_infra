# Merge of origin/main d156b873f into claude/final-build-tas5

886 commits of main (TAS10 screens of blocks, TAS9, T09A API keys, T12E company sign-on, T09E webhooks, TKNW2, T21C, TWS7, TSCH2, T14F, T14N, T15P, TSI0, the
TIMP tracks, repairs), 26 of this branch, 18 files in conflict. No frozen contract record was needed. `pnpm-lock.yaml` is main's; `pnpm install` changed nothing in it.

## The conflicts

| File | Resolved |
|---|---|
| `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts` | one group `screens: { ...screens, ...sharedScreens }` (main's `check`, our `sharedList` and `sharedRevoke`), at the place main gives it |
| `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` | both sides, main's keys first, `assistant.share` last; 82 keys |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | both lists of keys a test plan leaves out |
| `packages/server/test/billing-stage/matrix.test.ts` | both lists of reading procedures |
| `packages/server/src/jobs/index.ts` | main's three jobs and our `screens.share.expire` |
| `packages/server/test/isolation/world.ts` | both sides |
| `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/client-role.extras.json` | both sides, main's first |
| `packages/db/test/tenant-tables.test.ts` | both sides; counted from the merged `TENANT_TABLES`: 125 tables, 56 restore, 61 keep (59 without the two of the change feed), 2 counter, 3 transient, 3 guard |
| `packages/blocks/src/blocks/text/markdown.ts` | main's reader, with the caller's own rule for links (`follow`, TWS7) and the linear block expressions, is now the whole of `packages/config/src/markdown.ts`, byte for byte; the block's file passes its names on from `@erp/config`. `test/text/markdown.test.ts`, `standard.test.ts` and `packages/site/test/imports.test.ts` are main's and pass |
| `autobuild/kpi.json` | main's readings; then K1 as measured on the merged code |
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines first, this branch's at the end |

`autobuild/RULES.md` is main's. `plan.json`, `state.json`, `steps/**`, `ab.mjs`, `ORCHESTRATOR.md`, `PLANNING.md`: not edited (main did not change the last three).

## The silent ones

1. **API keys (T09A).** A key calls only procedures marked `publicApi`, under `/api/v1`. `screens.sharedList` and `sharedRevoke` do not have the mark and do not get it: they are of one person ("my shares"), a key has a role and no person, and the list
   holds addresses. Main treats `print.*` and `reports.export` the same way. Their handlers read `tenantContext`, which throws for a key. Main's own tests walk the whole contract and so cover both (`api-keys/attacks.test.ts`: 404 under `/api/v1`, 401 under `/api/rpc`;
   `api-keys/access.test.ts`: no private handler answers a key's context).
2. **Company sign-on (T12E)** changes how a member signs in, not what a member is: a membership is still a row of `auth.member`. The directory takes a person out by deleting that row (`removeOrganizationMember`), so `isMember`, `tenantMember` and `tenantMemberByEmail` are
   right as they are: a link of somebody taken out opens for nobody, the send job ends with `member_missing`. Made a member again, their links open again for what is left of the 90 days.
3. **"Never trust an e-mail address"** (order 198): `tenantMemberByEmail` tells only whether an address counts as `member` or `external` for the limit and the wording of the mail that goes to this very address. Nobody gets access by it, and no request reaches it.
4. **Screens of TAS10** pass texts the database refuses: a zero character or half of a surrogate pair is accepted by `checkScreen` and refused by `jsonb` (tried). Nothing stores a screen yet but the tests; `screens.share` (TAS5S10r) has to refuse it.
5. Checked, nothing to change: `calendarBusy` (no test of ours calls those procedures), `afterAnswer()` (no mail of the sign-in is ours), fakes (ours stub `fetch` and give it back), webhooks (they send only the topics defined as events; `screen.share*` is none), the lists of limits,
   field types and connection uses (we add none), `print/load.ts` (names of legal entities now in copies too), `bodyDetail` of notifications, the sixth work queue, the network allow-list.

The rule on screens changed on main (rule 16, order 79 of 23 December: a feature's screens are built with it, no new row in `autobuild/UI_DEFERRED.md`). No step of this track builds one; see `autobuild/SPEC.md`.

## Commands

| Command | Exit | Counts |
|---|---|---|
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test` | 0 | 15 migrations applied to each |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | 0 / 0 / 0 | 38 checks, 200 fixtures |
| `pnpm test packages/server/test/share packages/server/test/assistant packages/server/test/print packages/server/test/email` | 0 | 1,076 passed, 1 skipped |
| `pnpm test packages/db/test packages/config/test packages/blocks/test packages/print/test packages/api-contract/test` | 0 | 6,727 passed |
| `pnpm test packages/site/test` with the block's tests of Markdown | 0 | 1,377 passed |
| `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts` | 0 | 2 passed, 93 s; `TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0` |
| `pnpm kpi:k1 --gate` | 0 | `K1: 0 leaks (3392 cases, 0 failed; tenant tables covered 125 of 125; tenant procedures covered 295 of 295; tenant jobs covered 66 of 66)`; 310 s by the clock, over the 240 s of its suite in `tools/accept/suites.json`, whose limit is not raised |
| `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, on the merge commit | 0 / 0 | 53 frozen files, 0 exceptions |
| `pnpm verify`, first run | **1** | 84,171 passed, 1 failed, 62 skipped; 2,822 s |
| `pnpm test tools/db/prune-test-tenants.test.ts`, alone, more than 5 minutes later | 0 | 41 passed in 38 s |
| `pnpm verify`, second run, same code | 0 | 84,172 passed, 62 skipped (84,234); 2,132 files passed, 33 skipped; 2,698 s |

**The one failure of the first run** is the known one: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", ended by its own limit of 120 s; its time grows with the test tenants earlier runs left. File and limit are unchanged.

`frozen --reviewed` looks the merge records up in git: it needs the whole history (`git fetch --unshallow origin`, done here) and is red while the merge is not committed.
