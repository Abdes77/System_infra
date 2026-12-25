# TUI17S17a: review

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

**Not all of "Done when" was seen to pass.** `e2e/crm.spec.ts` test 1 went over its own 30 s limit in all three runs with the demo (30.8, 32.2 and 31.7 s), and also in the one run with the seed from before this step (30.7 s). The load was 10 to 18 on 4 cores. So the demo is not needed for it to fail. Everything else passed.

## Found and fixed

1. **Serious: every answer a member sent in acme failed** with `secrets_unavailable` on the local stack, so the inbox was not a working one. `tools/dev/stack.mjs` gave `TENANT_SECRETS_KEYS` to the client API only, and the worker's send job must open the test channel's secret. docs/ARCHITECTURE.md and docs/RUNBOOK.md give the key to the worker too.
   - Fix: `secretsEnv` in `tools/dev/lib.mjs`, used by `tools/dev/stack.mjs`. The client API, the client worker and the seed step get the key, nothing else does. Test: `tools/dev/secrets-env.test.ts`.
   - Measured: 4 of 4 answers failed before, 4 of 4 were sent after.
   - The two `tools/dev` files are outside the step's "Owns"; the change is needed to make its result work.
2. **Medium: SQL that writes on inbox tables** (`setBack`). SQL inside `commitChange` keeps the audit row and the outbox, but the brief says no raw SQL on tenant rows, and there is a way without it. An answer is now made with the clock of the seed's process at the time of the story (`atTime`), so the server's own queue and send job write that time. `setBack` is gone.
   - One `select` is left, through `getTenantDb`: it counts message rows, because a discarded draft has no record any more.
   - What still has the real time: `queued_at`, `failed_at` and the hold on the AI. For answers older than a day the hold is ended with the server's own `releaseConversation`.
3. **Medium: a run that was cut off was not always finished.** Cut off after a lead's last message, it left the lead without assignee, status or read mark for good. Cut off before a send, it left the answer that should fail to the worker, which would send it. Both are now finished by the next run. Tests: three cuts in `inbox-demo.test.ts`.
4. **Medium: the backlog of outbox events was a real delay.** See "The backlog".
5. **Small: the guard.** It checked an `env` argument while the connections use `process.env`, and in `pnpm seed` it came only after platform data had been written. It now reads `process.env` and is called first in `main` as well. Its message holds no address. Test in `inbox-demo.test.ts`; the early call in `main` has no unit test, only the four runs below.

Files changed: `tools/seed/inbox-demo.mjs`, `inbox-demo-data.mjs`, `inbox-demo.test.ts`, `index.mjs`, `local.mjs`, `tools/dev/lib.mjs`, `tools/dev/stack.mjs`, `tools/dev/secrets-env.test.ts` (new), `docs/DECISIONS.md` (one line at the end). No frozen contract file was changed.

## The backlog

| | acme's events | Worker done, after the client app answers |
| --- | --- | --- |
| Before this step | not counted | not measured; its record jobs ran for about 12 s |
| As built | 815 | about 35 s |
| After this review | 577 | about 30 s |

- The events went down because `setBack` is gone and because the last line of the long conversation is made right after the first.
- The time went down little: one run each, and the load differed, so take these as rough.
- **A test must wait for it.** The first answer sent right after the start took 13 s to become "sent", the next three 1.7 to 2.8 s. S17b should give a first "Sent" 30 s.
- Running the jobs inside the seed was tried and left out: it took 31 s more for each reset.

## Checked, no change needed

- **Second and third run:** 0 messages, 0 meetings, 0 records. Also after three `kill -9` (at 7, 25 and 61 messages), on an acme seeded by the version before this step, and beside a running worker.
- **An acme seeded before:** the demo is added and complete, but the ten old leads of 2030 stay above it in the list. The brief asks nothing for that case.
- **Guard:** `pnpm seed` with a hosted and with a malformed `..._DATABASE_URL_B`, and `--urls-from-env` with a hosted and with a missing client address: refused each time, row counts unchanged.
- **Required reference to a left-out type:** finds a demo record (`crm-seed.test.ts`).
- **People:** names are made up, addresses are at example.com, telephone numbers are in ranges I know as kept for fiction (from memory, not looked up).
- **Features:** the seed sets the four inbox and schedule keys for acme only; the gallery had `calendar.view` before.
- **Nothing goes out:** the test channel sends into the process's memory, the AI's settings are off, the failed message is failed by the test transport.
- **Callers:** `fillRecords`, `seedRecords`, `isOnThisMachine` and `localUrlsProblem` are used in `tools/seed` and its tests only. The rehearsals call `pnpm seed` as a command; they were read in part, not run.

