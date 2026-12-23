# TADT2S11a · Budgets nobody can read

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1576, Q41.1581. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1576 Q41.1581`.

## Outcome

A budget that nobody can read stops new spending of that tenant and says why, and a budget that can be known is not called unknown: a person's
campaign whose budget stands on its ad groups counts with their sum. Nobody is told that a limit is near only because something is unknown.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.1 5.3 5.4 5.12 5.16 7` (the contract file: short names, gate, rules, what the plan settled)
- Behaviours 2 and 3 in the report of TADT2S05; `packages/server/src/advertising/limits/guard-input.ts`,
  `packages/server/src/advertising/core/objects.ts` (`campaignEndDay`: the pattern of one function used in several places),
  `packages/server/src/advertising/changes/outside.ts` (`budgetNeeds`), `packages/server/src/advertising/sync/structure.ts` (how a complete reading of
  a kind is known; read only), `packages/server/src/advertising/watch/job.ts` (`near`)
- `packages/ads/src/guard.ts` (`raisingReasons`, `GuardItem`), `packages/ads/src/watch.ts` (where `near` is answered)
- `packages/server/test/advertising/platforms/tiktok/errors/unknown-money.json`

## Owns

- `packages/server/src/advertising/core/objects.ts` (one function), and its use in `packages/server/src/advertising/limits/guard-input.ts` and
  `packages/server/src/advertising/changes/outside.ts`
- `packages/server/src/advertising/watch/job.ts` (when `near` goes out)
- `packages/server/test/advertising/limits/guard-input.test.ts` (added cases),
  `packages/server/test/advertising/platforms/tiktok/unknown-budget.test.ts`

## Do not change

- `packages/ads/**` (the guard's rule stands); the fixtures of TADS's guard input
- **`packages/server/src/advertising/changes/claim.ts` and `packages/server/src/advertising/sync/structure.ts`**: that `unknown_budget` waits
  (`stale`), the need `budget_unknown` and the alarm `budget_unreadable` are TADS's (TADSS15c, 14b, 25c), for all platforms. They are proven here;
  what does not hold: `STATUS: BLOCKED` with the case
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **`campaignDaily(row, adGroups, reading)`** beside `campaignEndDay`: the campaign's own `dailyMinor` when it has one or a lifetime budget; else, at
  **TikTok only**, the sum over its ad groups, when **all** of contract 5.12 holds: `ours` false; at least one ad group that is not removed; each of
  those with a known `dailyMinor`; the ad-group list of the same structure reading complete, and no ad group row older than the campaign's. Else null.
  No ad group at all is null, never 0. The guard's input and `budgetNeeds` use this one function, so that the guard and the need never disagree.
- For the four other platforms the function gives the campaign's own value, and TADS's fixtures give the same input as before.
- **`near`** (Q41.1581 point 4): with an unknown budget the kernel answers `near` for every account of the tenant and looks every 15 minutes. The
  event `advertising.limit.near` goes out only when what is **known** has reached 80 % of a limit; the looks stay. Holds for every platform.
- **Proven with the real wire and the speaker**: the word vanishes after go-live, and returns; a campaign of ours whose budget raises itself (contract
  5.4): `set_budget` sends nothing and the core pauses it; an older Smart+ campaign on the ordinary path. Never "the rest of the account's limit",
  never 0.

## Done when

- `cases --step TADT2S11a` passes, **with the real wire and the speaker**, not with TADS's simulated wire
- `unknown-budget.test.ts`: the word vanishes with campaigns of ours running at TikTok and Google: raises of both wait, need and alarm come within one
  structure read, pauses work, all goes on when the word returns; an ordinary campaign made by hand blocks nothing; every row of contract 5.12, for a
  person's campaign and for ours; a list of ad groups that broke off after the first page
- 500 generated trees of campaigns and ad groups: the sum is never below what the ad groups may spend, and null whenever one is unknown
- the guard inputs of the four other platforms are the same as before; no `near` for an unknown budget alone, one when the known money reaches 80 %
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/unknown-budget.test.ts packages/server/test/advertising/limits
  packages/server/test/advertising/outside.test.ts`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S11a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S11a` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S11a` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`

## Out of scope

- Spending that TikTok lists nowhere (11b).

## Review

By an agent that did not see the work, on Opus at high effort. Find a way in which money nobody can read is counted as 0, or as less than it may be: a
removed ad group that still runs, a page that is missing, a campaign that got its own budget meanwhile. Does the need say something else than the
guard? A reviewer does not run the full `pnpm verify` (contract section 1).
