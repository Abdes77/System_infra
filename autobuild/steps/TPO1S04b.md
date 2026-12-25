# TPO1S04b · The ceiling of costs in the database (5804)

## Outcome

The database holds one ceiling for all companies together, and two callers can never pass it. There is no reserve-and-settle in the
product yet; this is the first one.

## Read

- docs/design/part-58.md section 4 (5804) and section 8 "Costs"; autobuild/SPEC.md Q58.110
- packages/db/migrations/platform/4100_ads_pace.sql lines 92 to 250 (`ads_pace_take`: insert on conflict, `for update`, compare, the clock read after the lock) and 4101 (an id made by the caller, compare-and-set on it)
- what TPO1S04 added, in the same lists (`git show fdc83e19a`, and the commit of its review), first `post_expiry_put` in 5805 and its cases "a put that waited for …" in packages/db/test/post-platform.test.ts; packages/db/test/ads-managers-lock.ts (tests that share a closed list); packages/db/test/ads-pace.test.ts lines 190 to 330

## Owns

- packages/db/migrations/platform/5804_post_costs.sql; packages/db/src/{schema/platform,contract,platform-api}.ts; packages/db/test/{post-costs.test,post-costs-lock}.ts; one entry in each list TPO1S04 names, `packages/server/test/isolation/world.ts` included (`post_costs`, never `NOT_COMPARED`; the row it plants for each tenant is **settled and of a past month**, else `posts.status` of TPO1S10 counts it as not settled while its test runs beside it), and the rows `CF-TPO1-4` and `-5` of docs/THREAT_MODEL.md with their names in `ThreatRow`
- packages/server-admin/test/trials/lock-order.test.ts: one row of `post_costs` planted in the case TPO1S04 extended, and none left after the deletion

## Do not change

- 5800, 5805, 5806; `packages/server/src/**`.

## The contract

`post_cost_limits`, key `(purpose, month)`: `ceiling_micro_usd` (null: none), `used_micro_usd` (0), `rev`, `set_by`, `at`. **The one locked row.**
`post_costs`: `id`, `month`, `purpose` (`x`, `pictures`), `tenant_id`, `reserved_micro_usd`, `cost_micro_usd` (null until settled), `excess_micro_usd` (0; what the cost was above the reservation), `at`, `ended_at`. Index `(tenant_id)`, for the deletion of a company, and a partial one `(purpose, month) where cost_micro_usd is null`, for what TPO1S10 shows as not settled.

- `post_cost_begin(p_id uuid, p_tenant uuid, p_purpose text, p_micro_usd bigint) returns uuid`: the id, or null (over the ceiling, or none set).
- `post_cost_end(p_id uuid, p_tenant uuid, p_micro_usd bigint) returns boolean`: true once, false for a second end or another tenant's id.

Rules, each with its test:

- **One lock per purpose, taken before the month is read**: `pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('platform.post_costs:' || <purpose>, 0))`, **in begin, in end and in staff's change alike** (TPO1S10 writes the same text). There is no row of the
  purpose, only one for each month: without this lock a caller that waits over midnight decides on a month's row it never locked, and staff's 0 of 31 December is lost when January's row is copied from the ceiling before it.
  **Nothing computed before a wait is stored** (found in TPO1S04): an insert that waited for a row which was then deleted or undone stores the values from before the wait. So month, `at` and `ended_at` are read from `clock_timestamp()` in a statement after the last lock.
  **One lock order everywhere**: tenant (`for key share`, an unknown one raises), the purpose's lock, then the month, then the month's row (`for update`), then the ledger row. End finds purpose and month of its reservation without a lock first (they never change), then takes the locks in this order and reads the ledger row again.
- **Decided after the lock**: `(used + new <= ceiling) is true`, evaluated in a statement after `select … for update` of the month's row. In plpgsql
  `if used + new > null` is not true, so the plain comparison would let a missing ceiling through. No row, null and 0 all refuse.
- **`used` lives on the limit row** and never falls when ledger rows go: else deleting a company would open the ceiling again.
- **Month**: the UTC month of `clock_timestamp()` read after the lock, never `now()`, never a parameter, never the session's zone. A small function
  of a time gives it, `platform.post_month(pg_catalog.timestamptz)`, no definer, `set search_path = pg_catalog, platform, pg_temp`, granted to nobody (in `platform_api` `client-functions.test.ts` refuses it), tested at 2026-12-31T23:59:59.999Z and 2027-01-01T00:00:00Z.
