# TPO1S11 · Ceiling of costs: the reservation in the door

## Outcome

Nothing that costs the owner's company money leaves without a reservation under staff's ceiling, reads included. Without a ceiling nothing leaves.

## Read

- autobuild/SPEC.md Q58.110; docs/design/part-58.md section 8 "Costs", 14.3 screen 8
- packages/posts/src/rules.ts around line 146 (`price`), rules/x.json; packages/server/src/posts/transport.ts; 5804 (all of it, its comments too), packages/db/test/{post-costs.test,post-costs-lock}.ts
- packages/server/src/connectors/send/index.ts: `beforeAttempt`, `afterAttempt` (TPO1S01) and their `purpose` (TPO1S01b); docs/HOWTO.md, "Add an alert rule"; packages/server-admin/src/experiments/figures.ts (`figuresMissingRule`: a rule that stands outside fleet/)

## Owns

- packages/server/src/posts/costs.ts; the two hooks in posts/transport.ts; three points in posts/seams.ts; packages/server/test/posts/costs.test.ts
- two alert rules: packages/server-admin/src/posts/alert.ts, their lines where the rules are listed, packages/server-admin/test/posts/alert.test.ts; their texts in packages/server-admin/src/fleet/locales/en.json; both stand in `FLEET_RULES` between `experiment_figures_missing` and `ads_wrong_account`, which `ads-rules.test.ts` pins as the last
- the tests that hold the list of rules, two more in each: packages/server-admin/test/fleet/alert-rules.test.ts (the table and `units`: 13 on `main` 44bf6a0d12, so 15), test/fleet/text.test.ts (`RULES`: both, and every param stands in the text), test/lifecycle/alert-rules.test.ts (`units` and its comment: 20 there, so 22)

## Do not change

