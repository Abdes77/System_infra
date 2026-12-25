STATUS: DONE

# TUI17S17a: a seeded workspace and the gallery pages

**One browser test hit its time limit once.** `e2e/crm.spec.ts` test 1 reached its own 30 s limit in one of three runs with the demo; run alone it passed. It also reached the limit in one run with the demo taken out, so the demo is not needed for it to happen. The machine's load was 7 to 19 on 4 cores. See point 3.

## What exists now

- `tools/seed/inbox-demo.mjs` (how) and `inbox-demo-data.mjs` (the made-up texts): one test channel, 8 leads with 84 messages in 7 languages, one name in Arabic script, one conversation of 60 messages (Nora Whitfield, about 4 days), 3 unread and 5 read leads, assigned to admin@ or sales@ or nobody, one AI draft, one failed message, one closed conversation. Meeting hours in Europe/Stockholm on all seven days, two coming meetings.
- `tools/seed/index.mjs`: acme's five features by override, then the demo, then the generic records of the other 8 types. The generic part is now the exported function `fillRecords` (with `leaveOut`), so that a test can reach it.
- `tools/seed/local.mjs`: the check "this database is on this machine", moved out of `index.mjs`. The demo refuses any other database.
- Gallery pages `inboxLeads`, `inboxConversation`, `meetings`; the acme row and the line on ten records in `e2e/README.md`.

Customers' messages go through `stageInbound` and the ingest job, answers through `queueOutbound` and the send job, the draft through `queueOutbound`, meetings through `bookSlot`.

## Done when

1. Seeding twice, with `in.sh`:
   - Dev database: `pnpm db:setup`, `pnpm db:migrate` (it had no tables yet), `pnpm seed`: `acme inbox ready (84 messages and 2 meetings made)`, `acme ready (80 records made)`. After that each `pnpm seed`: `0 messages and 0 meetings made`, `0 records made` for acme and globex, `0 items made`. The first of these seeds ran before the last change to `inbox-demo.mjs`.
   - Final code on a fresh database: `tools/e2e/reset.mjs`, then the seed again on that database: 84 and 2, then 0 everywhere.
2. `pnpm test tools/seed packages/blocks/test/standard.test.ts tools/standby/test/no-leak.test.ts`: `Test Files 10 passed (10), Tests 205 passed (205)`. `inbox-demo.test.ts` has 10 tests: the times, the 60 messages, that the four types come from the demo only beside ten of every other type, a second run that adds nothing, a run cut off half way and finished by the next, a discarded draft that is not made again, a foreign database refused. That a required reference to a left out type finds a record is in `crm-seed.test.ts`.
3. `pnpm test:e2e e2e/crm.spec.ts e2e/home.spec.ts e2e/navigation.spec.ts` (`--trace off` is in the script):

| Run | crm 1 | crm 2 | home | navigation | Whole command |
| --- | --- | --- | --- | --- | --- |
| 1, before the last change to `inbox-demo.mjs` | 21.9 s | 7.3 s | 4.3 s | about 60 s | 133 s, 4 passed |
| 2, final code | **31.5 s, over its 30 s limit** | 11.2 s | 7.5 s | about 60 s | 151 s, 3 passed, 1 failed |
| 3, final code, crm alone | 23.2 s | 9.8 s | | | 69 s, 2 passed |
| 4, demo taken out for comparison, crm alone | **31.6 s, failed** | 10.0 s | | | 77 s, 1 passed, 1 failed |

   So the three files never passed in one single command on the final code; each passed on it.
4. `pnpm typecheck` (53 s), `pnpm lint` (26 s), `pnpm check` (91 s): exit 0 each. No server of mine is left running.

Also run, because they read the gallery, acme or the job worker: `e2e/live-data.spec.ts`, `signin.spec.ts`, `skeleton.spec.ts`: 12 passed, 130 s for the command.

## For S17b

- The demo leaves about 820 outbox events for acme (globex: about 136), which the worker reads when the browser suite starts. How long that takes was not measured.
- The long conversation is read, assigned to sales@, and ends with a member's message.
- The AI's settings are off, so a conversation's AI state is "off", or "paused" where a member answered in the last 24 hours.
- `inbox-demo.test.ts` takes about 20 s, nearly all of it making the demo.

## Existing code (rule 14)

No search: demo data on the platform's own functions. Nothing copied.

Deviations:

- **SQL in one place.** The server writes an answer's time as now. `setBack` moves it to the time of the story in one `commitChange` per answer, with SQL on `inbox_messages`, `inbox_threads` and `inbox_lead_state`: these tables have no store. The records themselves are changed through the record store. The demo also reads (never writes) one message count with SQL.
- Two files the brief does not name: `inbox-demo-data.mjs` and `local.mjs`.
- `pnpm db:migrate` is needed between `db:setup` and the first `seed` on an empty database, as before this step.
- The seed uses the local stack's `TENANT_SECRETS_KEYS` when none is set, because the test channel has a sealed secret.
- An acme seeded before keeps its old generic leads and bookings of 2030; the demo is added beside them (tried). A new database has none.
- The choices are in `docs/DECISIONS.md` (one line).

Skipped:

- Not run, as ordered: the full verify, K1, K2. `pnpm test:a11y` and the other browser files were not run either.
- Not checked: how the seeded inbox, conversation and meetings look in a browser (S17b), and that the three gallery pages show nothing when opened (their entries are in the menu: `signin.spec.ts` passed).
- No `docs/HUMAN_TODO.md` entry: nothing is needed from a person.

## In the main tree (added by the orchestrator, 24 December 2026)

Built in a side worktree, applied here on top of the reviewed steps before it. Browser project, all of `packages/runtime/test`, `packages/blocks/test`, `packages/i18n` and `apps/client/test`: Test Files 212 passed (212); Tests 3446 passed (3446);

Shell before: 325.44 kB. Shell after: 325.43 kB. At most 323.4 for the closed track (main alone at ad16bedf9 is 319.4); S18 brings it below that. Numbers further up are from before main was merged.
