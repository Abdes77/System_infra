# TPO1S11 · Ceiling of costs: the reservation in the door

## Outcome

Nothing that costs the owner's company money leaves without a reservation under staff's ceiling, reads included. Without a ceiling nothing leaves.

## Read

- autobuild/SPEC.md Q58.110; docs/design/part-58.md section 8 "Costs", 14.3 screen 8
- packages/posts/src/rules.ts around line 142 (`price`), rules/x.json; packages/server/src/posts/transport.ts; 5804 and packages/db/test/post-costs.test.ts
- packages/server/src/connectors/send/index.ts: `beforeAttempt`, `afterAttempt` (TPO1S01) and their `purpose` (TPO1S01b); docs/HOWTO.md, "Add an alert rule"

## Owns

- packages/server/src/posts/costs.ts; the two hooks in posts/transport.ts; two points in posts/seams.ts; packages/server/test/posts/costs.test.ts
- one alert rule: packages/server-admin/src/posts/alert.ts, its line where the rules are listed, packages/server-admin/test/posts/alert.test.ts; its row in packages/server-admin/test/fleet/alert-rules.test.ts, which compares the whole list, and its text in packages/server-admin/src/fleet/locales/en.json; the rule stands **before** `ads_wrong_account`, which `ads-rules.test.ts` pins as the last

## Do not change

- 5804, `posts.costs.set` and `posts.status` (TPO1S10), packages/posts/** (the prices), connectors/send/**. If one is wrong, report it and stop.

## What to build

- **The door reserves, not its callers.** For a network whose `price` is not null, `beforeAttempt` of both doors (after all checks and the slot, right before the request leaves) calls `post_cost_begin`
  with a new id, `afterAttempt` calls `post_cost_end`. **The order in `beforeAttempt`: the channel's row, the reservation, the switch last**, so that no answer of the switch is older than ten seconds when the request leaves. When the switch then says off, nothing leaves, and
  `beforeAttempt` ends the reservation itself with 0: after a refusal the sender calls no `afterAttempt`, so whoever reserved gives it back. **The same when the switch throws or does not answer within its 2 s**: every way out of `beforeAttempt` after a successful `begin` but `null` ends with 0. `afterAttempt` hears `answered`, `lost` or `not_sent` once for each attempt that passed;
  `lost` holds too many redirects and errors without a code too, and is booked in full. **`purpose` says which attempt it is**: the class of the operation is for `request`; the read of a Page's token (`page_token`) is a `read`, and an answered one never counts as the operation carried out. **One reservation per attempt**: each page of a list, the repeat after a 401, `found`, `add` (it asks again), `test`, the check, a look.
- The amount is the class of price that `requests.ts` gives the operation (TPO1S07d: `post`, `postWithLink`, `read`; **the higher price whenever it is not certain that no link is in it**); an operation without one is `not_sent`, `cost_unknown`.
- `begin` answers null, throws or takes over 2 s: `not_sent`, `cost_ceiling`. **A begin whose answer is lost or late may still have booked: the booking stays in full.** That is the safe side: `used` can stand above what was spent, never below it. Nobody guesses an end for it; it shows under "not
  settled" (DECISIONS line). An `end` that raises (the company was deleted meanwhile) counts as booked in full and is not repeated. `end`: the price for `answered`, also with 401; **the full amount for `lost`**, a timeout or a 5xx (no end at all
  counts the same); 0 only when **this attempt** did not leave. The answer of the whole call does not say that: after a 401 whose renewal fails it is `not_sent`, and one request was sent.
- Both run by themselves, never inside a tenant's or another platform transaction: the row is shared by all companies.
- Whole millionths of a US dollar from the rule file to SQL, anything computed rounded up, no floating point on the way.
- The ceiling is no dead sign-in: a channel that could not be checked stays `active`, no notice, the list says `not_checked`.
- No network that posts today has a price (X comes with TPO15): test through `setPostNetworkForTests` (TPO1S07d) with `x`, a price and `vendor: 'meta'`, and with a pace scope of its own for each case. `pictures` uses the same functions (TPO13).
- A real cost above its reservation (`excess_micro_usd` above 0, TPO1S04b) raises a staff alert that names purpose, month and the excess.
- Seams for TPO1S09b in `postSeams`: `costBegin`, `costEnd`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S11.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S11.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S11.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S11: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Fable, because this limits money (`autobuild/COORDINATION.md` section 13). Find a request to a network with a price that leaves without a reservation, a way to settle less than was spent, and two calls that pass together. **5804 is yours too**: TPO1S04b was reviewed on Opus because nothing called it yet. Read its commits (`git log --oneline --grep '^TPO1S04b'`) and try the ceiling with a script of your own: calls at once, a kill between begin and commit, a rollback of the first, a deleted tenant, a change of month.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S11.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.
- When Fable stands above 70 % of its use, this review runs on Opus at high and `autobuild/FABLE_OWED.md` gets a line with TPO1S11 and its commits.

## Done when

- a read costs 5,000, the ceiling is 12,000: `found`, `add`, `test`, the check and a look each write one row, and the third read is not sent; a paged answer writes one row a page
- no row, a null, 0, an error and a hang of `begin`: the pretended network counts 0 requests
- the switch goes off while `begin` is waited for (1.9 s, the answer before it 9 s old): nothing leaves, the reservation is ended with 0; the same when the switch throws or hangs after `begin`
- a `begin` held for 3 s, then let go: 0 requests, `cost_ceiling`, `used` is the reserved amount and stays; an `end` that raises is not repeated
- 401, then the renewal is refused: the first attempt is booked in full; 401, then a repeat: two reservations
- a process killed after `begin`, after the request arrived, and after the answer: `used` is the reserved amount each time; the network's own bill is at most `used`, `used` at most the ceiling
- every operation of a wire with a price either has a class or is `cost_unknown` with nothing at the gate; the report lists the second kind under `Plan changes needed:` for TPO15
- a cost above its reservation: one alert with the excess, `used` stays true

## Out of scope

- KPO15 (TPO1S09b); the page (TPO1S17); limits per company (TPO15).
