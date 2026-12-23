Mark: **after TADH, TADS, TADM**. Needs the router `admin.advertising` and `advertising.read` (TADH, TADS). Merged code wins over
the names here and in the spec (contract section 3).

# TADOS13 · Read procedures

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1932 Q41.1940 Q41.1941 Q41.1942 Q41.1904`
- After: TADOS05, TADOS06, TADOS09, TADOS11, TADOS12

## Outcome

Staff can read the whole of advertising over all tenants: summary, tenants, changes, alarms and platforms, from platform tables
only.

## Read

- `autobuild/steps/TADO-contract.md`
- `packages/api-contract-admin/src/contract.ts` (the member `advertising`) and one file of `src/advertising/`
- `packages/server-admin/src/procedures/tenants.ts` (cursor, search, microseconds), `procedures/index.ts`,
  `packages/server-admin/src/audit.ts` (`READ_ONLY_PROCEDURES`)
- one merged handler in `packages/server-admin/src/procedures/advertising/`
- `packages/server-admin/src/advertising/{stop-progress,versions,improve,health}.ts`, `packages/server-admin/src/fleet/ads-quota.ts`
- `docs/HOWTO.md` "Set `effect` on a new procedure"

## Owns

- `packages/api-contract-admin/src/advertising/{overview,platforms}.ts`
- `packages/server-admin/src/procedures/advertising/{overview,platforms}.ts`
- `packages/server-admin/test/advertising/overview/read-procedures.test.ts`
- added lines: `packages/api-contract-admin/src/{contract,index}.ts`, `packages/server-admin/src/procedures/index.ts`,
  `src/audit.ts`, the lists of procedures in existing tests

## Do not change

- TADS's `changes.list` and TADM's `tasks.list`: nothing here lists the same again. No permission is added.

## Interfaces and what is settled

- `overview.summary`, `overview.tenants`, `changes.all`, `alarms.list`, `platforms.list` as in the table of Q41.1940, with the
  shapes of Q41.1941 and Q41.1932. The contracts of the eight others come with TADOS14: a contract without a handler fails the
  checks. If TADA's `platforms.setOrder` is there, the member `platforms` is shared.
- Cursors are keys with the sort's own expression (`coalesce(…, -1)`), so nulls have their place; an unreadable one: `VALIDATION`,
  `invalid_cursor`.
- `refreshedAt` may be null (never read). `quota.dailyLimit`: contract section 2, "One number with TADR".
- The handlers import nothing that opens a tenant's database; at most 12 statements a call.
- The chain session's own list of Fable reviews named this step; the spec's outline counts: opus here, Fable with TADOS14.

## Done when

- each sort walked to its end over rows with nulls and equal values while rows change: none twice, none missing of those that stayed
- filters and search as `tenants.list` does; closed tenants are left out; a broken cursor, a cursor of another sort
- statements per call at most 12 and transactions on schema `tenant` 0, counted with 10 and with 300 tenants; a test forbids the
  import of `getTenantDb`
- every stop, seal, breaker, hold, gap and missing source shows in `platforms.list`; the summary's sum equals `ads_exposure`
- `null` stays null in every answer; marks (Q41.1904) are in no answer
- `pnpm test packages/api-contract-admin` passes
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS13`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- Changing procedures and `renewTenant` (TADOS14); speed at 5,000 tenants (TADOS16).

## Review

By an agent that did not see the work, on Opus at high. Read the SQL of each list for a page that skips or repeats, and each answer
for something `support` should not see. No full `pnpm verify` unless you changed product code.
