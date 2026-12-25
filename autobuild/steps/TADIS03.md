# TADIS03 · Tables

- Mark: free. Requirements: Q41.1602, Q41.1603. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1602 Q41.1603`

## Outcome

Receipts, scopes, forms and reads of leads, the origins of records and the lead count per day have their tables, protected,
classified for a tenant restore and covered by the isolation tests.

## Read

- autobuild/SPEC.md: Q41.1602, Q41.1603, Q41.1608, Q41.1623
- docs/HOWTO.md: "Add a migration", "Add a tenant table"
- `packages/db/migrations/tenant/3724_schedule_calendly.sql` (style), the last tables of `packages/db/src/schema/tenant.ts`, the
  last factories of `packages/db/test/tenant-rows.ts`, `packages/db/test/tenant-tables.test.ts` lines 60 to 130,
  `packages/db/test/inbox-tables.test.ts` lines 1 to 120 (a table test)

## Owns

- `packages/db/migrations/tenant/4150_ads_leads.sql`
- `packages/db/migrations/tenant/4151_record_origins.sql`
- `packages/db/test/ads-lead-tables.test.ts`
- `packages/db/src/schema/tenant.ts`
- `packages/db/src/tenant-tables.ts`
- `packages/db/test/tenant-rows.ts`
- `packages/db/test/tenant-tables.test.ts`
- `packages/db/test/client-role.extras.json`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- Columns, keys and indexes word for word as Q41.1602 and Q41.1603; every table has `created_at` and `updated_at`, `tenant_id`
  first in the key, `tenant_fn.protect`, restore kind `keep` (a restore must not bring a deleted person back or read a lead
  twice), a factory, its Drizzle table. The last bullet of Q41.1602 (a column in the settings table of the server core) is
  **not** here: that table is not in `main` (TADIS04a).
- **The key of a receipt**: unique `(tenant_id, platform, scope_id, external_lead_id, submission_key)`, `submission_key` not
  null: LinkedIn gives a lead id again when a person sends the same form again. Unique partial indexes on forms where the column
  is not null.
- Added by the plan, one DECISIONS line each: `ads_lead_receipts.attempts smallint default 0` (Q41.1651 shows it);
  `ads_lead_forms.not_taken integer default 0` (Q41.1615 rule 5: `leads.forms` counts them); `ads_lead_scopes.structure_asked_at
  timestamptz` ("at most once an hour" of the same rule); `record_origins.counted_day date`, null unless this row was counted in
  `ads_lead_days` (Q41.1605 rule 5 moves the count later, and has to know whether and where); on `ads_lead_reads` `narrow jsonb`
  (the state of going round a bad lead: it needs up to 40 requests over many runs) and `hold_since timestamptz` (the hold the
  read began with, compared after every answer); `ads_lead_scopes.alarmed jsonb` default `{}` (code to instant: "at most once an
  hour per tenant and account").
- Checks: `platform` one of the six keys (`google`, `meta`, `microsoft`, `tiktok`, `linkedin`, `amazon`), null allowed in
  origins; `state` the seven of the spec; `wait_reason`, `error_code` `^[a-z][a-z0-9_]{0,59}$`; `source`
  `^[a-z][a-z0-9_]{0,39}$`; `consent`; external ids at most 500 characters, lead ids 200, names 200, `landing` 500,
  `referrer_host` 255; `country` two capitals; counts >= 0; `expected` an array.
- **The size check of `fields_box` and `left_box` is 1 MiB, not 64 KiB**: 50 fields of 200 and 2,000 characters of four bytes,
  sealed in base64, are about 590 KiB, and a refused row would lose a person. `expected` and `skipped` 128 KiB, `narrow` and
  `alarmed` 4 KiB, the other `jsonb` 64 KiB.
- No foreign keys inside the tenant; say in the comments "our id of the account", never the name of a table that is not in
  `main`.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Every function that decides takes `now` as ISO text in UTC. No file below `advertising/` calls `Date.now()` or `new Date()`
  without an argument: after the merge the server core's clock test reads this folder.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- `pg_ctlcluster 16 main start`; `pnpm db:migrate` and `pnpm db:migrate --target test`. An applied migration refuses a changed
  file: until this track is merged a mistake in one of **our own** files (4150 to 4153) is corrected in the file, then the local
  databases are made anew (drop those of `tools/db/lib.mjs`, `pnpm db:setup`, both migrate commands). **No other agent works
  beside this step.**
- A choice of yours: one line `- TADIS03: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the heading
  once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut, never
  drop a rule.

## Done when

- `pnpm db:migrate` and `pnpm db:migrate --target test` run twice without a change
- `ads-lead-tables.test.ts`: one row per constraint that must be refused, each unique index (LinkedIn's id twice with another
  `at` is two rows; the same id in two Pages too), tenant B sees and changes nothing, a sealed box of 50 full fields fits,
  defaults, rights of both roles
- the Drizzle tables equal the catalog; the counts in `tenant-tables.test.ts` are raised by six `keep`
- these pass: `pnpm test packages/db/test/ads-lead-tables.test.ts packages/db/test/tenant-tables.test.ts`, `pnpm db:migrate`,
  `pnpm test packages/db`, `pnpm kpi:k1 --gate`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs scope TADIS03` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS03.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS03.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS03 'Rule 14:' 'Provides:'` finds nothing missing but
  the line `Verify:`

## Out of scope

- Any code that reads or writes the tables. Platform `4153` and tenant `4152` (TADIS04a).

## Review

Tenant isolation and loss: try each constraint by hand in `psql`; look for a legal lead that one of the checks refuses; compare
every column with Q41.1601 to Q41.1632 and name what later steps would lack.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
