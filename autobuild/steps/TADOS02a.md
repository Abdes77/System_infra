Mark: **free**. It is data and a test that reads it; names of other tracks are text in it. It leaves `main` of 23 December 2026
green on its own.

# TADOS02a · Cases first: health

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1911 Q41.1908 Q41.1906`
- Beside: TADOS03 (this step is built in a worktree); no file in common. You do not run `save` (contract section 1)

## Outcome

More than forty worked states say what healthy advertising is; the builder of the function meets them and may not change them.

## Read

- `autobuild/steps/TADO-contract.md`, sections 1, 4, 6

## Owns

- `packages/server-admin/test/advertising/overview/cases/types.ts` (all types of contract section 4, for TADOS02b too) and
  `packages/server-admin/test/advertising/overview/cases/health.ts`
- `packages/server-admin/test/advertising/overview/cases.test.ts`: the reader

## Do not change

- Everything else, `docs/DECISIONS.md` too: decisions go into the report (`Decisions:`).

## Interfaces and what is settled

- At least 40 states `{ name, facts, health, reasons }`. Every reason of the table alone, each at its limit and just past it: 180
  minutes and one second more, day 2 and 3, 60 minutes, 90 %, 80 % of a month of 28 and of 31 days, 10 %, 1 %; an alarm of today, of
  yesterday and of the day before.
- Several reasons together, in the order of the table, the worst deciding; each amount `null`; `off` and `null` as state, with and
  without something running.
- Unreadable: alone; with a bad alarm (bad); with a seal; with amounts that would give a reason if they were judged (they are not).
- An account without any figure: its first campaign ran since yesterday (no reason) and since 5 days (`figures_missing`).
- The reader: at least 40 cases, unique names, every reason of the table present, reasons in its order, `health` null only without
  reasons.

## Done when

- `node autobuild/steps/tado-checks.mjs tests packages/server-admin/test/advertising/overview/cases.test.ts` passes
- a line of reasoning stands beside each state
- the report lists every point where the spec left a choice (`Decisions:`)
- the gate's other commands exit 0 (contract section 1). The session runs the full `pnpm verify` when both steps are built

## Out of scope

- The function (TADOS04); stops, switches, permissions (TADOS02b).

## Review

By an agent that did not see the work, on Opus at high. Work out each state yourself from Q41.1911 and contract section 4 before you
look at the expected value. Which limit has no case? No full `pnpm verify` unless you changed product code.
