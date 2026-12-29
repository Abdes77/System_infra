# Merge of origin/main c235e15c7 into claude/final-build-tas5-f

Merge commit 984fc70ab (parents db48773c6, c235e15c7). 1,998 commits of main since b0f3c081f (TAS8 the assistant's actions, TAS3 voice, TUI01 the shell, TUI06 converted money, T15D posting and periods, TWS9 payments, the billing stage of jobs,
the export by named columns). 20 files in conflict; no decision had to be left open. `pnpm-lock.yaml` is main's. The migration number 4640 does not collide.

**Needs an independent review before the merge into main** (none happened here): the class of `screens.sharedGet`, the card of `screens.share`, the billing stage of the send job, and the new number of our clause.

## The conflicts

| File | Resolved |
|---|---|
| `docs/contracts/permissions.md` | main's 5.7 is "The assistant"; ours, word for word, is now **5.8**. Followed in `share/open.ts`, `contract/screens-shared.ts`, `shared-get.test.ts`, `docs/design/part-46.md` section 6, `docs/ARCHITECTURE.md`; a line in `docs/DECISIONS.md` |
| `tools/contract-frozen.json` | main's hashes, then `pnpm contract:record`; the merge record line of `permissions.md` stands in `docs/DECISIONS.md` (`merge of` both recorded hashes) |
| `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` | main's six new keys, then `assistant.share` last, also in the test's title |
| `packages/db/src/schema/tenant.ts`, `tenant-tables.ts`, `packages/db/test/client-role.extras.json` | both sides, main's first |
| `packages/db/test/tenant-tables.test.ts` | counted from the merged manifest: 74 `keep`, 60 restore |
| `packages/records/test/owner/callers.test.ts` | both comments, all files of both sides |
| `packages/server/src/jobs/index.ts` | both imports and registrations |
| `packages/server/src/notifications/recipient.ts` | `recipientAccess(db, tenantId, userId, requestId, staffId = null, options?)`: main's fifth argument, our options sixth. Our callers pass `null`: a support session can neither share nor take back |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | main's filter `assistant.*`, which covers `assistant.share` |
| `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/email/union.test.ts` | both sides |
| `docs/OPEN_QUESTIONS.md` | both sides; **ninety-seven**, counted in the merged list: main's 96 and our C46-1 |
| `autobuild/kpi.json` | main's readings; then K1 as measured on the merged code |
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines first |

`ab.mjs`, `RULES.md`, `ORCHESTRATOR.md` and `PLANNING.md` are main's. `plan.json`, `state.json`, `RUN.md` and `steps/**` are this branch's, not edited.

## The rows of the assistant (TAS8)

`packages/server/src/assistant/rules/screens.ts`; `assistant-actions` passes (325 procedures).

| Procedure | Class | Why |
|---|---|---|
| `screens.share` | `always`, `command` | as ordered |
| `screens.sharedRevoke` | `always`, `safe` | as ordered; a second call answers the first time |
| `screens.sharedList` | `read`, grounds `overflow` | as ordered. The model gets title, kind, `/shared/<id>`, times, state, addresses and what became of each mail. **It gets no note**: the list does not return it. The path opens nothing without signing in, so it is not "a link that works by itself"; `emailLog.list` is a `read` with addresses too. `overflow`, because a title may hold what a record says |
| `screens.sharedGet` | **`never`, not `read`** | `sharedGet` writes: it notes for the person that they opened a colleague's link (`shared_screen_opens`). TAS8's rule is that a `read` "only reads", and its finding F-55 took `me.get` out of `read` for exactly this (it notes a first opening). As `read` the assistant would leave a trace in the person's name for a link they never opened. `docs/design/part-46.md` 4.1 is corrected. Going back is one row, if the reviewer decides otherwise |

- **The card of `screens.share`** (`assistant/screen-rows.ts`, new `CardTools.screen`): what `checkScreen` makes of the screen for the caller, every setting below its place, every id by its name, then the addresses, the note and the rest. A screen the action refuses has no card. The screen's own title is not on it, because no share keeps it.
- **The card of `screens.sharedRevoke`** names the share by title, kind, day and addresses, read from the caller's own list. Without `assistant.share` that list does not answer, so the card is hidden and the person takes the share back on their page.
- New id kinds `share` and `block`; one entry in `IDS_SHOWN` for the id of a block, with its reason. Texts in both catalogs. New cases in `test/assistant/card.test.ts` (4) and two rows in `rules.test.ts`.

## The silent ones: what merged cleanly and was wrong

