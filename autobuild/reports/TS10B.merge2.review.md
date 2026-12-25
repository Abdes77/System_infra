# TS10B.merge2: independent review of the merges 4b94dc7b5 and 73e7bb21d

**Safe to push.** No behaviour of either side is lost, and no product code needed a repair. One sentence of the documents was
out of date and is corrected. `pnpm test:split`, which the merger had not run, exits 1: ten tests of main fail there, for causes
that are main's own (finding 1).

## Findings

| # | Severity | Finding | Changed |
|---|---|---|---|
| 1 | medium, not of these merges | `pnpm test:split` is red: 10 of 97,305 tests in 4 files. All four files and the code they test equal main's. `packages/server/test/health/ready-route.test.ts` (3), `packages/server/test/online/1415_money_default_entity.test.ts` (1) and `tools/money/test/default-entities.test.ts` (1) are known (TS9A-F1 and TS6A-F5 in `autobuild/FINDINGS.md`): the first expects one queue database, the other two name the target `test`, which is not where a split run keeps its tenants. `packages/server/test/health/queue-lag.test.ts` (5, new in main on 24 December) is in no finding yet: the split run has a second queue database that the test's scratch settings do not name, so its queue counts as unreadable. I read the causes; I did not run main itself. | nothing; for the keeper of main |
| 2 | low | `docs/ARCHITECTURE.md` still said that the interceptors of `middleware/rpc.ts` and `portal/rpc.ts` answer `RECORD_TYPE_MOVING`. Main moved them into one file, and `/api/v1` answers it too. | the sentence |
| 3 | low, not reachable today | `bookOffered` for a caller of kind `user` who sends no `commandId` makes a new command at each try, but keeps its hold when the type moves: that user's next try would find the time taken until the sweep (10 minutes). No product code calls it with that kind; the assistant (part 46) will. | nothing; that caller must send a `commandId` |
| 4 | note | A hold of a caller is given back after any refused create, also when the same command had written the record before. `bookOffered` gives every lead and visitor a new command, so a repeat cannot get there. A later caller of `bookSlot` that repeats a command for a `caller` must look at this first. | nothing |
| 5 | note | When a tool of an AI turn is refused and the model call then runs into its time limit, the time limit is what the job sees: that run counts as an attempt. When the reply itself is refused by the guard, the conversation goes to a person, as in main. | nothing |
| 6 | note | The merger's report says `autobuild/FINDINGS.md` and `docs/API.md` hold every line of both parents. A few lines of our parent are not there, because main itself rewrote them. Nothing this branch wrote is missing. | nothing |

## What I checked

**Nothing lost, by script.** For every file: one that only one side changed equals that side, or is among the merger's named
repairs; for one that both changed, our difference against the base equals the difference of the result against main. The files
where this does not hold are exactly the ones resolved by hand. I read each of those against both parents.

- **Record store.** In `write.ts`, `computed.ts`, `numbering.ts` and `links.ts` our difference is the same line for line.
  `row-values.ts` equals our parent. `owner.ts`: with main's own version of the file put back, the recorded statements pass too
  (256 tests), so the shared mapping sends what main sent, in both layouts.
- **Restore.** `swap.ts`: main's locks, `rebuildTotals` and the replay steps are there, and our comparison of `storage_state`.
  Migrations 3302 and 3811 to 3814 have the same git objects as in our parent. I asked `tenant_fn.rule_of_restore` in the test
  database for main's new tables and compared with `TENANT_TABLES`, the privileges and the triggers: `ai_proposals`, `experiments`
  and `experiment_events` are refused; the others are replaced, `knowledge_playbook_overrides` (the one of kind `restore`)
  among them. For the ones of kind `keep` that say `replace`, `erp_admin` may insert and delete directly and there is no trigger,
  so the functions give it nothing more. `purge_order()` gives `record_type_placements` as 88th and `records_v2` as 94th.
- **Jobs.** `run.ts`: a wait for a moving type takes number `n + 1`, as `TENANT_BUSY`. A loop goes on from there as 1 and 2.
- **Errors, sign-in, permissions.** `/api/rpc`, the portal and `/api/v1` go through one `procedureErrors`; `Retry-After` still
  needs the code and its status, in both shapes of the body. No file of sign-in, permissions or API keys differs from
  main; of the portal only `app.ts` does, by the answer for a moving type.
- **Hold of a refused booking.** Released once: the update asks `state <> 'cancelled'`. Only the hold this very command wrote, and
  only for a lead or a visitor. A member's stays, and the same command finishes it.
- **AI turn whose tool is refused.** One model turn a minute per conversation while the type moves, no attempt used. It ends with
  the move or at the tenant's daily AI limit, as for a refused reply. The lease is given back, so a new message runs its own turn.
  Tools done before the refusal are not doubled: the next run reads the live booking.
- **`tools/api/openapi.mjs`.** With the named errors put back in place, all 10 operations equal main's but for
  `RECORD_TYPE_MOVING` in each 503. No other part differs, no reference is without its target. The sizes in the report are exact
  (299,755, 310,257 and 153,325 bytes). The limit is unchanged, and the check itself asks for named components.
- **JSON types (second merge).** The parameters of this branch for `$n::jsonb` are objects or null, or go through `$n::text::jsonb`.
- **Tests.** No skip, no raised limit, no removed case and no new exemption against either parent. No `tools/checks`,
  `tools/isolation`, `tools/kpi` or `tools/accept` file differs from main. The changed assertions follow from `types: {}` or the
  layout `split`. This branch adds no `fc.assert`, and none over an `asyncProperty` in the repository lacks its `await`.
- **The merger's tests catch the faults.** With the hold's release, the wait of the AI turn and the error mapping taken out, 6 of the
  16 tests in `packages/server/test/records-moving` fail, each for its cause. All put back.

## Frozen files

Against main: `docs/contracts/tenancy.md` and its hash in `tools/contract-frozen.json`. Nothing under a `packages/*/test/contract`
folder. The text is both sides' word for word. The record lines in `docs/DECISIONS.md` are true: I computed the hash of each
version of the file at its commit, and the merge line names both parents. The line for `a7575f2f…` was a merge line and is a change
line now, as its reason says; the review it names (`TS10BmergemainA.review.md`) did approve that text.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm test:split` | **1** | 2,381 files and 97,239 tests passed, 4 files and 10 tests failed (finding 1), 33 files and 56 tests skipped by the suites; 3,524 s |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, at the same time | 0, 0, 0 | 4 s (from its cache), 31 s, 100 s; lint and check again after the documents changed: 0, 0 |
| `node tools/checks/frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | 54 frozen files |
| `ERP_CONTRACT=1 vitest run` on `packages/db`, `jobs` and `records` (their tests), `packages/api-contract`, `tools/checks/test`, `tools/api`, of `packages/server/test` the folders records-moving, schedule, inbox/ai, api-keys, portal, routes and isolation, of `packages/server-admin/test` restore, lifecycle and export-delete | 0 | 516 files and 14,320 tests passed, 2 files and 8 tests skipped by the suites |
| the recording and the owner tests, with main's `owner.ts` | 0 | 256 passed |
| `packages/server/test/records-moving` with three repairs taken out | 1, as it should | 6 failed, 10 passed |

No full `pnpm verify`: no product code changed. Not run: the browser suites, `pnpm test:legacy` (the merger ran it on the first
merge) and the KPIs.
