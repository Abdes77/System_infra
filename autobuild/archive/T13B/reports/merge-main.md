# Merge of main 3dc414200 into T13B

Branch `t13b-main-local`, merge base `c740877bd`. 17 files conflicted. Nothing was pushed.

## Read first (independent reviewer)

1. `packages/records/src/store/rights.ts`, `checkWrite` (lines 125 to 201): the one change of product code
   in this merge. Compare it with `create` and `update` in `packages/records/src/store/write.ts`.
2. `packages/records/test/check-write.test.ts`, "agrees with the store about legal entities" (line 250).
3. `packages/server/test/isolation/world.ts`: main's file with this track's proposals added.
4. `tools/accept/suites.json`: `rehearse:split` 600 to 560 s, to make room for `ai:actions`.

## Conflicts

| File | Resolution |
|---|---|
| `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/HOWTO.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md` | both sides: main's text first, then this track's section, no line of main changed |
| `autobuild/kpi.json` | main's file; K1, K2, KX1 and KX2 then measured again on the merged tree |
| `docs/acceptance/suites.json` | main's file plus the entry `ai:actions`, run again |
| `packages/api-contract/test/contract.test.ts` | main's list of feature keys, `ai.actions` added after `ai.history` |
| `packages/config/src/features.ts`, `packages/db/src/tenant-tables.ts` | both sides' entries |
| `packages/db/test/tenant-tables.test.ts` | the true sums: 60 `keep` in all, 58 without the feed's two; 56 `restore`, 2 counters, 3 transient, 3 guard as on main |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | main's lists plus `ai.actions` (starts off, in no test plan) |
| `packages/server/test/isolation-inputs/types.ts` | both sides' ids |
| `packages/server/test/isolation/world.ts` | main's file (its own faster build, `refresh` and `fingerprint` replace this track's); added: the stand-in model's fixtures for both tenants, the two proposals of the stored answer, their ids and sentinels. No case lost: 3,376 cases, main has 3,356 |

## Code changes that are no plain union

- `checkWrite` follows main's field type `legalEntity`, with the store's own functions
  (`givenByDefaultEntity`, `fillDefaultEntity`, `withoutLockedEntityIssues`, `checkEntityValues`).
  Before, it asked for a required entity the store fills by itself, refused a create the store allows
  (a required entity field the person may not write), and let an unknown or archived entity pass.
  A required entity sent without a value is answered with the default entity, so the person is shown
  what will be written (`docs/DECISIONS.md`).
- `packages/records/test/check-write.test.ts`: the new cases, the year 0000, and one held connection
  for the counts. Before that change "agrees with the store" took 4.8 s of its 5 s and timed out once
  in a loaded run; now 2.2 s.
- `packages/server/test/ai/actions.test.ts`: `afterAll(removeSupportStaff)`, a rule main added for every
  test file that makes a support session.
- `tools/accept/suites.json`: main had used all 12,600 s of the core list. `rehearse:split` was lowered
  from 600 to 560 s (measured 345.1 s). No cap raised, no suite dropped.
- `docs/ARCHITECTURE.md` section 29: the entity rule, and that an API key, the offline queue and an
  automatic turn cannot reach a confirm.

## The questions

**2a. Do `checkWrite`, `versionOfCommand` and `carriedOut` agree with the store?** Yes, after the change above.
- New on main and now in `checkWrite`: the default entity and its exemption for a locked field
  (`write.ts`, `create`, `authorize` and `validate`), the entity check of `update`, the year 0000
  (inside `validateValues`, which both use). Each has a case that compares the answer, the issues and the
  stored value with the real write, on both storages.
- `after-write.ts` (files a system write may claim) is decided on the written row, as before: a person
  claims only their own uploads. `actions.ts` (`allows`) only reads. `computed.ts` changed for the
  reporting copy only; no context of a proposal uses that copy (only the CSV export does, `procedures/csv.ts:318`).
- `versionOfCommand` (`history.ts`) needs the person as the actor. A write of an API key has no user,
  so it never counts as a carried-out proposal. The history rows are written as before.

**2b. Is every check of a button start on main in the shared functions?** Yes. Main's only change in
`procedures/workflows.ts` is `workflows.check`, which now uses `callerHolder`; its `start` is unchanged since
the merge base, and `principal.ts` only moved `publishedConfig` to `role-access.ts` (re-exported). The
procedure `workflows.start` (line 929) calls `startButton` (640), which calls `checkButtonStart` (597) and
`buttonConditions` (531); `startableButtons` (704) and `namedButtons` (741) use the same conditions. The proposal
calls `checkButtonStart`, the confirm calls `startButton`.

**2c. New ways in.**
- API key: no. Only procedures with `publicApi: true` are served to a key, and
  `packages/api-contract/test/public.test.ts:36` names the ten. The two handlers use `tenantContext`
  (`middleware/context.ts:207`), which throws for a key; main's test that walks every procedure
  with a key's context (`packages/server/test/api-keys/access.test.ts`) covers both. They should not be callable:
  a confirm is a person's decision.