## On the screens (Chromium, English, 1280 and 390 px)

- **Inbox:** 8 leads, last writer first; 2, 2 and 1 unread; the Arabic name reads right to left. No sideways scrolling on any page.
- **Conversation (Nora):** the newest 50 messages with "Earlier messages", days, "Sent", the AI paused. Oliver: "Not sent" with "Send again". Camille: the AI draft.
- **Meetings:** two coming ones, in Central European Time with "your time" below, and the calendar.
- **Meeting hours:** Europe/Stockholm, hours on all seven days.
- **The three gallery pages:** the title and nothing else, as the brief says.
- **Console:** one error, on the first page after each sign-in: 404 for `/api/rpc/tenants/mine`.

## For other steps

1. **sales@ cannot change a lead or conversation assigned to them.** Sign in as sales@acme.test and open Nora: "You can see this but not change it", and the draft in Camille's conversation has no buttons. The CRM's sales role updates only records it owns, and records made by the inbox have no owner. S17b must approve a draft as admin@.
2. **Every assignee and author reads "A member"**, for sales@, also for themselves. Same place. The admin's view was not looked at.
3. **404 on `tenants/mine`** in the console after sign-in, in acme and in gallery.
4. **`e2e/jobs.spec.ts` run alone failed** in both runs with the seed from before this step, once with the step as built and once with fixes 2 and 4 in. It wants an event settled within 10 s, while the worker still reads the seed's events.
5. **The worker of the stack queued the jobs of `record.*` events about twice** (540 jobs for 289 events, seed from before this step). The cause was not looked for.
6. **`tools/` is in no typecheck:** `pnpm typecheck` covers the 47 packages only.

## What I ran

All with `in.sh` where a database, server or browser was used.

| Command | Result |
| --- | --- |
| `pnpm db:setup`, then `pnpm seed` twice | exit 0 for the setup; 0 made in both (the database was seeded already); first seeds on new databases: 84 messages, 2 meetings, 80 records |
| `pnpm test tools/seed tools/dev packages/blocks/test/standard.test.ts tools/standby/test/no-leak.test.ts` | 11 files, 210 tests passed |
| `pnpm test:e2e e2e/crm.spec.ts e2e/home.spec.ts e2e/navigation.spec.ts` | 3 passed, crm 1 failed on time (30.8 s) |
| `pnpm test:e2e e2e/crm.spec.ts` alone, twice | crm 1 failed on time (32.2 and 31.7 s), crm 2 passed |
| the same with the seed from before this step | crm 1 failed on time (30.7 s), crm 2 passed |
| `pnpm test:e2e` connections, live-data, signin, skeleton | 14 passed |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each (typecheck from its cache: no package was changed) |

Faults planted, each caught by a test and taken out again: answers at the real time; a cut-off lead not finished; a waiting answer not sent; the AI not given back; no guard; left-out types filled; the worker without the key.

`--trace off` is in the `test:e2e` script. Every server and worker I started was stopped.

## What I read

- The brief, the builder's report, the diff of HEAD, `tools/seed/{index,inbox-demo,inbox-demo-data,local}.mjs` and the tests of `tools/seed` that changed, `urls.test.ts`
- `tools/dev/{stack,lib}.mjs`, `tools/e2e/reset.mjs`, parts of `tools/rehearse/{standby,upgrade}.mjs`, `e2e/jobs.spec.ts`, `e2e/README.md`, parts of `e2e/helpers.ts`
- In `packages/server/src/inbox`: `ingest.ts`, `outbound.ts`, `send/job.ts`, `send/deliveries.ts`, `handoff/locks.ts`, `ai/drafts.ts`, `leads.ts`, `channels/contract.ts`, `channels/test/adapter.ts`, in parts
- `packages/db/src/{env,id}.ts`, `packages/jobs/src/{dispatch,drain,worker,testing}.ts`, `packages/server/src/{context,procedures/inbox,routes/cron}.ts`, in parts; the roles of `templates/crm`

## Not checked

- The full verify, K1, K2 (as ordered), `pnpm test:a11y`, the other browser files, the rehearsals.
- The screens in Arabic or another language, by keyboard, or with a screen reader; the inbox and conversation as admin@.
- The gallery pages as member@gallery.test.
- A seed that is cut off and finished only on a later day.
