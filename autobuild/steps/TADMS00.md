# TADMS00 · The free half together

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1201, Q41.1202, Q41.1284. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1201 Q41.1202
  Q41.1284`.

## Outcome

Everything that could be built before TADS works together on the code of `main`, is proven by the isolation and permission suites
and one full run, and is written down, so that the run can wait and a new session can go on from the documents alone.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 5 6 7 8`
- the reports by one command: `grep -nE -A6 "^[-*]* *(STATUS|Provides|Deviations|Open points|Left out|Also changed):"
  autobuild/reports/TADMS*.md`
- `packages/server/src/advertising/managed/*.ts` and `packages/db/migrations/{tenant,platform}/412*.sql`
- docs/ARCHITECTURE.md, the last two sections (form)
- "Interfaces" of the briefs TADMS01, TADMS06b, TADMS11b, TADMS12b, TADMS13c, TADMS14, TADMS16b, TADMS18c

## Owns

- to mend a seam at its cause: `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`
- `packages/server/test/advertising/managed/free-half.test.ts`
- `docs/ARCHITECTURE.md`: a new last section "Advertising: managed accounts (track TADM)"
- only for a mistake (contract section 5): `packages/db/migrations/tenant/4120_ads_managed.sql`,
  `packages/db/migrations/platform/{4121_ads_slots,4122_ads_tasks,4123_ads_daily_look,4126_ads_closed_accounts}.sql`

## Do not change

- `packages/server/test/advertising/managed/expected`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with what
  is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `free-half.test.ts`: two tenants at once, each with saved details, a trade that is allowed, a request from `waiting` through
  `ready`, a taken place, `sending`, `unknown` and `made` with invented answers, a task put and ended, three deposits stored in
  `ads_deposits` and read back into `putIn`; neither tenant sees the other; one is deleted and its slot stays without a tenant, is
  answered by `ads_watch_next` and stands in `ads_closed_accounts()`; the other one's never.
- Two functions that do the same thing in two files become one. The rows of the tables fit the shapes of section 7 without a cast.
- The section of `docs/ARCHITECTURE.md`: tables and who writes them, the states, slots, "put in, not balance", what is still missing
  until TADS is here. TADMS33 completes it.
- `Merge notes:` which shared files TADS, TADK, TADH, TADT and TADY change too (`git diff --name-only
  origin/main...origin/claude/final-build-<track>`), and how to join them: contract sections 5 and 6 (points 7 to 9).
- `Plan changes needed:` brief by brief, or none. The orchestrator corrects them.

## Done when

- `T`, `pnpm test packages/db`, the fleet and deletion tests of `packages/server-admin` pass
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass, with the reading at the plan commit beside them
- `free`, `contract`, `clean` pass; the report says which attack cases are run already
- the report has `Plan changes needed:` and `Merge notes:`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed packages/server-admin/test/fleet
  packages/server-admin/test/export-delete`, `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node
  autobuild/steps/tadm-checks.mjs clean`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS00`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS00` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Plan changes
  needed:`, `Merge notes:`

## Out of scope

- Merging `main`; anything that needs another track.

## Review

By an agent that did not see the work, on Opus at high effort. Read the free half as one piece for tenant isolation, the order of
locks, and rules that two files state differently. A reviewer does not run the full `pnpm verify` (contract section 1).