- **The ceiling holds until it is changed**: the first begin of a month makes its row from the newest earlier one with `used` 0 and **its `rev` carried on**, so that what staff saw as the ceiling in force can still be changed under the `rev` they saw. The design's "per
  month" could also mean set anew each month; then X would stop on every first (DECISIONS line).
- **Unsettled counts in full, for ever**: no job frees it. End books `cost - reserved` on the row of the reservation's **own** month. **A cost above the
  reservation** is booked as it is, so that the figure stays true (the design, section 8, reserves "the most it can cost" and says nothing of a price above it), and the difference is written into `excess_micro_usd`, which the alert of TPO1S11 names.
- **The same call twice** (its answer was lost): the same id, tenant, purpose and amount answers the same id and counts once **while it is not settled**. The same id with anything else (another tenant, purpose or amount) raises,
  **and so does an id that is settled**: begin, end with 0, begin again would be a free pass over the ceiling.
- **A purpose outside the two raises in begin**, null and `X` too, before any lock: answered null, a misspelled one would look like a used up ceiling for ever.
- **Amounts**: null, 0, below 0 and above 1,000,000,000 raise in begin; null, below 0 and above 1,000,000,000,000 in end; 0 is allowed there (nothing was sent). Without the upper limit one mistake of unit closes the purpose for the month and breaks the safe-integer reading; what raises stays booked in full. A
  negative amount would lower `used`. `int8` arrives as text: read it with a safe-integer check.
- Both functions are for `erp_client` alone; no function
  raises a ceiling or answers an amount.
- Millionths of a US dollar are no tenant's money, so "minor units with a currency code" does not fit: the name of the column holds the unit (DECISIONS line).
- **End for a company deleted meanwhile raises**: the reservation stays in `used` in full, a cost above it is lost. Say so in the comment of the function: the caller counts it as booked and does not repeat it.
- **Tests share the ceiling of the whole test database.** The isolation input passes `k1-<tenant id>` as purpose, as those of `ads_manager_*` do, so it touches no real row; every test that sets a ceiling takes the lock of `post-costs-lock.ts` (form: `ads-managers-lock.ts`). The lock empties `post_cost_limits` only, never `post_costs`: a file deletes only the ledger rows of its own tenants.
- `RESTORE_OUTSIDE`, and the deletion after the tenant's own row, beside what TPO1S04 put there (`lockTenant` at the start of `deleteTenant` has waited for a begin or end under way): `post_costs`; `post_cost_limits` has no tenant.
- The frozen files: the two names join the list `FUNCTIONS` and the third answer of `grantees`, `erp_client`, which TPO1S04 made for exactly three names and now holds for five; docs/contracts/tenancy.md gets two rows in section 3 that end with "`EXECUTE`: `erp_client` only." Its clause 1.7 already covers "those §3 marks so" and stays. The record lines (`pnpm contract:record`) and both reports say so.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S04b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S04b.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S04b.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S04b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Try to pass the ceiling with your own script: calls at once, a kill between begin and commit, a rollback of the first, a deleted tenant, a change of month. Name the frozen files `packages/db/test/contract/platform-api.test.ts` and `docs/contracts/tenancy.md` by full path in your report.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S04b.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- connection 1 holds an open begin of 60,000 of 100,000; connection 2 with 60,000 **waits** (`wait_event_type = 'Lock'`), then gets null after a commit and an id after a rollback
- 50 callers of 15,000 at once under 120,000: exactly 8 ids, `used` 120,000; what is just left passes, one more does not
- begin, end with 0, begin with the same id: raises, `used` stays 0; the same after an end with the full amount; `picture`, null and `X`, and an id of tenant A under B: raise, no row
- only last month's row is there; staff's change to 0 is open on connection 1 (as TPO1S10 will write it), begin on 2 **waits**, and after the commit answers null; this month's row has the ceiling 0
- end one above the limit raises and changes nothing, the limit passes; a cost of 90 on a reservation of 60: `used` grows by 90 in all, `excess_micro_usd` is 30
- end twice, two ends at once, end with B's id under A, end over the new year: `used` is right in both months
- 40 pairs of begin and end in opposite order on two connections: no deadlock; tenant A used all of 100 and is deleted: its rows are gone, `used` is 100, B gets null
- `post-costs.test.ts` and `packages/server/test/isolation/platform-api.test.ts` together, 10 times: no failure
- `Pacific/Kiritimati` and `Etc/GMT+12` as the session's zone give the same month

## Out of scope

- The caller and the prices (TPO1S11), the staff procedure (TPO1S10); KPO15 (TPO1S09b).
