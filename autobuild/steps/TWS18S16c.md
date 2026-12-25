# TWS18S16c · Acceptance of the rebuilt track

## Outcome

One full verify is green on the final tree, and the gate has run the browser suite, K1, K2, K4 and the whole of KWS9. Your report holds what the closing message needs.

## Read

- autobuild/steps/TWS18-verify.md; the lines `Deviations:` and `Notes` of autobuild/reports/TWS18S08.md to TWS18S15.md

## Interfaces

1. Run the full verify for TWS18S16c as autobuild/steps/TWS18-verify.md says, then `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` and the modes `scope`, `docs`, `kept` and `ticket` of autobuild/steps/tws18-checks.mjs. Do **not** run `pnpm test:e2e` or the KPIs: the gate does, and KWS9 (e) measures time, so nothing may run beside it.
2. The report has, each with its text on the same line, the lines `Deploy:` (migrations 4578 and 4579, `SITES_SIGNING_KEY`, the cron), `Deleted files:` (`git diff --name-status --diff-filter=D` against the merge base with `origin/main`, without autobuild/archive) and `For the chain session:`. The last one names, below it, for the specs a step may not change:
   - TWS1: `doorState()` in `/api/health`; `GET /_s/ticket?for=` answers `ticketAnswer` behind a `createMemoryRateLimiter`; an instance that makes pictures needs 1 GB.
   - TWS8: `Ticket.digest` with `askAgain` keeps corrected words; the two readings of TWS18S13 with TWS8's rule: how many people without script it marks suspect, with and without robots.
   - every caller: a line in `DOOR_RULES` **and a driver** in packages/server/test/sites/door/drivers.ts; `perSite` only marks as `suspect`, so an endpoint for which that means nothing caps its writes with `countDoor`; `countDoor` counts for one app.
   - the chain: TWS18 lands only after TWS7 is in `main`; then merge `main` again.
   - whatever the reports list for others, and any reading that is not at its target.
3. A red command that is no mere fault in the form of a report: `STATUS: BLOCKED` with the command and its last output (PLAN_REVIEW.md, procedures 4 and 5). Do not claim K1, K2, K4, KWS9 or the browser suite.

## Done when

- `node autobuild/steps/tws18-checks.mjs verified TWS18S16c` and every command of point 1 exit 0.
- `node autobuild/steps/tws18-checks.mjs says TWS18S16c 'Deploy:' 'Deleted files:' 'For the chain session:'` exits 0.

## Out of scope

Code, documents, merging `main`, the pull request.
