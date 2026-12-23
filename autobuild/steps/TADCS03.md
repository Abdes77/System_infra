# TADCS03 · Tenant tables

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It is built
  **alone**.
- Requirements: Q41.1701. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1701`

## Outcome

The nine tables of this track exist, protected, classified for a tenant restore, covered by the isolation tests, with keys that
make a second result of one sale impossible.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4.1 4.4 4.5 4.6 4.22 4.25 4.26 4.27 4.28
  4.29 4.33 4.35 4.38` (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of
  its section 4)
- with `req`: Q41.1701, and what the columns serve: Q41.1707, Q41.1709, Q41.1713, Q41.1715, Q41.1718, Q41.1719
- docs/HOWTO.md: "Add a migration", "Add a tenant table"
- `packages/db/migrations/tenant/3724_schedule_calendly.sql` (style), the last tables of `packages/db/src/schema/tenant.ts`, the
  last factories of `packages/db/test/tenant-rows.ts`, `packages/db/test/tenant-tables.test.ts` lines 60 to 130,
  `packages/db/test/inbox-tables.test.ts` lines 1 to 120 (a table test)

## Owns

- `packages/db/migrations/tenant/4160_ads_results.sql`
- `packages/db/test/ads-result-tables.test.ts`
- `packages/db/src/schema/tenant.ts`
- `packages/db/src/tenant-tables.ts`
- `packages/db/test/tenant-rows.ts`
- `packages/db/test/tenant-tables.test.ts`
- `packages/db/test/client-role.extras.json`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- Tables: `ads_results`, `ads_result_links`, `ads_result_people`, `ads_result_looks`, `ads_result_denied`,
  `ads_result_settings`, `ads_result_targets`; columns, keys and indexes word for word as Q41.1701, with the changes below; and
  `ads_result_ties` and `ads_result_imports`, the eighth and ninth. Every table: `tenant_id` first in the key,
  `tenant_fn.protect`, `created_at`, `updated_at`, restore kind `keep` (a restore must not send a result again, nor bring an
  erased person or a taken-back consent back), a factory, its Drizzle table.
- **Changes** (TADC-common.md section 4):
  - `ads_result_denied`: key `(tenant_id, key_hash, origin_id)`, index `(tenant_id, origin_id)`.
  - `ads_result_settings` also `pass_cursor jsonb`, `scan_wait_s int`, `daily_at timestamptz`, `daily_cursor jsonb`, `alarmed
    jsonb not null default '{}'`, `people_shape jsonb`; the comment on `checked_at` says "the instant up to which the feed was
    read".
  - `ads_results` also `looks smallint not null default 0`, `made_up boolean not null default false`, `claim_id uuid`,
    `sale_hash text` (64 hex; set only while `record_id` is null; unique `(tenant_id, sale_hash, kind)` where not null: default
    1), `correction_at timestamptz`, `correction_attempt smallint not null default 0`, `correction_sending_at timestamptz`; a
    partial index `(tenant_id, correction_at) where correction_at is not null`.
  - `ads_result_targets` also `missing_since timestamptz`, `chosen_at timestamptz` (staff decided, also for `new`: default 22),
    `error jsonb` (class, code).
  - `ads_result_links.role`: `person`, `lead`, and `other`: another person record or sale that only shares an address or number.
    `ads_result_looks` also an index `(tenant_id, next_at)`.
  - `ads_result_people`: key `(tenant_id, key_hash, type_id, record_id)`, and an index `(tenant_id, seen_at)`. The key of
    `ads_result_links` is all its five columns.
- **`ads_result_imports`** (default 28): key `(tenant_id, import_id)`; `type_id`, `imported_by` (the user), `began_at`,
  `ended_at` (null while it runs); index `(tenant_id, type_id, began_at)`.
- **`ads_result_ties`** (defaults 25, 26; LinkedIn only): key `(tenant_id, target_id, ad_group_id)`, both our ids; `state`
  (`tying`, `tied`, `refused`), `attempt smallint`, `sent_at`, `tied_at`, `next_at`, `error jsonb` (class and code); index
  `(tenant_id, state, next_at)`; `tied` only with `tied_at`. It names an advertisement and no person, so an erasure leaves it.
