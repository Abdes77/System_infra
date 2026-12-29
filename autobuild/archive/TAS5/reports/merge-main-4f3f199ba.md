# Merge of origin/main 4f3f199ba into claude/final-build-tas5

2,799 commits of main, 15 of this branch, 15 files in conflict. No frozen contract record was needed: the check `frozen` passed on
the merged tree without `pnpm contract:record`. `pnpm-lock.yaml` is main's; `pnpm install` changed nothing in it.

## The conflicts

| File | Resolved |
|---|---|
| `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` | both sides, main's keys first, `assistant.share` last; 74 keys |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | both lists of keys a test plan leaves out |
| `packages/server/test/billing-stage/matrix.test.ts` | both lists of reading procedures |
| `packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` | both sides, main's first |
| `packages/db/test/tenant-tables.test.ts` | both sides; counted from the merged `TENANT_TABLES`: 108 tables, 55 restore, 45 keep (43 without the two of the change feed), 2 counter, 3 transient, 3 guard |
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines first, this branch's at the end |
| `autobuild/kpi.json` | main's readings; then K1 as measured again on the merged code |
| `packages/blocks/src/blocks/text/markdown.ts` | main's reader (with its answer mode, T13DS07) is now the whole of `packages/config/src/markdown.ts`, byte for byte; the block's file re-exports it, with the new types `AnswerBlock`, `AnswerInline`, `MarkdownOptions`. Users on main: `blocks/chat/markup.ts` (`parseMarkdown(text, { answer: true })`, the two answer types), `text/Component.tsx`, `test/chat/markup.test.ts`, `test/layout/layout.test.tsx`; none changed. `standard.test.ts` is main's |
| `packages/server/src/print/build.ts` | a given `page` is used as it is; a page by id is looked up in main's `pagesAsStored` |

## The silent ones

1. **A given page would have lost its title.** Main reads every title through `titleOfPage`, from `config.resolved`, where a given page never
   is: the answer is empty. A given page now keeps its own title; a page by id follows main's rule. `given-page.test.ts` holds it.
2. **A copy of a screen is an export.** Main builds every server PDF with `exportAccess` (T12DS03b, permissions 3.11), so a record a person
   reads but may not export is in no row and no figure. `makeScreenCopy` built with the plain read access. It now calls `exportAccess` itself, for policy and store.
   New test in `packages/server/test/share/copy.test.ts`; it fails with the old access (tried, 1 failed of 18).
3. Checked, nothing to change: scope, limits and deadline of a given page (the same path; `print/load.ts` is as before); audit rows
   (`screen.share*` count addresses and mails, never records, and `typeIds` are ids, so T12GS06b asks nothing); the restore manifest, tenant deletion, staff
   grants, isolation world and tenant move (they read the catalogue or the lists above); `decodeCursor`, `isMember`, `isPreviewRequest`, `commitChange` (compatible).

`autobuild/plan.json`, `state.json`, `steps/**`, `ab.mjs`, `RULES.md`, `ORCHESTRATOR.md`, `PLANNING.md`: not edited. The three choices stand in
`docs/DECISIONS.md` under "TAS5 merge of main".

## Commands

| Command | Exit | Counts |
|---|---|---|
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test` | 0 | 23 migrations applied to each |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | 0 / 0 / 0 | 43 packages; 37 checks |
| `pnpm test packages/server/test/share packages/server/test/print` | 0 | 233 passed, 1 skipped |
| `pnpm test packages/print/test packages/blocks/test packages/db/test packages/config/test packages/api-contract/test` | 0 | 6,464 passed |
| `pnpm kpi:k1 --gate` | 0 | 2,827 cases, 0 leaks; tables 108 of 108, procedures 252 of 252, jobs 54 of 54 |
| `pnpm verify`, first run | **1** | 72,616 passed, 1 failed, 50 skipped; 2,469.7 s |
| `pnpm test tools/db/prune-test-tenants.test.ts`, alone, three times | 0 | 41 passed each |
| `pnpm verify`, second run, same code | 0 | 72617 passed, 50 skipped (72667); 1,798 files passed, 27 skipped; 2054.7 s |

**The one failure of the first run**: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from
the short one (d)", ended by its own limit of 120 s. The test deletes every test tenant closed for more than 5 minutes, so its time grows with
what earlier runs left and with the load. Measured: 67 s in a full run before this merge; over 120 s in the first full run; 59 s alone with about 2,800 closed tenants waiting;
8.7 s in the second full run, after those were gone. File and limit are unchanged. It can come back when several large runs follow each other: running the file alone,
more than 5 minutes after the last run, clears the backlog.

## For the briefs (not edited)

Files a brief cites that are not named here did not change where it points.

**TAS5S06**
- `packages/server/src/auth/members.ts` 300-330 (`tenantMember`) is now 337-367.
- `packages/server/src/auth/index.ts` already exports `tenantMember`; `tenantMemberByEmail` goes beside it.
- `docs/HOWTO.md` "How to add a notification kind": line 825 is now 879.

**TAS5S06a**
- `packages/server/src/adapters/email.ts` 20-162 is now 20-167: the sender comes from the new exported `platformFrom()`.
- One more file calls `sendEmail`: `packages/server/src/inbox/channels/store.ts` (line 1094). The report of the step must name it.
- `packages/server/test/email/union.test.ts` and two files of `packages/server/test/workflows` changed on main; "no existing test edited" counts from the merged state.

**TAS5S07r**
- `share/copy.ts`: `makeScreenCopy` narrows to what the sender may **export**, by itself; the job hands over the plain access of `recipientAccess`. A type or record the sender
  may read but not export is simply not in the PDF and is not in `missing`. A test for it in `send.test.ts` is worth adding.
- `packages/server/src/reports/export.ts` 118-128 (features, access) is now 119-137, with `exportAccess`.
- `packages/server/src/context.ts` 225-262 (`accessFor`) is now 227-295; 128-175 is unchanged. `MemberAccess` has a new required member `storeDeps`: a test or a `cut` that builds one by hand needs it.
- `packages/permissions/src/server/index.ts` 70-105 (the caches) is now 172-207. `setUserRoles` has more optional options and takes a lock a tenant.
- `packages/db/src/queue.ts` 152-200 is now 170-218.
- `docs/HOWTO.md` "Add a job": line 583 is now 635.
- `runJobsUntilIdle` of `@erp/jobs/testing` runs and returns only jobs of the `tenantIds` it is given.

**TAS5S08r**
- `docs/HOWTO.md` "Add a schedule": line 633 is now 685.
- `packages/server/src/jobs/index.ts` has three more jobs; `registerAiConversationsExpireJob` (`jobs/ai-conversations-expire.ts`) is a second daily clean-up to compare with.
- K1 now starts from 54 tenant jobs, so "one more" is 55.

**TAS5S09r**
- `packages/db/src/testing.ts` 520-607 (`scratchQueue`) is now 599-686.
- `docs/HOWTO.md` 990-1000 is now 1056-1066.
- `vitest.config.ts` 40-48: the rule for `*.slow.test.ts` still stands at 41-42; the block now ends at 46 and has one for `*.replica.test.ts` too.
- `startWorker` with `tenantIds` opens its queues for those tenants only, the expiry of dead jobs included: the child must be given all 4 tenants, or none.

`assistant.screens`, `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and `middleware/gate.ts` are still not on main; the briefs are right about it.