- 5804, `posts.costs.set` and `posts.status` (TPO1S10), packages/posts/** (the prices), connectors/send/**. If one is wrong, report it and stop.

## What to build

- **The door reserves, not its callers.** For a network whose `price` is not null, `beforeAttempt` of both doors (after all checks and the slot, right before the request leaves) calls `post_cost_begin`
  with a new id, `afterAttempt` calls `post_cost_end`. **The order in `beforeAttempt`: the channel's row, the reservation, the switch last**, so that no answer of the switch is older than ten seconds when the request leaves. When the switch then says off, nothing leaves, and
  `beforeAttempt` ends the reservation itself with 0: after a refusal the sender calls no `afterAttempt`, so whoever reserved gives it back. **The same when the switch throws or does not answer within its 2 s**: every way out of `beforeAttempt` after a successful `begin` but `null` ends with 0. `afterAttempt` hears `answered`, `lost` or `not_sent` once for each attempt that passed;
  `lost` holds too many redirects and errors without a code too, and is booked in full. **`purpose` says which attempt it is**: the class of the operation is for `request`; the read of a Page's token (`page_token`) is a `read`, and an answered one never counts as the operation carried out. **One reservation per attempt**: each page of a list, the repeat after a 401, `found`, `add` (it asks again), `test`, the check, a look.
- The amount is the class of price that `requests.ts` gives the operation (TPO1S07d: `post`, `postWithLink`, `read`; **the higher price whenever it is not certain that no link is in it**); an operation without one is `not_sent`, `cost_unknown`.
- **A read is paid for each thing the answer brings, not for each request** (X: "Charged per resource returned in the response"; a post is paid for each request). So `price.read` is the price of **one row**, and a read reserves it **times the most rows this request can bring**: a closed table in costs.ts, by network and operation; no line there: `not_sent`, `cost_unknown`. It is ended with the full reservation when it was answered: nobody counts the rows here, so `used` can stand above the bill, never below. The read of a Page's token is one row. The table is empty in this track; the test network's lines come through the seam `costRows` (1 row, and 100 in one case). 5804 takes it: at most
  1,000,000,000 a reservation, which is 200,000 posts at X's price. `Plan changes needed:` tells TPO15: its lines of the table, each with the number the wire writes into the request; X takes 10,000 for a user (`accounts`, `facts` probably) and 10,000 for a delete, which the rule file does not hold; and whether an answer's own rows should settle the read, since 100 reserved for 3 returned uses up a ceiling fast.
- `begin` answers null, throws or takes over 2 s: `not_sent`, `cost_ceiling`. **A begin whose answer is lost or late may still have booked: the booking stays in full.** That is the safe side: `used` can stand above what was spent, never below it. Nobody guesses an end for it; it shows under "not
  settled" (DECISIONS line). An `end` that raises (`TENANT_NOT_FOUND`: the company was deleted meanwhile; P0002: the row of its month is gone, which only a change by hand can do; any other) has settled nothing: it counts as booked in full, is not repeated, and leaves one log line with our id. `end` answers false for what is settled already: nothing to do.
  **`end` is waited for at most 2 s too, in `afterAttempt` and in `beforeAttempt`**: the sender waits for `afterAttempt` before it gives the answer on, and a job killed there would lose the id of a post that is public. Then the call goes on, with one log line with our id; a later answer or error of it is caught and changes nothing here. **What becomes of the reservation**: either the `end` still arrives and settles it, or it stays unsettled and counts in full for ever, shown under "not settled". `used` is then at most too high, by what the attempt cost less than reserved: nothing for an answered call, the whole amount for one that did not leave. Never too low, unless the cost was above the reservation, which no price of this step can be (TPO13: a picture's can; say so under `Plan changes needed:`). `end`: the price for `answered`, also with 401; **the full amount for `lost`**, a timeout or a 5xx (no end at all
  counts the same); 0 only when **this attempt** did not leave. The answer of the whole call does not say that: after a 401 whose renewal fails it is `not_sent`, and one request was sent.
- **`begin` and `end` are each a call of its own, never inside a tenant's or another platform transaction, and never two purposes in one**: they lock the company, the purpose, the id, the month's row and the ledger's row, in this order, and the purpose and the month are everybody's. Two transactions that take two purposes the other way round would stand in a ring. Say so where `costs.ts` calls them.
- Whole millionths of a US dollar from the rule file to SQL, anything computed rounded up, no floating point on the way.
- The ceiling is no dead sign-in: a channel that could not be checked stays `active`, no notice, the list says `not_checked`.
- No network that posts today has a price (X comes with TPO15): test through `setPostNetworkForTests` (TPO1S07d) with `x`, a price and `vendor: 'meta'`, and with a pace scope of its own for each case. `pictures` uses the same functions (TPO13).
- **Alert `post_cost_excess`**: a real cost above its reservation (`excess_micro_usd` above 0, TPO1S04b). One condition for each purpose and month, key `<code>:<purpose>:<month>`, with the sum of the excess, **for the month now and the one before (UTC) only**: an alert closes when its rule no longer names its key, and settled rows stay, so without this it would stand open for ever.
- **Alert `post_expiry_overdue`** (critical, of a company, every 300 s): an entry of `platform.post_expiries` with `due_at` more than 6 hours ago **and `put_at` more than an hour ago**, key with company and kind: a database that is away for hours, or a kind the staff side has no function for, and the law's hour passes unseen (TPO1S12b reports each failure, but nobody is alerted). Without `put_at` every busy company would raise it: its `due_at` is never raised, though its rows are gone (CF-TPO1-2). So a company that is put all the time and whose emptying fails is not covered: say so in the comment. The two times are ours (DECISIONS line). It closes when the entry is raised or gone.
- Both rules take the time from `ctx.now` and keep to `ctx.tenantIds` when it is given: the tests of the list evaluate every rule at a time years away over the shared database, where other files have such rows.
- Every test file that sets a ceiling, or reserves under one, holds `withPostCosts()` of post-costs-lock.ts from `beforeAll` (120 s) to `afterAll`.
- Seams in `postSeams`: `costBegin`, `costEnd`, `costRows` (TPO1S09b uses all three).

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S11 >> .tmp/verify-TPO1S11.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S11.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S11" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S11.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S11.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S09d and TPO1S13; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S11: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. This limits money. Find a request to a network with a price that leaves without a reservation, a way to settle less than was spent, and two calls that pass together. **5804 is yours too**: when TPO1S04b was reviewed nothing called it yet. Read its commits (`git log --oneline --grep '^TPO1S04b'`) and try the ceiling with a script of your own: calls at once, a kill between begin and commit, a rollback of the first, a deleted tenant, a change of month.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S11.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S11.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- a read of 1 row costs 5,000, the ceiling is 12,000: `found`, `add`, `test`, the check and a look each write one row in the ledger, and the third read is not sent; a paged answer writes one a page; **with 100 rows a request: 500,000 reserved and booked, under a ceiling of 499,999 not sent**; an operation without a line in the table: `cost_unknown`, nothing at the gate
- no row, a null, 0, an error and a hang of `begin`: the pretended network counts 0 requests
- the switch goes off while `begin` is waited for (1.9 s, the answer before it 9 s old): nothing leaves, the reservation is ended with 0; the same when the switch throws or hangs after `begin`
- a `begin` held for 3 s, then let go: 0 requests, `cost_ceiling`, `used` is the reserved amount and stays; an `end` that raises (the company deleted; the row of its month taken away, P0002) is not repeated, the call goes on; **an `end` that hangs: a publish is `answered` with its id within 3 s, the row stays unsettled, `used` the reserved amount; let go afterwards, it settles; the same at the 0 of `beforeAttempt`**, and its late rejection ends no process
- 401, then the renewal is refused: the first attempt is booked in full; 401, then a repeat: two reservations
- a process killed after `begin`, after the request arrived, and after the answer: `used` is the reserved amount each time; the network's own bill is at most `used`, `used` at most the ceiling
- every operation of a wire with a price either has a class or is `cost_unknown` with nothing at the gate; the report lists the second kind under `Plan changes needed:` for TPO15
- a cost above its reservation: one alert with the excess, `used` stays true; the same row two months later: closed; an entry overdue for 7 hours: one alert, with a put half an hour ago none, raised by the sweep: closed

## Out of scope

- KPO15 (TPO1S09b); the page (TPO1S17); limits per company (TPO15).
