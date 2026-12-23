Mark: **after TADS, TADG, TADB**. Needs `tenant.ads_changes`, `moveChange` and `TRANSITIONS` (TADS); `indexErrorCode` of TADOS06.
Merged code wins over the names here and in the spec (contract section 3).

# TADOS09 · The change index

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1910 Q41.1904 Q41.1901`
- After: TADOS06, TADOS08

## Outcome

Ids, codes and states of every tenant's changes stand in one platform table, none missing and none in an old state after the next
pass, and nothing of their content.

## Read

- `autobuild/steps/TADO-contract.md`
- `packages/server-admin/src/advertising/{write-tenant,read-tenant,error-codes}.ts`,
  `packages/server-admin/src/fleet/ads-overview.ts`
- merged code of TADS: the migration of `ads_changes`, `TRANSITIONS`, `moveChange`

## Owns

- `packages/server-admin/src/advertising/change-index.ts`
- `packages/server-admin/test/advertising/overview/change-index.test.ts`
- its calls in `write-tenant.ts` and `fleet/ads-overview.ts`

## Do not change

- TADS's `moveChange`: a transition that does not set `updated_at` is reported (`For the chain session:`), and the test names it.

## Interfaces and what is settled

- The key `(index_at, index_id)`, never later than 10 minutes before the start of the read; 500 a page, 3 pages; the second reading
  of open rows, 500, the longest unread first; the first visit 90 days back; the daily deletion inside the budget: all as Q41.1910
  says.
- Only the columns of Q41.1901 are read from the tenant; `action`, `before`, `error_message` and a free reason are in no statement
  of this file.

## Done when

- a change committed 9 minutes late with an older `updated_at` is found; 1,500 changes of one instant are complete after the visits
  the limit needs; a tenant with nothing new stays quiet
- a change that moves while the pass reads is right after the next one; an open row whose tenant went silent is read again
- every transition of `TRANSITIONS` through `moveChange` raises `updated_at`, taken from the list itself
- a kill at each statement leaves key and rows together
- rows older than 90 days go, 5,000 at a time; codes that do not fit are `other`; marks (Q41.1904) are nowhere
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS09`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- `changes.all` (TADOS13).

## Review

By an agent that did not see the work, on Opus at high. Try to lose a change: long transactions, equal times, clocks of two
databases, a restored tenant whose changes jump back in time. No full `pnpm verify` unless you changed product code.