1. **A job must say what it does for an account that does not pay** (main's check `job-account`). `screens.share.expire`: `records` (it deletes personal data when its time has come). `screens.share.send`: `records`, and it asks `accountOpen` itself at the start and before each address; an account that is not open mails nothing and the share **ends at once** as `failed`, `account_not_open`, the sender is told.
   **This reverses TAS5S22**, which let a read-only workspace go on mailing "as no job today asks". The test that pinned that ("does not ask the payment stage ...") is replaced by its opposite, for a read-only policy with and without the features, and by one that stops between two addresses. In the two other cases of S22 the read-only half went into these; the trial half is unchanged.
2. **The export of a workspace holds only named columns** (`packages/server-admin/src/lifecycle/export-columns.ts`). Our two tables were not named, so they would have been missing from a customer's archive. All columns are named: there is no secret in them.
3. **`convertMoney`** (TUI06): figure, chart, list and board of a screen may show amounts converted to the base currency. **A PDF copy does not know the setting**: it prints the amounts per currency, unconverted. Not wrong amounts, but not what the screen shows. Not changed here: it belongs to S27 (below).
4. Read and nothing to do: print (a decimal comma in amounts comes by itself), email, `notify`, middleware (`gate.ts` runs the same checks in the same order), the record store, `screens.ts` and `screen-refs.ts` but for `convertMoney`, migrations, restore manifest, isolation inputs and jobs. `pnpm api:openapi` changes nothing.

## What the open steps must know

- **All screen steps (S18, S19, S28): "Blocks first"**, the owner's order 935 (`docs/REQUIREMENTS.md` 4.2, builder rule 17 of `RULES.md`). `/shared/<id>`, the form and one's own shares are hand-coded, so each report needs a line `NOT FROM BLOCKS: <screen>: <reason>`, or the step uses a block. The briefs do not know this rule.
- **S18: TUI01 is in main and has built the way back after sign-in.** `apps/client/src/next-path.ts`: `/login?next=<path>`, `safeNext` (the server's rule), the second-factor page, `signInWithCode` in place of `verifyCode`. The brief's own search member `shared` would be a second way beside it. `authRoute` without a session and the listener in `root.tsx` still go to `/login` **without** `next`: only that is missing. The brief should be rewritten before the step starts.
- **S18, S28: pages are found by file**: `apps/client/src/screens/shared.$shareId.tsx` and `screens/settings.shared.tsx` with `default`, `loadData`, `Pending` and `access: 'member'` or an entry (`apps/client/src/screens.tsx`). No route in `router.tsx`; `chunkPending` is in `page-chunk.tsx`; `schedulingRoute`, the brief's model, is gone (now `screens/settings.scheduling.tsx`, `settings.voice.tsx`).
- **S28: the menu entry is a registration now**, `registerShellEntries` in the module's handler file (as `procedures/voice.ts`, place `settings`), which is in `packages/server`, protected in the brief. Without an entry the file needs `access: 'member'`.
- **S25**: `kinds.ts` and its texts have main's payment kinds; the address is found in `screens/settings.shared.tsx`, not in `router.tsx`, where the brief wants its line.
- **S19**: `RuntimeDataProvider.tsx` changed again (`askFor`, `sendOnce`, `followRefusals`); read it again. The share form must not promise converted amounts in a copy unless S27 makes them.
- **S27**: decide what a copy does with `convertMoney` (convert as of the day of sending, or say that amounts are not converted). `packages/blocks/src/blocks/chart/query.ts` and `publish-check.ts` changed; the live chart names currencies without a rate below the drawing.
- **S13r**: `REFERENCE_PATHS` and the generator are unchanged; `every-block.json` holds `convertMoney`. An account that is not open ends a share, so a test workspace needs an open one.
- **S20: main's last `test:e2e` timed out at its 2,400 s** (25 December 2026, `docs/acceptance/suites.json`), before our test is added. `test:a11y` took 440 s of 566, so 126 s are left and not 164. `minPassed` is 217 and 34. This can block the step whatever it does.
- **S14r, S16r, S17r**: our clause is **5.8**; 5.7 is the assistant's. `plan.json` line 1469 (the check of S11r, done) still looks for `**5.7** A shared screen` and would be red if it ran again. S16r's list of the rows says `sharedGet` `read`: it is `never`. S14r should ask about the card of `screens.share` and the billing stage too. S17r: `docs/RUNBOOK` or HOWTO texts about unpaid workspaces must say that a queued share ends.

## Commands

| Command | Exit | Counts |
|---|---|---|
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test` (in this order) | 0 | 44 migration files applied on each target |
| `node tools/verify.mjs --only check`, first time | **1** | `job-account` (our two jobs), `assistant-actions` (our four rows), `frozen` (record line): all three repaired |
| `pnpm typecheck` / `pnpm lint` / `node tools/verify.mjs --only check` | 0 / 0 / 0 | |
| `pnpm test packages/server/test/{assistant,share} packages/server/test/jobs/accounts.test.ts` | **1** | 1,892 passed, 1 failed: the member `screen` of the card had no label. Added |
| `pnpm test packages/server/test/{isolation,share,assistant,jobs,billing-stage}` | 0 | 6,392 passed |
| `pnpm test packages/server/test/export packages/server-admin/test/{export-delete,lifecycle}` | 0 | 391 passed |
| `pnpm test packages/{db,records,config,api-contract,print,blocks,runtime}/test packages/i18n apps/client tools` | 0 | 21,846 passed, 4 skipped |
| `pnpm test packages/server/test/{print,email,emails,notifications,billing,billing-stage,api-keys,background,reports,totals,ai,shell,export,share} packages/server-admin/test` | 0 | 6,474 passed, 11 skipped |
| `pnpm kpi:k1 --gate`, alone | 0 | `K1: 0 leaks (4353 cases, 0 failed; tenant tables covered 148 of 148; tenant procedures covered 338 of 338; tenant jobs covered 76 of 76)` |
| `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, on the merge commit | 0 / 0 | 54 frozen files, 0 exceptions |

`export-columns.ts` was changed after the run of 6,392; the later runs hold it. Not run here: the full `pnpm verify`, the browser suites (no floor was raised), K2, the slow tests behind `ERP_SLOW_TESTS`.

## Full verify of the merged tree (added by the orchestrator)

`pnpm verify` at 28d082bc7b, from 22:13 UTC on 25 December 2026: exit 0 in 5,590 s; 3,156 test files and 140,663 tests passed, 84 skipped, none failed. At the merge before it was 3,183 s with 114,545 tests.
