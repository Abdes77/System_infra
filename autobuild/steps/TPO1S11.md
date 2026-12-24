# TPO1S11 · Ceiling of costs: the reservation in the door, and staff's side

## Outcome

Nothing that costs the owner's company money leaves without a reservation under staff's ceiling, reads included. Without a ceiling nothing leaves.

## Read

- autobuild/SPEC.md Q58.110; docs/design/part-58.md section 8 "Costs", 14.3 screen 8
- packages/posts/src/rules.ts around line 142 (`price`), rules/x.json; packages/server/src/posts/transport.ts; 5804 and packages/db/test/post-costs.test.ts
- packages/api-contract-admin/src/posts.ts, packages/server-admin/src/procedures/posts.ts (TPO1S10)

## Owns

- packages/server/src/posts/costs.ts; the reservation in posts/transport.ts; packages/server/test/posts/costs.test.ts
- `posts.costs.set` and the costs in `posts.status`: packages/api-contract-admin/src/posts.ts, packages/server-admin/src/procedures/posts.ts, packages/server-admin/test/posts/costs.test.ts and the lists of procedures TPO1S10 names; one alert rule

## Do not change

- 5804; packages/posts/** (the prices). If one is wrong, report it and stop.

## What to build

- **The door reserves, not its callers.** In `transport.ts`, for a network whose `price` is not null: after all checks and the slot, right before the request leaves,
  `post_cost_begin` with a new id; then the request; then `post_cost_end`. Every request is one reservation: each page of a list, the repeat after a 401, `found`,
  `add` (it asks again), `test`, the check, a look.
- Each operation of a wire has a class of price (`post`, `postWithLink`, `read`); one without is `not_sent`, `cost_unknown`.
- `begin` answers null, throws or takes over 2 s: `not_sent`, `cost_ceiling`. `end`: the price for `answered`; **the full amount for `lost`**, a timeout or a 5xx (no end at all
  counts the same); 0 only when nothing was sent.
- Both run by themselves, never inside a tenant's or another platform transaction: the row is shared by all companies.
- Whole millionths of a US dollar from the rule file to SQL, anything computed rounded up, no floating point on the way.
- The ceiling is no dead sign-in: a channel that could not be checked stays `active`, no notice, the list says `not_checked`.
- No network that posts today has a price (X comes with TPO15): test with a pretended network that has one. `pictures` uses the same functions (TPO13).
- **Staff**: `posts.costs.set({ purpose, ceilingMicroUsd: whole number from 0 or null, rev })`, `posts.manage`: changes only the ceiling, under `rev` (`CONFLICT`), with its audit row in
  the same transaction, never `used`. Below `used` it refuses the next begin at once: nothing caches it. `posts.status` adds per purpose: ceiling, used, of it not settled, the
  month, `rev`; no company's figure.
- A real cost above its reservation raises a staff alert (`docs/HOWTO.md`, "Add an alert rule").

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S11.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S11.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S11.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S11: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Fable, because this limits money (`autobuild/COORDINATION.md` section 13). Find a request to a network with a price that leaves without a reservation, a way to settle less than was spent, and two calls that pass together. Look at 5804 again together with its caller.
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S11.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.
- When Fable stands above 70 % of its use, this review runs on Opus at high and `autobuild/FABLE_OWED.md` gets a line with the step and its commits.

## Done when

- a read costs 5,000, the ceiling is 12,000: `found`, `add`, `test`, the check and a look each write one row, and the third read is not sent; a paged answer writes one row a page
- no row, a null, 0, an error and a hang of `begin`: the pretended network counts 0 requests
- a process killed after `begin`, after the request arrived, and after the answer: `used` is the reserved amount each time; the network's own bill is at most `used`, `used` at most the ceiling
- the ceiling set beside 20 begins: `used` never above the one in force at its begin; two staff members with the same `rev`: one `CONFLICT`
- every operation of every registered wire with a price has a class
- `support` reads and gets `FORBIDDEN` from `posts.costs.set`

## Out of scope

- KPO15 (TPO1S09b); the page (TPO1S17); limits per company (TPO15).
