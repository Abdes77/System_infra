# TWS2S05 · The company can always cancel

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
`schedule.cancel` works for a company whose access is restricted or shut, and nothing else does that did not before. **A change to permissions.**

## Read
- autobuild/SPEC.md Q45.208; packages/api-contract/src/contract/schedule.ts; packages/server/src/middleware/{allowance,stage}.ts; packages/server/test/billing-stage/; docs/contracts/permissions.md where it names the stages

## Interfaces
1. `lockExempt: true` on `schedule.cancel`, the one change of that file, with a sentence why.
2. Its consequence, tested and written down: `schedule.core` is in `LOCK_EXEMPT_FEATURES`, so a read-only policy keeps it. A test lists every procedure of that key and its answer in `restricted` and `shut` before and after: only `schedule.cancel` changes. A test does the same for everything else that asks the features of a tenant for `schedule.core` (jobs, the website's `siteAllowance`, the assistant's tools): name each and say what it does now.
3. If a frozen contract names the list, its clause and the record line in docs/DECISIONS.md.

## Done when
- packages/server/test/billing-stage, test/schedule, packages/api-contract/test and the request-path tests pass; `static.sh` green; a visitor's cancel in `restricted` works with no feature set by hand (S01's case).

The review of this step is a required one (permissions): its row stands in autobuild/FABLE_OWED.md before it starts.

## Out of scope
Everything else.
