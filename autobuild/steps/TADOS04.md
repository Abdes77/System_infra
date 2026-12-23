Mark: **free**. It is a pure function of facts; the names of alarms are text. It leaves `main` of 23 December 2026 green on its own.

# TADOS04 · Health

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1911 Q41.1908`
- After: TADOS02
- Beside: TADOS03 (no dependency between them, no file in common; contract section 1 on the full run and on decision lines)

## Outcome

One pure function says whether a tenant's advertising is fine, to be watched or bad, and why, in codes.

## Read

- `autobuild/steps/TADO-contract.md`, sections 1, 4, 6
- `packages/server-admin/test/advertising/overview/cases/health.ts` and `types.ts`
- `packages/server-admin/src/fleet/rules.ts` (the form of such a function in this code)

## Owns

- `packages/server-admin/src/advertising/health.ts`
- `packages/server-admin/test/advertising/overview/health.test.ts`

## Do not change

- `packages/server-admin/test/advertising/overview/cases/**` and `cases.test.ts`: they are the specification of this step. A case
  that contradicts Q41.1911 or contract section 4: `STATUS: BLOCKED` with the case and the sentence.
- `packages/server-admin/src/index.ts`: nothing outside the package needs this; the pass imports the file. `docs/DECISIONS.md`:
  decisions go into the report.

## Interfaces and what is settled

- Exports `AdsHealth`, `AdsHealthFacts`, `adsHealth` exactly as contract section 4, and `ADS_HEALTH_REASONS`, the reasons in the
  order of the table with their weight (the staff filter `reason` and the alert texts use it).
- The limits stand as named constants at the top, as in `rules.ts`. No clock is read: `now` comes in.

## Done when

- `health.test.ts` runs every case, and the case type fits `AdsHealthFacts` without a cast
- a generated run (a seeded loop of 2,000 facts): never throws, no reason twice, reasons in the order of the table, `health` null
  only without reasons, `bad` exactly when a reason of weight bad is there
- `node autobuild/steps/tado-checks.mjs tests packages/server-admin/test/advertising/overview/health.test.ts
  packages/server-admin/test/advertising/overview/cases.test.ts` passes
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS04`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- Where the facts come from (TADOS07), the pass (TADOS08), alert rules (TADOS15).

## Review

By an agent that did not see the work, on Opus at high. Read the function against the table of Q41.1911, not against the cases: is
each limit strict where the table says "more than" or "under", in UTC, over the end of a month and in February? No full `pnpm
verify` unless you changed product code.
