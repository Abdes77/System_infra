Mark: **free**. It is data and a test that reads it. It imports nothing of TADH, TADS or TADM; their words (table columns,
permissions, commands) appear only as text in the data. It leaves `main` of 23 December 2026 green on its own.

# TADOS02 · Cases first

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1911 Q41.1920 Q41.1921 Q41.1922 Q41.1923 Q41.1924 Q41.1925 Q41.1940 Q41.1950`
- Beside: TADOS03 (no dependency between them, no file in common; contract section 1 on the full run and on decision lines)

## Outcome

The hard rules of this track exist as worked examples that later builders have to meet and may not change: what is healthy, what a
switch does and refuses, when a stop is done, and who may call what.

## Read

- `autobuild/steps/TADO-contract.md`, all of it; section 4 has the shapes
- the row KAD34 of `autobuild/SPEC.md` (`grep -n '^| KAD34' autobuild/SPEC.md`): the fifteen paths
- `packages/api-contract-admin/src/roles.ts` (`STAFF_PERMISSIONS`, `STAFF_ROLES`), to see the form of a permission; the advertising
  ones are not there yet

## Owns

- `packages/server-admin/test/advertising/overview/cases/**`: `types.ts`, `health.ts`, `switches.ts`, `stops.ts`, `permissions.ts`
- `packages/server-admin/test/advertising/overview/cases.test.ts`: the reader

## Do not change

- Everything else, `docs/DECISIONS.md` too: decisions go into the report (`Decisions:`), because TADOS03 is built beside you.

## Interfaces and what is settled

- `health.ts`: at least 40 states `{ name, facts, health, reasons }` with `AdsHealthFacts` of contract section 4. Every reason of
  the table alone, each at its limit and just below it (180 and 181 minutes, day 2 and 3, 60 and 61 minutes, 90 %, 80 % of a month
  of 28 and of 31 days, 10 %, 1 %), an alarm of today, of yesterday and of the day before, several reasons together in the order of
  the table with the worst deciding, each amount `null`, `off` with and without something running, unreadable.
- `stops.ts`: `StopCase` of contract section 4. All fifteen paths, each with the full `Pausing` worked out by hand at every moment;
  path 7, 9, 11, 12 and 15 need several moments. Beside them: 60 and 61 seconds after the stop for `readAt` and `structureAt`;
  `readAt` 89 and 91 minutes old; a tenant with one confirmed and one running pair, with one running and one not read; `kept_closed`
  and a route released before and after the stop; nobody at all (`done` is true, all numbers 0). A line of reasoning stands beside
  each expected number.
- `switches.ts`: `{ name, command, before, input, expect }` for each of the six functions and `setSwitch`: once, twice, on one
  platform and on `all`, with an old `stoppedAt`, `sealedAt`, `breakerUntil`, `seenAt`, `offAt` or `fromUsdCents` (`stale`, nothing
  written), `amazon` through a contract, seal with a live route (`still_running` with the number) and with `whileRunning`,
  `large_change` at exactly twice and one cent above, a first value, a lower one below the sum; whom a stop wakes and in which order
  (exposure, a connected account's budget, neither known: first); one audit row each; a kill before the commit (nothing) and after
  it (all).
- `permissions.ts`: the thirteen procedures of Q41.1940 with their permission, whether they read or change, and the answer for
  `owner`, `support`, each single permission, none, no session, no second factor.
- `before` and `expect` use the column names the spec gives. They are only data: TADOS10, TADOS11 and TADOS14 turn them into rows of
  the merged tables.
- `cases.test.ts` reads all four files: the counts above, unique names, every reason of the table and every path 1 to 15 present,
  `confirmed + running + notRead = toCheck` and `done` exactly when Q41.1922 says so in every `Pausing`, reasons in the order of the
  table, thirteen procedures of which five read.

## Done when

- `node autobuild/steps/tado-checks.mjs tests packages/server-admin/test/advertising/overview` passes
- the report lists every point where the spec left a choice and what the case decides (`Decisions:`)
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS02`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- Any function that computes these answers (TADOS04, TADOS10, TADOS11); the staff matrix itself (TADOS14).

## Review

By an agent that did not see the work, on Opus at high. Work out each `Pausing` and each health state yourself from the requirement
before you look at the expected value. Then look for the case that is missing: a way in which something of ours can still spend
while `done` is true. No full `pnpm verify` unless you changed product code.
