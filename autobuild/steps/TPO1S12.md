# TPO1S12 · What must be gone: the entry before the row

## Outcome

No row with a life span can exist that the sweep of TPO1S12b does not know of, whatever dies or stands still between the two writes, and nobody can write one past that rule.

## Read

- autobuild/SPEC.md Q58.111; docs/design/part-58.md D24, 7.8 "Life spans"
- packages/db/migrations/platform/5805_post_expiries.sql and packages/db/test/post-platform.test.ts (TPO1S04: the put, `rev`, `put_at`); packages/server/src/posts/switches.ts (TPO1S10: two clocks)
- packages/db/src/tenant-db.ts lines 72 to 120 (the limit of a transaction) and 936 to 1040 (its timer, `statement_timeout`, the server's own end of an idle one)
- packages/db/src/logs-switch.ts lines 30 to 50 (the same kind of reasoning about time); packages/server/test/connectors/send/importers.test.ts (the form of the scan)

## Owns

- packages/server/src/posts/expiry.ts (`withExpiry`, `EXPIRY_TABLES`, `registerExpiry`); packages/server/test/posts/{expiry,expiry-writers}.test.ts

## Do not change

- 5805 (TPO1S04); packages/db; the fleet tick and everything else of the staff side (TPO1S12b).

## What to build

**`withExpiry(db, what, due, change)`** is the only way to write such a row (TPO2, TPO6, TPO7 import it). The put has committed **before** the tenant's change begins; when it fails, nothing is written. The put goes through `platformApi()` of the process: a client's worker or API may put, a process of the staff side gets 42501 (`erp_admin` may not call `post_expiry_put`) and so writes nothing. It fails with `TENANT_NOT_FOUND` for a company that is gone, and with the table's own refusal (23514, 23502) for an unknown `what` and an hour that is null or infinite. It waits while a deletion of the company is under way: the two clocks below cover that wait.

**Why five minutes are enough, and what has to hold for it.** The sweep (TPO1S12b) deletes an entry without a row once its put is five minutes old. A writer that still commits after that leaves a row nobody ever looks for. So a row is written soon after its put or not at all:

- **Both clocks, `performance.now()` and `Date.now()`, are read before the put is sent**, not when its answer arrives: a process can stand still between the commit of the put and its answer (a hosted function is frozen for minutes), and would then count from the moment it woke.
- `apply` compares them **as its first step and again as its last**: when either says more than 60 s, or the wall clock went back, the change is given up (rolled back) and begins anew with a new put. The monotonic clock may stand still while a process is frozen, the wall clock can be set. After three times it fails like a put that rejects, with a fixed code. `change.apply` can therefore run more than once: say so where it is declared.
- **After the last step** the audit row, the events and the commit follow. A transaction lives 5 s in the API and 30 s in a worker (`setTransactionLimitMs`), by a timer of the process; when the process stands still, Postgres ends it, idle for the limit plus 2 s (`idle_in_transaction_session_timeout`). So with 30 s the row is committed or lost about two minutes after the put.
- `TENANT_TX_LIMIT_MS` can change that limit; tools set 0, which is none. **With 0 or more than 60,000 `withExpiry` refuses before the put.** A test holds that no `setTransactionLimitMs` in the tree sets more than 60,000.
- DECISIONS line: the rule, the five minutes and this reason.

**`EXPIRY_TABLES`** in the same file names the tables of each `what` (none yet), and a scan in the form of `importers.test.ts` finds every write to one of them outside `withExpiry`, with planted cases (SQL text, Drizzle, a helper).

**`registerExpiry(what, { feature, tables, empty(db, { all, left }) })`**, once a name; `tables` must be those of `EXPIRY_TABLES`. `empty` answers `{ more, earliest }` and empties by the **row's own hour in the company's database**, never "everything of this kind because the entry is due", in slices, each its own
`commitChange` with counts only; with `all: true` everything. TPO1S12b calls it. No kind is registered in this track; the tests register one over a table of their own.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S12.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S12.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S12.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S12: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Take the times step by step with a gate at each await of the writer, before the put and between its commit and its answer too: let the process stand still there for 6 minutes (wall clock moved, monotonic one not; then the other way round). Is there a way in which a row commits more than five minutes after `put_at`? Can `change` run twice and leave something of the first time?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S12.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the put rejects (an unknown company, an infinite hour, a process of the role `admin`) or hangs: `commitChange` was not called, no row
- **the process stands still for 10 minutes between the commit of the put and its answer**, and the entry is deleted meanwhile: a second put, and entry and row are there; the same between the answer and `apply`, and inside `apply`; the wall clock set back: a second put; three times: the fixed code, no row
- `TENANT_TX_LIMIT_MS` 0 and 60,001: refused, no entry; 60,000 and unset: written; a call `setTransactionLimitMs(90_000)` planted in the tree is found
- a kill after the put: an entry without a row; after the commit: both; a second `withExpiry` with a later hour: the entry keeps the earlier one
- the scan finds every planted write outside `withExpiry` and none in the tree; a kind registered twice, or with other tables than `EXPIRY_TABLES`: an error at the start

## Out of scope

- The sweep, and what happens when a feature or a company goes (TPO1S12b); the functions for `comments`, `figures`, `renditions` (TPO6, TPO7, TPO2).
