# Merge of origin/main b0f3c081f into claude/final-build-tas5-f

Merge commit e87bddf13 (parents db3a1a20e, b0f3c081f). 870 commits of main since b069e2035 (T15K tax set-up, TIMPL1 learned import profiles, TUI17 inbox and meetings screens, T20C portal limits, TIMPU1 documents, the advertising
packages, the keeper's repairs). 14 files in conflict. `docs/contracts/permissions.md` was not changed by main, so clause 5.7 needs **no merge record line and no new independent review**; the hashes of configuration, records and tenancy are main's.
`pnpm-lock.yaml` is main's.

## The conflicts

| File | Resolved |
|---|---|
| `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` | main's new keys `advertising.text` and `finance.tax`, then `assistant.share` last, also in the test's title |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | both keys are left out of a test plan: `finance.tax` and `assistant.share` |
| `packages/server/test/billing-stage/matrix.test.ts` | main's finance reads, then `screens.sharedGet` and `screens.sharedList` |
| `packages/db/src/tenant-tables.ts`, `packages/db/test/client-role.extras.json` | both sides, main's first |
| `packages/db/test/tenant-tables.test.ts` | counted from the merged manifest: 67 `keep` (65 without the two of the change feed), 58 restore, 2 counter, 5 transient, 3 guard |
| `tools/contract-frozen.json` | main's three new hashes and ours of `permissions.md`; `pnpm contract:record` has nothing to record |
| `docs/OPEN_QUESTIONS.md` | both sides; the first sentence says **fifty-four**, counted in the merged list: main's 52, its own C41-1 that its sentence left out, and our C46-1 |
| `autobuild/kpi.json` | main's readings; then K1 as measured on the merged code |
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines first, this branch's at the end; no line of main is missing |

`ab.mjs`, `ORCHESTRATOR.md`, `PLANNING.md` and `RULES.md` are main's, byte for byte. `plan.json`, `state.json` and `steps/**` are this branch's, not edited.

## The silent ones

Nothing in this track's code had to change. Read against it:

1. **`share/open.ts` and `sharedRevoke`**: main changed nothing in `packages/server/src/{share,assistant,email,emails,print,jobs,auth}` that they call, and not the lock-exempt path.
2. **A save held up by the tenant's locks** (`isWriteHeldUp`): `screens.share` and `sharedRevoke` answer `TENANT_BUSY` (retry after 5 s) during the swap of a restore, no longer a 500.
3. **Digits of a currency** come from `@erp/money` and no longer from `Intl` (`packages/print/src/format.ts`). A copy uses `minorDigits` and `formatMoney`, so it follows by itself.
4. **Three new blocks** (`inboxLeads`, `inboxConversation`, `meetings`) are not in `SCREEN_BLOCKS`: no screen of the assistant can hold one, so none can be shared.
5. **Registers**: `packages/records/test/owner/callers.test.ts` names our two files already; the new `test/ai/model-callers.test.ts` needs none of ours (no share calls a model); `isolation/not-compared.test.ts` leaves out platform tables only.
   The new restore list `VERSIONED` is for tables with a column `version`; ours have none.
6. **Cursors of a time** of the record store carry microseconds now: a copy reads its pages in one run and stores no cursor. The cursor of `listShares` is our own and had microseconds already.
7. `pnpm api:openapi` changed nothing: the screens are not in the public API.

## What it changes for the open steps

- **S18, S28 (pages), S19 (form): somebody else may sign in in another tab.** The app's client drops all but `me` and the branding in that tick, asks active queries again, and the shell is keyed by the user. An answer to a mutation that is
  written into the cache goes through `ownCache(client)` of `@erp/runtime`, taken in `onMutate`, as `settings/device.tsx` and `settings/members.tsx` do now (S28: the row after the take back). "Asked exactly once at a visit" holds for one user.
- **S19, S28, F-TAS5-13**: both query clients now have `networkMode: 'always'` for mutations and drop waiting ones at a change of user. The finding is answered by main; the setting in the two steps is harmless and no longer needed. For **reads** it is still needed.
- **S18, S28**: `router.tsx`, `page-data-chunks.test.tsx`, `en.json`, `ar-XB.json` and `i18n/src/init.ts` have main's `/settings/scheduling` and the namespaces `inbox` and `meetings`; ours go after them.
- **S19**: `RuntimeDataProvider.tsx` was largely rewritten (`cache: OwnCache`); read it again before building on it.
- **S20**: `minPassed` is 199 (`test:e2e`) and 30 (`test:a11y`) before our tests, and the last readings are 1,961 s of 2,400 and 402 s of 566; the brief names the older 2,090 and 377 s. New models: `e2e/two-users.spec.ts`, `e2e/inbox.spec.ts`.
- **S27**: amounts through `minorDigits` and `formatMoney` only, never digits from `Intl`.
- **S12r, S13r**: K1 runs with one worker more than the CPUs now and took 226 s here, under its 240 s; the line in `RUN.md` about 310 s is old.
- S14r, S16r, S17r, S21 to S26: nothing.

## Commands

| Command | Exit | Counts |
|---|---|---|
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test` (in this order) | 0 | 8 migration files applied on each target |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | 0 / 0 / 0 | |
| `pnpm test packages/server/test/{share,assistant,print,email,notifications,billing-stage,api-keys}` | 0 | 1,707 passed, 2 skipped |
| `pnpm test packages/db/test` | 0 | 4,174 passed |
| `pnpm test packages/{config,blocks,print,api-contract,site}/test` | 0 | 4,809 passed |
| `pnpm test packages/records/test/{owner,contract} packages/server/test/{jobs,background,sso,totals,reports} packages/server-admin/test/{lifecycle,restore,export-delete,jobs.test.ts} packages/i18n packages/runtime/test` | **1** | 4,486 passed, 1 failed (below), 5 skipped |
| the same, again | 0 | 4,487 passed, 5 skipped |
| `pnpm kpi:k1 --gate`, alone | 0 | `K1: 0 leaks (3984 cases, 0 failed; tenant tables covered 135 of 135; tenant procedures covered 320 of 320; tenant jobs covered 70 of 70)`, 226 s by the clock |
| `pnpm test apps/client/test` | 0 | 488 passed |
| `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, on the merge commit | 0 / 0 | 54 frozen files, 0 exceptions |

Not run here: the full `pnpm verify`, the browser suites (so no floor was raised), K2.

**The one that came once:** `packages/server/test/background/lifecycle-sweep.test.ts`, "2,500 sweepable rows take three batches and again twice": one tenant transaction ran past its 10 s limit (10,006 ms). Alone the case takes 0.2 to 1.2 s, green three
times of three; its directory with four others green; the whole group green the second time. Neither main since b069e2035 nor this branch changed the test or the job. The cause was not found; that it waited on something beside it is a guess. Test and limit are unchanged.

## Full verify of the merged tree (added by the orchestrator, 25 December 2026)

`pnpm verify`, 08:34 to 09:27 UTC: **exit 1**. Typecheck, lint and check green; tests 114,481 passed, 1 failed, 63 skipped (3,180 s). The one: `packages/server/test/portal/rate.test.ts`, KP6 "600 requests in one minute of one portal user", timed out at its 5 s. Alone the file is green 3 of 3 (23 tests); this branch changes neither the test nor the portal code. Tests of the merge's reviewer ran beside the first part of this run, so load is the likely cause, not a proven one. Recorded at F-TAS5-4; not run a second time, because the last build of TAS5S12r runs the full verify again. Test and limit are unchanged.