- Offline queue: no. It carries only `create`, `update` and `remove` of records
  (`packages/runtime/src/offline/types.ts:5`); `AskRunner.confirm` is a direct call and is not repeated.
- Automatic turn: no. `runAsk` has two callers, `ai.ask` and `ai.converse` (`procedures/ai.ts:168`, `251`),
  and only `ai.converse` passes `proposals`, with `ai.actions` on (`241`). `performAction` has one caller,
  `confirmProposal`.
- Files, screens, record types: `propose_create` and `propose_update` take only types of the person's
  configuration. No propose tool knows a screen (TAS10) or a file given to the assistant (TAS9).
- File and relation fields: the confirm calls `ctx.store.create` and `ctx.store.update`, the same store calls as
  `records.create`, with the person as actor, so `claimFiles` and the link rules are the same. A file id
  that may not be claimed is refused at the confirm (`invalid`), not at the proposal: a known limit of
  `checkWrite`, stated in its comment.
- Company sign-on and the network list act in the request path, before the handlers.

**2d. Order 198.** `calendarBusy`: no test of this track calls those procedures; the world uses main's calls.
Lists: feature keys, restore kinds, client role extras and row factories hold both sides. `setMockFixtures([])` in the world
gives the shared stand-in its empty list back.

**2e. Rule 16.** No screen was built; the card stays in `autobuild/UI_DEFERRED.md` for TUI16.

## Commands

| Command | Result |
|---|---|
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | ok, 37 files applied; `pnpm-lock.yaml` as on main |
| `pnpm contract:record` | not needed: `check` finds the frozen files equal to the manifest, no contract file changed |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | ok |
| `packages/server/test/ai`, `ai-eval`, `workflows` | 55 files, 925 passed, 2 skipped |
| `packages/records`, `packages/db/test`, `packages/api-contract/test`, `packages/runtime/test`, `packages/blocks/test/chat`, `packages/config/test`, `tools/accept/test` | 9,993 passed, 3 failed: two in `check-write.test.ts` (the timeout above) and the acceptance budget; both repaired, their files pass |
| `packages/server/test/billing`, `billing-stage`, `api-keys`, `packages/records/test/history`, `tools/accept/test`, `check-write.test.ts` | 36 files, 561 passed, 1 skipped |
| `packages/server/test/isolation` | 62 files, 3,376 passed |
| `node tools/checks/frozen.mjs --reviewed` | ok, 53 files (on a probe commit of this tree: the check reads merge commits) |
| `node tools/checks/e2e-gate.mjs --reviewed` | ok |
| `pnpm accept:run --only ai:actions` | pass, 30.1 s of 40 s |
| `pnpm kpi:ai --gate` | KX1 31 of 31, KX2 28 of 28, KX7 12 of 12 |
| `pnpm kpi:k2 --gate` | 19,584 of 19,584 |
| `pnpm kpi:k1 --gate`, alone, after the vacuum | exit 0, 0 leaks, 3,376 cases, **354 s** |
| `pnpm test` (whole suite) | 2,772 s: 83,829 passed, 62 skipped, 3 failed. Ours: `staff-member.test.ts` (main's new rule, repaired as above). Not ours: `billing-policies.test.ts` ("edits default ...") and `prune-test-tenants.test.ts` (120 s limit), the two `autobuild/FINDINGS.md` already names as failing under load. All three files, and `actions.test.ts`, then passed (85 tests in three files, 41 in `prune-test-tenants`) |

No new isolation test file, so the lists of the K1 self-test need nothing.

## Open points

- **K1 is over the 240 s of its acceptance suite on this machine.** Main alone, on a clean copy, took 343 s
  here with 3,365 cases, so this track adds about 11 s. (That copy failed 5 cases, because the shared local database
  already has the table `ai_proposals`.) No limit was raised.
- `ai:actions` took 30.1 s of its 40 s.
- `accept:run --check` lists suites without an entry; main has the same gap.
- Browser tests, `kpi:k3` to `kpi:k7` and the K1 self-test were not run.

## Run after the review (24 December 2026, on 44de04715)

- `pnpm test:e2e`: exit 0, 191 passed, 2,207 s.
- `fingerprint` of `packages/server/test/isolation/world.ts` is main's, line for line. A temporary test (not kept) changed one
  tenant's rows of `ai_proposals`, `records_v2` and `ai_conversations`; the fingerprint changed for each table.
- `pnpm kpi:k1:selftest`: exit 0; green without a fault, red for each of the four planted leaks and for a job without a case.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 3,376 cases, 124 tables, 293 procedures and 65 jobs covered; 285 s, over the
  240 s of its acceptance suite on this machine.
- K3 59.5 ms and 810.1 ms; K5 7.17 s; K6 83.4 ms and 331.69 kB; K7 70 of 70: all met.
- `pnpm kpi:k4 --gate`: first run missed, 1 failed of 5,115 (connection reset between the rehearsal's proxy and build A,
  `autobuild/FINDINGS.md`); second run met, 0 of 5,112.
