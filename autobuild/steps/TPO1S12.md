# TPO1S12 · What must be gone: the entry before the row

## Outcome

No row with a life span can exist that the sweep of TPO1S12b does not know of, whatever dies or stands still between the two writes, and nobody can write one past that rule.

## Read

- autobuild/SPEC.md Q58.111; docs/design/part-58.md D24, 7.8 "Life spans"
- packages/db/migrations/platform/5805_post_expiries.sql and packages/db/test/post-platform.test.ts (TPO1S04: the put, `rev`, `put_at`); packages/server/src/posts/switches.ts (TPO1S10: two clocks)
- packages/db/src/tenant-db.ts lines 72 to 120 (the limit of a transaction) and 938 to 1042 (its timer, `statement_timeout`, the server's own end of an idle one)
- packages/db/src/logs-switch.ts lines 30 to 50 (the same kind of reasoning about time); packages/server/test/connectors/send/importers.test.ts (the form of the scan)

## Owns

- packages/server/src/posts/expiry.ts (`withExpiry`, `EXPIRY_TABLES`, `registerExpiry`, `registerExpiryKinds`); one export in packages/server/package.json, `./posts/expiry`, for the staff side; packages/server/test/posts/{expiry,expiry-writers}.test.ts

## Do not change

- 5805 (TPO1S04); packages/db; the fleet tick and everything else of the staff side (TPO1S12b).

## What to build

**`withExpiry(db, what, due, change)`** is the only way to write such a row (TPO2, TPO6, TPO7 import it). The put has committed **before** the tenant's change begins; when it fails, nothing is written. The put goes through `platformApi()` of the process: a client's worker or API may put, a process of the staff side gets 42501 (`erp_admin` may not call `post_expiry_put`) and so writes nothing. It fails with `TENANT_NOT_FOUND` for a company that is gone, and with the table's own refusal (23514, 23502) for an unknown `what` and an hour that is null or infinite. A company that takes no writes any more (`TenantMovingError`: a deletion has begun to remove, or a move) gets its entry and no row, which is harmless; the error goes on to the caller. It waits while a deletion of the company is under way: the two clocks below cover that wait.

**Why five minutes are enough, and what has to hold for it.** The sweep (TPO1S12b) deletes an entry without a row once its put is five minutes old. A writer that still commits after that leaves a row nobody ever looks for. So a row is written soon after its put or not at all:

- **Both clocks, `performance.now()` and `Date.now()`, are read before the put is sent**, not when its answer arrives: a process can stand still between the commit of the put and its answer (a hosted function is frozen for minutes), and would then count from the moment it woke.
- `apply` compares them **as its first step and again as its last**: when either says more than 60 s, or the wall clock went back, the change is given up (rolled back) and begins anew with a new put. The monotonic clock may stand still while a process is frozen, the wall clock can be set. After three times it fails like a put that rejects, with a fixed code. `change.apply` can therefore run more than once: say so where it is declared.
- **After the last step** the audit row, the events and the commit follow. A transaction lives 5 s in the API and 30 s in a worker (`setTransactionLimitMs`), by a timer of the process; when the process stands still, Postgres ends it, idle for the limit plus 2 s (`idle_in_transaction_session_timeout`). So with 30 s the row is committed or lost about two minutes after the put.
- `TENANT_TX_LIMIT_MS` can change that limit; tools set 0, which is none. **With 0 or more than 60,000 `withExpiry` refuses before the put.** A test holds that no `setTransactionLimitMs` in what we run (`src`, `apps`, `tools`; not the test files, which also try wrong values) sets more than 60,000.
- DECISIONS line: the rule, the five minutes and this reason.

**`EXPIRY_TABLES`** in the same file names the tables of each `what` (none yet). **Each must be `keep` or `transient` in `TENANT_TABLES`** (packages/db/src/tenant-tables.ts), a test holds it with a planted `restore`: a restore of one company would else bring back rows whose entry the sweep has raised or deleted, since it leaves `post_expiries` as it is. A scan in the form of `importers.test.ts` finds every write to one of them outside `withExpiry`, with planted cases (SQL text, Drizzle, a helper).

**`registerExpiry(what, { feature, tables, empty(db, { all }) })`**, once a name; `tables` must be those of `EXPIRY_TABLES`. `empty` works by the **row's own hour in the company's database**, never "everything of this kind because the entry is due"; with `all: true` it takes everything.
- **One call of `empty` is at most one slice**: one `commitChange`, at most 500 rows, counts only in its audit row, and it answers `{ emptied, more, earliest }`: how many it took, whether something it should take is left, and the earliest hour of the rows that stay (null: none). With nothing to take it writes nothing, no audit row either. The loop, its time and its limits are the caller's (TPO1S12b): only so can it give up on a database that hangs without counting a company with much to empty as silent. Write this contract as the comment of the type; TPO2, TPO6 and TPO7 build against it.
- **`registerExpiryKinds()`** is the one place where kinds are registered, once however often it is called; empty in this track, its comment says so. **Never in `registerPosts()`** (TPO1S08): that runs in the client's processes, and the sweep runs in the staff worker and the admin app, which would then know no kind, and only production would show it. The staff side calls it itself (TPO1S12b). `Plan changes needed:` tells TPO2, TPO6 and TPO7 to register there, and TPO2 that the bytes of a rendition stand in `files`, which is `restore`: a restore of one company can bring such a file back without its row in `post_renditions`, so its function has to find those too.
- The tests register a kind over a table of their own, through a seam that throws unless `APP_ENV` is `test`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S12 >> .tmp/verify-TPO1S12.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S12.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S12" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S12.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S12.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S07 and TPO1S07e; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S12: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Take the times step by step with a gate at each await of the writer, before the put and between its commit and its answer too: let the process stand still there for 6 minutes (wall clock moved, monotonic one not; then the other way round). Is there a way in which a row commits more than five minutes after `put_at`? Can `change` run twice and leave something of the first time?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S12.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S12.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the put rejects (an unknown company, an infinite hour, a process of the role `admin`) or hangs: `commitChange` was not called, no row
- **the process stands still for 10 minutes between the commit of the put and its answer**, and the entry is deleted meanwhile: a second put, and entry and row are there; the same between the answer and `apply`, and inside `apply`; the wall clock set back: a second put; three times: the fixed code, no row
- `TENANT_TX_LIMIT_MS` 0 and 60,001: refused, no entry; 60,000 and unset: written; a call `setTransactionLimitMs(90_000)` planted in the tree is found
- a kill after the put: an entry without a row; after the commit: both; a second `withExpiry` with a later hour: the entry keeps the earlier one
- the scan finds every planted write outside `withExpiry` and none in the tree; a kind registered twice, or with other tables than `EXPIRY_TABLES`: an error at the start; the kind of the tests with 1,201 rows due and one that is not: calls of 500, 500 and 201, `more` true, true, false, three audit rows, `earliest` the hour of the one left; a fourth call: 0, no audit row; a kill after the second: the next call goes on

## Out of scope

- The sweep, and what happens when a feature or a company goes (TPO1S12b); the functions for `comments`, `figures`, `renditions` (TPO6, TPO7, TPO2).
