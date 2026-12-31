# TS7ES03b · The region store: usage, what is owed to the control plane, shared data, cleaning

## Outcome
The home database counts usage, keeps what still has to be reported until it was taken, holds platform data of no tenant, and cleans itself (Q31.62; design 2.27, 2.29, 3.5).

## Read
- autobuild/SPEC.md "Corrections" C5 to C8, C23, C26; docs/design/part-31.md 2.27, 2.29, 3.5
- packages/db/migrations/tenant/3121_region_store.sql and autobuild/reports/TS7ES03a.md; `usage_add`, `usage_now` (0620), and TS7ES02c's `region_report`
- packages/db/test/regions/{store,store-catalog}.test.ts

## Owns
- packages/db/migrations/tenant/3125_region_store_functions.sql; packages/db/test/regions/store-usage.test.ts (new), store-catalog.test.ts; packages/db/test/client-role.extras.json; packages/server/test/isolation-inputs/definer-functions.ts (an entry per function: definer-temp-types.test.ts fails without); docs/DECISIONS.md

## Do not change
- 3121 and every other migration; packages/*/test/contract/**

## Interfaces
By the rules for functions of TS7ES03a (search path, grant, tenant set and put back, `directory` for many tenants):
- `usage_add(p_batch jsonb)` as `platform_api.usage_add`, into `usage`, with `set` kept (each count of a `set` metric empties `pushed`, also an equal one, so that it is reported whatever the platform holds by then); rows in the order of the key, as rule 9 of `apply` takes them, else one of the two is ended and its counts are lost; an item below 0 is `INVALID_BATCH`: a total only grows, and `region_report` would refuse the whole report for it
- `usage_now(p_tenant_id)` returns the columns of `platform_api.usage_now` by its rule, over one list of days made of the copy's day rows and the region's own: with an own row of a `set` metric that row replaces the copy's of the day; otherwise the day is the copy's `value` minus its `seen` plus the own `value` (never less than `seen`); without an own row the copy's `value`. The month is that of this database's clock, so a new month starts at zero also with the control plane away
- `event_add(p_tenant_id, p_event)`
- `push_take(p_kind text, p_limit int, p_holder uuid)`, `LEASE_LOST` unless the lease `push` is that holder's and has not run out, for `usage` (rows whose `value` differs from `pushed`), `touches` (`pushed_at` null), `ended` (not `pushed`), `events`: returns the items of `region_report` as jsonb, times as text with their microseconds, and leaves the rows; `push_done(p_kind text, p_rows jsonb)` gets the same items back unchanged (never through a `Date`) and stamps or removes exactly the values sent (a touch is only stamped, `pushed_at` = now: rules 2 and 5 of TS7ES03a need it for 10 minutes more), so a push cut off is sent again and a touch or count made meanwhile stays
- `lease_take(p_key text, p_holder uuid, p_seconds int)` returns the time it was taken, by this database's clock, or null while another holds it; `lease_end(p_key text, p_holder uuid)` ends only the holder's own; in `state` under `lease:<key>`: one holder at a time (the push, TS7ES09)
- `databases_list()` (no retired ones), `database_region(p_id text)` (retired ones too), `database_endpoint(p_id text)`, `database_tenants(p_database_id text, p_after uuid, p_lim int)` (over `directory`, never a removed tenant): columns and rules of the platform's functions of these names (3000, 3113, main's 3022), with `accepts_new` false and `touched_at` null, which the copy does not hold: who may take new tenants is asked of the platform (TS7ES07c), and `touched_at` null means here "activity unknown", never "never written to" (TS7ES07c); `database_tenants` does not look at it and leaves out no active tenant
- `shared_get(p_key)` (a row, so that a stored null is told from no entry), `shared_put(p_key, p_value)`, `template_get(p_template_id, p_version)`, `template_put(p_template_id, p_version, p_doc)` (overwrites, other than in the design: TS7ES07b reads copies again once a day), `shared_due(p_shared_seconds int, p_template_seconds int, p_limit int)` (an exchange rate, key `fx_rates_on:<provider>:<day>`, of a day more than 7 days back counts by the second time, else old days hold up the rest; keys of `shared` and ids with versions of `templates` whose `fetched_at` is older, oldest first: TS7ES07b renews them), `state_get(p_key)`, `state_set(p_key, p_value)`
- `housekeeping()`: inbox older than 7 days; touches pushed 10 minutes ago or longer; ended or removed rows older than 1 day, but never one the push still owes; expired sessions without a touch the push owes; usage older than 40 days whose `value` equals `pushed` (it is money: what was not reported stays, however old); `parts` of a version that is not the last complete one of its kind and is older than a day (the version is a time); of a tenant removed for a day every row in every table, once its usage is pushed

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES03b: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- A migration committed by an earlier step is never edited: a repair is a new file. Your own may be edited inside this step only; then rebuild the local databases (docs/HOWTO.md "Add a migration").
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/db/test packages/server-admin/test/restore/outside.test.ts tools/standby/test/tables.test.ts packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm kpi:k1 --gate` (the isolation suite, all of it), `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch C and proven by TS7ESVC: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch C` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- `pnpm db:migrate` twice, `pnpm db:migrate --target regions` and `pnpm check:migrations` exit 0
- store-usage.test.ts, usage: the same answer as the platform's `usage_now` for a tenant counted partly there, partly here; a `set` metric and an added one before a report, after it, and after the next `tenant` body (one number each time); a month change with no delivery; restores, with `usage_add`, `push_take`, `push_done` and `apply` (rule 9 of TS7ES03a): own total 60 after 100 were reported, then a body with `seen` 100, then 30 more: the next report says 130; `pushed` 100 and a body with `seen` 60, null, or without the row: 100 is taken again, also for a day that is over; a body that crossed a report: the total goes once more and the platform's day (`region_report`) is unchanged; seats: count 10, push, 12 counted on the platform while the tenant is read from there, a body with 12, a push: the platform keeps 12; a body without the row: 10 goes again; the platform put back to 8 and 10 counted again here: 10 goes again
- store-usage.test.ts, push and leases: `push_done` with a touch and a count made meanwhile; a touch pushed, then an older set applied (its expiry, and the session missing): the session goes on; the same after `housekeeping` at 9 minutes; a push taken and never settled is taken again; two holders of a lease; one whose lease ran out can neither end its successor's nor take (`LEASE_LOST`)
- a case for every other function, `shared_due` with fresh and old entries of both kinds and an exchange rate of 8 days back, `shared_get` of a stored null and of no entry, `database_region` of a retired one, and `database_tenants` over two databases, in pages, with a removed tenant, among them; `housekeeping` keeps rows under a day and rows the push owes, an unreported count of 41 days among them (a reported one of that day goes), and the last complete set of `parts` while older and unfinished ones of two days go, and a day after `removed` no table holds a row of the tenant; with tenant A set, a batch of A and B leaves `app.tenant_id` at A
- `pnpm test packages/db/test/regions packages/db/test/security` exits 0; the catalog test covers the new functions
- `pnpm kpi:k1 --gate` exits 0; `K4_STEP=TS7ES03b pnpm kpi:k4 --gate` exits 0 with the six migrations of this track held back at its start

## Out of scope
TypeScript that calls the functions (TS7ES03c).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Compare `usage_now` with 0620 line by line, then follow one count through add, push, report, delivery: is it ever counted twice or lost? Take the process away between any two calls of the push. List the functions of schema `region`: which has no test?