- Unique on `ads_results`: `(tenant_id, event_key)` and `(tenant_id, type_id, record_id, kind)`; with `record_id` null several
  rows are legal. Of `ads_result_targets`: `(tenant_id, account_id, kind, number)`.
- **May be null** (a legal row must never be refused):
  - settings: `binding`, `set_by`, `role_id`, `started_at`, `feed_cursor`, `feed_epoch`, `checked_at`, `people_cursor`,
    `pass_cursor`, `scan_wait_s`, `daily_at`, `daily_cursor`, `people_shape`, `updated_by`: a first row knows nothing yet.
  - results: `record_id`, `sale_hash`, `person_ref`, `origin_id`, `account_id` (an origin without an account), `campaign_id`,
    `ad_group_id`, `ad_id`, both values and currencies, `target_id`, `reason`, `denied_by`, `ready_at` (at an end),
    `sending_at`, `first_sent_at`, `maybe_taken`, `sent_at`, `sent_with`, `sent_external_id`, `batch_size`, `claim_id`,
    `correction` and its instants, `erased_at`, `error`. Never: `event_key`, `type_id`, `origin_at`, `platform`, `kind`,
    `won_at`, `state`, `counts`.
  - targets, while they are made or staff must choose: `platform_id`, `made_at`, `choices`, `next_at`, `missing_since`,
    `chosen_at`, `error`. looks: `won_at` (`no_time`). ties: `sent_at`, `tied_at`, `next_at`, `error`. imports: `ended_at`.
  - `sent` may have a `reason` (`untied`, `changed_after_sent`).
- **No foreign key** to a table of another track, and none inside the tenant (ids are checked in code). Their tables are not in
  `main`: a comment says "our id of the account", "the id of the origin row", never a table's name.
- Checks: `platform` one of `google`, `meta`, `microsoft`, `tiktok`, `linkedin`; `kind`; the eight states; `reason` and codes
  `^[a-z][a-z0-9_]{0,59}$`; `key_hash ~ '^[0-9a-f]{64}$'`; currency three capitals; values `bigint` >= 0 in `sent_value_minor`
  (the record's own `value_minor` may be negative: Q41.1712 sends none then); `batch_size` 1 to 1,000; `attempt`, `looks`,
  `number` >= 0; ids of a platform 1 to 500 characters, names 1 to 200; `choices`, `unmatched`, `binding`, `alarmed` 64 KiB,
  other `jsonb` 4 KiB; `counts` only true with kind `won`; `sending` only with `sending_at`, `claim_id` and `target_id`;
  `correction_sending_at` only with `correction` and `claim_id`; `maybe_taken` only with `first_sent_at`, `target_id` and
  `sent_external_id`; `erased_at` set: `person_ref`, `origin_id` and `denied_by` null.
- The feature key is **not** here (default 19).
- `pnpm db:migrate` and `pnpm db:migrate --target test`. An applied migration refuses a changed file: until the track is merged
  a mistake in 4160 is corrected in the file, then the local databases are made anew (drop those of `tools/db/lib.mjs`, `pnpm
  db:setup`, both migrate commands). **No other agent works beside this step.**

## Done when

- both migrate commands run twice without a change
- `ads-result-tables.test.ts`: one refused row per constraint; each unique key (two rows without `record_id` stand; the same
  hash with two origins stands); every state with the columns it must have; tenant B sees and changes nothing; rights of both
  roles
- the Drizzle tables equal the catalog; the counts in `tenant-tables.test.ts` are raised by nine `keep`
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `pnpm db:migrate`, `node autobuild/steps/tadc-checks.mjs tests
  packages/db/test/ads-result-tables.test.ts packages/db/test/tenant-tables.test.ts`, `pnpm kpi:k1 --gate`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS03`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- `4161` and the platform side (TADCS07); any code that reads or writes the tables.

## Review

By an agent that did not see the work, on Opus at high effort. Tenant isolation and loss. Try each constraint in `psql`. Look
for a legal row that a check refuses (a refused row loses a result), and walk through Q41.1705 to Q41.1721 and name every fact a
later step must store and for which no column stands. Do not run the full `pnpm verify` (section 1).
