# TADMS05d · One correction of our tables, and what the wave needs

- Mark: second free half (contract section 6, point 29). It uses TADH, TADK, which are in `main`, and nothing of TADS or TADY:
  no name, table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs
  one: `STATUS: BLOCKED` with the name.
- Requirements: Q41.1201, Q41.1202, Q41.1262. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1201 Q41.1202
  Q41.1262`.
- Beside: TADMS07c and TADMS05e

## Outcome

The columns that the second free half needs stand in our own two migration files, `packages/server` may import the kernel of
advertising, and no step after this one changes a migration, the lock file or the rule of imports.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 5 6.10
  6.17 6.18 6.29 6.30 6.31 7.deposit-gap 7.invoice-rules 8`
- `packages/db/migrations/tenant/4120_ads_managed.sql`, `packages/db/migrations/platform/4123_ads_daily_look.sql`;
  `packages/db/src/schema/{tenant,platform}.ts`
- `packages/server/src/advertising/managed/request.ts` (`RequestRow`, `beginAgain`) and its test
- `packages/server/package.json`, `.dependency-cruiser.cjs` (the entry of `packages/server`; `@erp/ads-text` as the pattern)
- `AdsPlatformKey` and our functions in `packages/db/src/contract.ts`

## Owns

- `packages/db/migrations/tenant/4120_ads_managed.sql`, `packages/db/migrations/platform/4123_ads_daily_look.sql`
- `packages/db/src/schema/{tenant,platform}.ts`, `packages/db/src/{contract,platform-api}.ts`, `packages/db/test/`
- `packages/server/src/advertising/managed/request.ts`, `packages/server/test/advertising/managed/request.test.ts`
- `packages/server/package.json`, `pnpm-lock.yaml`, `.dependency-cruiser.cjs`
- `packages/server/test/isolation/world.ts`, `packages/server/test/isolation-inputs/platform-api.ts` (the lines of our tables)
- `packages/ads-wire-tiktok/src/account-of.ts`, `packages/ads-wire-tiktok/test/account-of.test.ts`,
  `packages/ads-wire-tiktok/test/transactions.test.ts`, `packages/server/test/advertising/transport/managed.test.ts` (TADM-F34 only)

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- **4120, corrected in place** (contract section 5; the file is not in `main`). `ads_account_requests`: `look_asked_at`,
  `identity_looked_at` (null; points 17 and 18: a new round and another Page clear the second and keep the first).
  `ads_deposits`: `net_minor bigint`, TikTok's own amount **without tax**, null until its entry is found, with the sign of
  `delta_minor` and never further from 0 than `moved_minor`; for an `outside` row `sent_at` is the time of its entry.
  `ads_balances`: `readings jsonb not null default '[]'`, the dated readings of contract section 7 (`deposit-gap`), an array, at
  most 4 KiB.
- **4123, corrected in place.** `ads_invoice_lines`: `counted_minor` (what the platform's figures say) **beside** `ledger_minor`
  (what was booked: its meaning does not change), `surcharge_minor`, `unexplained_minor`, `why text[]` (codes of a closed form),
  `accepted_by uuid` and `accepted_at` (both or none), `version int not null default 1`. The checks that stand keep their names.
- No row exists anywhere but in tests, so nothing is converted. Each new column has its check, its comment with who sets it and
  by which clock, and a case that the check refuses.
- `request.ts`: the two columns in `RequestRow`, in `COLUMNS` and in `beginAgain`; its test already fails for a column without
  an entry.
- **`@erp/ads`** as a dependency of `packages/server` with its entry in the rule of imports; nothing uses it yet, so one test
  imports `CAPABILITIES` to hold it (moved into `rules.test.ts` by TADMS06b).
- **Our platform argument** is the type of the five, `ManagedAdsPlatform`, in the functions of 4121 to 4126 in
  `packages/db/src/contract.ts`, not `string`: `amazon` has no managed way (review of the merge, finding 7).
- **The repair of TADM-F34 joins here** (`autobuild/handoff/TADM/F34-wire.patch`, reviewed with TADMS07c): TikTok's `accountOf`
  answers null for the list of trades, with its tests.

## Done when

- a database made empty and one that is migrated from `main` have the same catalog; both migrates pass twice
- `packages/db/test`: each new check refuses its wrong value; an old form of a row (without the new members) is accepted
- `request.test.ts`: `look_asked_at` survives a new round, `identity_looked_at` does not
- attack cases: the client role reads no new column of the platform table; a tenant reads the new columns of its own rows only
- `pnpm check:licences` and the check of imports pass; a type test refuses `amazon` and a misspelt platform
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh tadk`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/request.test.ts packages/db/test/ads-daily-look.test.ts
  packages/ads-wire-tiktok/test/account-of.test.ts packages/ads-wire-tiktok/test/transactions.test.ts
  packages/server/test/advertising/transport/managed.test.ts`, `pnpm db:migrate --target test`, `pnpm test packages/db`, `pnpm
  kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS05d` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS05d --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS05d` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Using a column (TADMS20e, 18d, 16d, 25a). Any other migration.

## Review

By an agent that did not see the work, on Opus at high effort. Read the two files as if they were new. Which wrong row does a
check let through, and which right one does it refuse? A reviewer does not run the full `pnpm verify` (contract section 1).
