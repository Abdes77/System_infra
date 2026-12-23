STATUS: DONE

Six tenant tables: `ads_lead_receipts`, `ads_lead_scopes`, `ads_lead_forms`, `ads_lead_reads` (`4150_ads_leads.sql`),
`record_origins`, `ads_lead_days` (`4151_record_origins.sql`). Each has `tenant_fn.protect`, restore kind `keep`, a row factory
and a Drizzle table. 283 lines of SQL and 307 lines of Drizzle, without tests.

## Done when

- `pnpm db:migrate` and `pnpm db:migrate --target test`, twice each on databases made anew: the first run applies 148 files,
  both of ours among them; the second says `migrate: ok, 0 file(s) applied`, for both targets.
- `ads-lead-tables.test.ts`:
  - each check is tried with a refused row and must refuse by its own name; a second test reads the catalog and fails for a
    check without a case
  - each unique index and primary key: LinkedIn's id twice with another `at` is two rows, the same id in two Pages too; the
    same values in tenant B are taken
  - tenant B, and a connection without a tenant, sees and changes nothing, as `erp_client` and as `erp_admin`; a row cannot be
    given to another tenant; `purge_tenant` empties all six
  - a box as large as 50 full sealed fields fits, with characters of four bytes (575 KiB) and in the longest spelling
    (1,005 KiB). The box is random bytes of the computed size, not made by `sealSecrets`, which is in another package
  - `forms_listed_at` is null at first and keeps its instant in a scope that has no form
  - defaults, and the rights of both roles (`SELECT, INSERT, UPDATE, DELETE`, nothing more; `erp_dispatch` nothing)
- The Drizzle tables equal the catalog: `tenant/base-tables.test.ts` (columns, keys, names of checks) and, for the index names
  and columns, the new test. The counts in `tenant-tables.test.ts` are raised by six `keep` (38 to 44, 36 to 42).
- `pnpm test packages/db/test/ads-lead-tables.test.ts packages/db/test/tenant-tables.test.ts` with
  `packages/db/test/tenant/base-tables.test.ts` -> `Test Files 3 passed (3)`, `Tests 106 passed (106)`. The same three with
  `pnpm test:split` -> `Tests 107 passed (107)`.
- `pnpm test packages/db` -> `Test Files 108 passed (108)`, `Tests 3060 passed (3060)`.
- `pnpm kpi:k1 --gate` -> `K1: 0 leaks (2534 cases, 0 failed; tenant tables covered 102 of 102; ...)`, exit 0. **One of
  the runs after the change was red**: 4 of 2534 cases failed. The gate deletes its details, so I do not know which. TADIS07a
  ran tests on the same databases about then, which may be the cause; that is not proven. Afterwards the same suite was green
  three times: alone, through the gate, and beside `pnpm test packages/db`, typecheck and check. The joined run should watch it.
- `node autobuild/steps/tadi-checks.mjs free` and `scope TADIS03` -> `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each.
- Also run, before `forms_listed_at` was added: `pnpm test packages/server-admin/test/restore` -> `Tests 122 passed (122)`.

Verify: exit 0 (joined run of 03, 06a, 07a, 10a)

No full `pnpm verify` was run here, as the prompt of the track session says.

Rule 14: nothing generic in this step, so nothing was searched. Used what the repository has: `tenant_fn.protect`, the row
factories, `insertSql` and `inTenant` of the frozen test support, the style of `3724_schedule_calendly.sql`.

Provides:
- Tables and columns of Q41.1602 and Q41.1603, with the seven columns the brief adds and `ads_lead_scopes.forms_listed_at`.
- `packages/db/src/schema/tenant.ts`: `adsLeadReceipts`, `adsLeadScopes`, `adsLeadForms`, `adsLeadReads`, `recordOrigins`,
  `adsLeadDays` (Drizzle tables).
- `TENANT_TABLES` and `tenantRows`: one entry each per table.

What the writers must know (a row outside a limit is refused, so cut first):
- `ads_lead_forms.name` 200 characters: a platform's name of somebody else's form can be longer (TADIS09b cuts).
- `click_id` 1,000: a longer one must be left out, never the lead (TADIS10b).
- `external_ids`, `click_ids`, `utm` 64 KiB each, `landing` 500, `country` two capitals (TADIS05a, TADIS05c).
- `last_error`, `wait_reason`, `error_code` take codes only (`^[a-z][a-z0-9_]{0,59}$`).
- Without a default, to be given each time: `submission_key`, `ads_lead_reads.form_id`, the four keys of `ads_lead_days`,
  `record_origins.consent`.
- `ads_lead_scopes.forms_listed_at` (null: never) is set after the platform's list of forms was read to its end, also when it
  was empty; "every 6 hours" of Q41.1612 goes by it (TADIS09b, TADIS11c).

What later steps may lack:
- "The forms of a Page in the order of their last lead" (Q41.1632) has no index; it is a grouping over the receipts.

Deviations:
- `ads_lead_scopes.forms_listed_at` stands neither in the spec nor in the brief: added on a decision of the track session, with
  a DECISIONS line. `4150` was changed after it had been applied locally, so the five databases of `tools/db/lib.mjs` were
  dropped (nothing was connected), then `pnpm db:setup` and both migrate commands. docs/HOWTO.md has no passage for this case;
  the way is the one of the brief. Checkouts without `4150` and `4151` use the same databases.
- `autobuild/kpi.json` changed: `pnpm kpi:k1 --gate` wrote it.
- `4152` and `ads_settings.updated_by` are not here, as the brief says.
- Limits the spec leaves open (`click_id`, `cursor`, `submission_key`, marker, `plan_key`, `person_keys`, the keys of the day
  count) are my choice; docs/DECISIONS.md has the lines.
- An id of 500 characters in a unique key fits PostgreSQL's index row (about 2,700 bytes) as ASCII, which ids of platforms are;
  500 characters of four bytes might not, and the insert would then fail with an error instead of a check.

Skipped: none.

Added by the track session: the joined full `pnpm verify` ended with exit 0 in 1,372 s (59,548 passed, 48 skipped), with nothing
beside it, and `pnpm kpi:k1 --gate` alone afterwards gave 0 leaks (2,534 cases, 102 of 102 tables). The one red K1 run above had
TADIS07a's tests beside it on the same databases, by a mistake of the track session. That this was the cause is not proven.
