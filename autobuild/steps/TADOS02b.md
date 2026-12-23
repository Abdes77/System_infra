Mark: **free**. It is data and a test that reads it; columns, commands and permissions of other tracks are text in it. It leaves
`main` of 23 December 2026 green on its own.

# TADOS02b · Cases first: stops, switches, permissions

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1920 Q41.1921 Q41.1922 Q41.1923 Q41.1924 Q41.1925 Q41.1940 Q41.1950`
- KPIs: the fifteen paths of KAD34 (`grep '^| KAD34' autobuild/SPEC.md`)
- After: TADOS02a
- Beside: TADOS04 (this step is built in a worktree); no file in common. You do not run `save` (contract section 1)

## Outcome

Worked examples say when a stop is done, what each switch does and refuses, and who may call the thirteen procedures; later builders
meet them and may not change them.

## Read

- `autobuild/steps/TADO-contract.md`, sections 1, 4, 6
- `packages/server-admin/test/advertising/overview/cases/types.ts`
- `packages/server-admin/src/gate.ts` lines 40 to 130 (what is answered without session, second factor or permission) and
  `packages/server-admin/test/staff-roles/matrix.test.ts` (how it is tested)
- `packages/api-contract-admin/src/roles.ts` (`STAFF_ROLES`); the advertising permissions are not there yet

## Owns

- `packages/server-admin/test/advertising/overview/cases/{stops,switches,permissions}.ts`
- `packages/server-admin/test/advertising/overview/cases-switch.test.ts`: the reader

## Do not change

- `types.ts`, `health.ts`, `cases.test.ts` of TADOS02a. Everything else, `docs/DECISIONS.md` too: decisions go into the report
  (`Decisions:`).

## Interfaces and what is settled

- `stops.ts`, paths 1 to 15 but for 12, which is proven in `read-tenant.test.ts` (TADOS07). Paths 7, 9, 11 and 15 need several
  moments. `reallyActive` says for every pair and moment what is true at the platform.
- `stops.ts`, beside the paths, each limit on both sides: `readAt` and `structureAt` 60 and 61 seconds after the stop; `readAt` 89
  and 91 minutes old; `structureAt` 149 and 151 minutes old; the key switched off after the confirmation, before and after those 150
  minutes.
- `stops.ts`, routes: force-closed (`kept_closed`) before the first reading (not read), then read with 2 campaigns (still not read),
  then quiet since before the next stop (out of the set); released before the stop with `check` null (not read) and with a later
  quiet reading (out); disconnected after the stop with structure read after it (confirmed, also 5 hours later) and before it (not
  read until the stop ends).
- `stops.ts`, sums: a tenant with one confirmed and one running pair, and one running and one not read; `all` and one platform
  stopped at different times (two `Pausing`); nobody at all (all 0, `done` true).
- `switches.ts`: each command once, twice, on one platform and on `all`, by command and by procedure; an old `stoppedAt`,
  `sealedAt`, `breakerUntil`, `seenAt`, `offAt`, `fromUsdCents` (`stale`, nothing written); `amazon` by a procedure; seal with a
  live route (`still_running` with the number) and with `whileRunning`; `large_change` at exactly twice and one cent above, a first
  value, a lower one below the sum; whom a stop wakes and in which order (exposure, a connected account's budget, neither known:
  first); killed before and after the commit.
- `permissions.ts`: thirteen `PermissionCase`, five that read, eight that change.
- The reader: every path but 12, unique names; `confirmed + running + notRead = toCheck`; `done` exactly when Q41.1922 says so; **no
  `done` while a pair that the stop covers is `reallyActive`, path 9 being the one exception by name**, and path 9 for at most 150
  minutes; one `Pausing` per stop; thirteen procedures, all eight callers.

## Done when

- `node autobuild/steps/tado-checks.mjs tests packages/server-admin/test/advertising/overview/cases-switch.test.ts
  packages/server-admin/test/advertising/overview/cases.test.ts` passes
- a line of reasoning stands beside each expected `Pausing`
- the report lists every point where the spec left a choice (`Decisions:`)
- the gate's other commands exit 0 (contract section 1). The session runs the full `pnpm verify` when both steps are built

## Out of scope

- Any function that computes these answers (TADOS10, TADOS11); the staff matrix itself (TADOS14).

## Review

By an agent that did not see the work, on Opus at high. Work out each `Pausing` yourself before you look at the expected value. Then
look for the case that is missing: a way in which something of ours can still spend while `done` is true, or an ordinary disconnect
after which a later stop is never done. No full `pnpm verify` unless you changed product code.
