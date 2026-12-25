# TPO1S10 · Switches and the ceiling: staff procedures, and the reader

## Outcome

Staff can stop posting for everyone, for one network or for one company, and it holds within ten seconds; when the switch cannot be read,
nothing is sent. Staff set the ceiling of costs.

## Read

- docs/design/part-58.md section 10 (row "Off without a deployment"), 14.3 screen 8; autobuild/SPEC.md Q58.109, Q58.110; 5800, 5806 (TPO1S04), 5804 (TPO1S04b: the text of `post_cost_begin` whole) and packages/db/test/post-costs-lock.ts; `post_switch` in packages/db/src/platform-api.ts
- packages/server-admin/src/procedures/experiments.ts lines 550 to 612 (`switchScope`, `experimentsSwitch`: the model) and packages/db/migrations/platform/4302_experiments_staff_permissions.sql
- packages/db/src/logs.ts around line 134 (an answer with an age); packages/server/src/experiments/open.ts around line 172 (what **not** to copy)
- docs/HOWTO.md: "Add a staff permission"; packages/api-contract-admin/src/roles.ts, contract.ts (search `experiments`); packages/server-admin/src/audit.ts (`READ_ONLY_PROCEDURES`)

## Owns

- packages/server/src/posts/switches.ts; packages/server/test/posts/switches.test.ts
- packages/api-contract-admin/src/posts.ts, one line in contract.ts, roles.ts; packages/server-admin/src/procedures/posts.ts and its lines in procedures/index.ts, audit.ts; packages/db/migrations/platform/5807_posts_staff_permissions.sql
- `packages/db/test/platform/staff-roles.test.ts` and `tools/seed/platform.test.ts`: `posts.read` and `posts.manage` join `OWNER_BY_DEFINITION` at its end (no migration writes them into the owner's row). In the first file the case that replays the files after 1200 runs 5807 too, last (names `support` lacks: one more; its version 6 becomes 7), and 5807 gets a `describe` of its own in the form of the one for 3310 there: `support` gets the name once, a second run changes nothing, an edit of `support` is kept, `owner` and a role of staff's own stay as they are; one case in packages/server-admin/test/trials/lock-order.test.ts
- packages/api-contract-admin/test/contract.test.ts: the group `posts` (in the title of its case and in the list) and `posts.read` of `support` join its lists; in `STAFF_PERMISSIONS` the two names stand before `advertising.read`, because the test pins the last three
- packages/server-admin/test/posts/{switch,costs}.test.ts; rows in test/staff-roles/matrix.test.ts, test/gate/gate.test.ts, test/overrides/no-record-data.test.ts, test/coverage.test.ts (`posts.manage` joins the permissions `support` lacks) and the texts of the permissions in every locale
- These tests share the whole test database: `costs.test.ts` holds the lock of `packages/db/test/post-costs-lock.ts` while it sets a ceiling; `posts.switch` for `all` and `network:*` is tested in a transaction that is rolled back, with the seam of `packages/server-admin/test/experiments/procedures.test.ts` ('switches everything off and on again'); its audit writer is replaced there, since it would wait for that transaction. The tests that call every procedure with an input made from its schema (coverage, gate, matrix, no-record-data) run what is valid: none of them may store a switch or a ceiling, so give the two writing procedures an input they refuse there, as `REFUSED_SETTINGS` of `test/record-type-moves/inputs.ts` does

## Do not change

- 5800 and 5804 (TPO1S04, TPO1S04b). If one is wrong, say so in the report and stop.

## What to build

**The reader**, `isPostingOff(tenantId, network): Promise<boolean>`:

- An answer is used for less than 10 s counted from the **start** of its read, **by a monotonic clock** (`performance.now()`), and only while the wall clock agrees (`now >= at && now - at < 10_000`): a wall clock set back by 9 s would make an answer live 19 s, and a process
  that was frozen can wake with a monotonic clock that stood still. One of the two says no: read again.
- An error, no answer within 2 s, or anything but a boolean is **off** and is not kept: the next call reads again. `platformApi().post_switch` already answers off for anything but a clear `false`, but **a failed call throws**: the reader catches it, and `isPostingOff` itself never rejects. Never the old answer on an error, as
  `experiments/open.ts` does.
- **One read at a time** for each company and network: who comes meanwhile shares it, each waiting at most 2 s from its own start. An answer that comes later counts for nobody and is not kept. A read still running after 10 s no longer holds up a new one. Else 100 sends
  on a hanging database open 100 reads.
- **The bound of ten seconds runs to the moment the request leaves**: the doors ask the switch last, after status and reservation (TPO1S07, TPO1S11). Say so in the comment of the function.
- It says no reason. Off or not readable makes a call `not_sent` with `switched_off`; it never turns a channel and sends no notice.
- A removal does not pass a switch either: the design lets it pass a missing feature, not a switch (7.3, 14.4: what is public is then taken off at the
  network) (DECISIONS line).

**Staff**: permissions `posts.read` and `posts.manage`; `support` gets `posts.read` by 5807 and in `STAFF_ROLES`, in the same change.

- Staff read and write the tables of 5800, 5804 and 5806 directly: `erp_admin` may call none of their functions.
- `posts.switch({ scope, off, reason })`, `posts.manage`: `all`, `network:<one of the seven>`, `tenant:<id>` in lower case; reason 3 to 500 characters; the row and its audit row in one transaction; `at` is `clock_timestamp()`, also when the row was there.
  For `tenant:<id>` that transaction first calls `lockTenant(tx, id, 'no key update')` (packages/server-admin/src/tenant-lock.ts: the one lock order of staff transactions, and not the `for key share` of the model); null is `NOT_FOUND`. It holds up no send: the functions of 5804 and 5805 ask for `key share`, which passes beside it.
- The inputs of `posts.switch` and `posts.costs.set` are `z.strictObject`, as in packages/api-contract-admin/src/intake-profiles.ts: the audit keeps the raw request, so a member nobody knows would be stored there.
- **Both take `staffId`, required: who typed it.** When the session is another's by now (two people, one browser), the answer is `CONFLICT` `other_staff` before anything is written, in the form of `support.start` (packages/server-admin/src/procedures/support.ts lines 127 to 132; on `main` since 25 December): else an emergency stop or a ceiling is kept as somebody else's.
  `CONFLICT` always carries its reason, `other_staff`, `stale` (another `rev`) or `month_over`, since the page of TPO1S17 answers each in another way.
- `posts.status()`, `posts.read`, in `READ_ONLY_PROCEDURES`: the switches in force, and per network whether it is configured and since when that is
  known (5806; no row: not known yet); **how many companies** posting is on for, in all and per network, counted from their features (staff cannot see channels), for the question before a switch
  (design 14.3, screen 8); per purpose ceiling, used, of it not settled, the month, `rev`; no company's figure. **`month` is always the one now**: without its row, `used` is 0 and ceiling and `rev` are those of the newest earlier row; without any row the ceiling is null and `rev` 0, and `posts.costs.set` with `rev` 0 makes the first row. **An addition**: the spec names two writing procedures and a page that shows more (DECISIONS line).
- `posts.costs.set({ purpose, month, ceilingMicroUsd: whole number from 0 or null, rev })`, `posts.manage`: **`month` is the one the page showed**. It takes the purpose's lock of 5804 with the same key, `pg_advisory_xact_lock(hashtextextended('platform.post_costs:' || <purpose>, 0))`, before anything of the month is read; not the lock on an id, and no row of `platform.post_costs`. Then it reads the month from `clock_timestamp()` (UTC, the same expression as in `platform.post_month`, which nobody may call),
  makes the month's row as `post_cost_begin` makes it when it is missing (the newest earlier one, `used` 0, its `rev`, on conflict nothing), locks it (`for update`) and reads the month once more: when it changed in the wait, the answer is `month_over`. It writes only that row; `rev` is at least 1 in the table, so the first one ever has 1. Its transaction begins with `set local idle_in_transaction_session_timeout = '5s'`: every request that costs waits for this lock, and a function that is killed in between would keep it. Another `month` than the one now is `CONFLICT`: else a 0 pressed after midnight on a page of 31 December would change December and leave January running. It changes only the ceiling, never `used`, under `rev` (`CONFLICT`), with its audit row in the same transaction.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S10 >> .tmp/verify-TPO1S10.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S10.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S10" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S10.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S10.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S14 and TPO1S01b; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S10: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. This adds staff permissions and sets a limit of money. Look for a way in which an error, a hang or a strange answer counts as "on", and for one in which `used` falls. Check with the matrix that `support` can read and gets `FORBIDDEN` from the two others.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S10.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S10.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- with fake clocks, both: read at 0 s, the database away (the call throws): 9.9 s is used, 10.0 s is off, no rejection; back: read at once; a hanging read is off within 2 s; the wall clock set back by an hour, and by 8.9 s after 9 s, and a monotonic clock that stood still for an hour read anew
- 100 calls with a read that hangs: one read, 100 times off, its late "on" is used by nobody
- `network:facebok` is `VALIDATION`, an unknown tenant `NOT_FOUND`, an upper-case id is stored in lower case or refused; no row from a refusal; both procedures with another's `staffId`: `CONFLICT` `other_staff`, without one: `VALIDATION`, no row and no audit row
- a company's deletion under way, then its switch: `NOT_FOUND` and no row; the switch under way, then the deletion: both end, no row is left (`interleaved` in lock-order.test.ts; its `it.each` sends `tenantId`, which this input refuses)
- the audit row fails: no switch and no ceiling is stored; two staff members with the same `rev`: one `CONFLICT`; the ceiling set beside 20 begins: `used` never above the one in force at its begin; the month changes while `posts.costs.set` waits for the lock: `month_over`, no row changed
- only last month's row, or none at all: `posts.status`, then `posts.costs.set` with what it answered, succeeds
- the page of last month (only its row is there, `rev` right): `CONFLICT`, no row changed; set to 0 beside the first begin of a month, in both orders: the month's ceiling is 0, and a begin after it gets null
- the staff matrix covers the three procedures; the counts of companies are right for a feature of a plan, one given and one taken by staff

## Out of scope

- Asking the switch before a request (TPO1S07); the reservation (TPO1S11); the page (TPO1S17).
