# TADMS07b · TikTok's three calls in the door's table

- Mark: after TADH, TADT. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1212. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1212`.

## Outcome

The list of transfers, the list of trades and the closing of an account pass TADH's door, for one named account each, and nothing
else does.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.13 8`
- with `req`: Q41.1212
- `packages/server/src/advertising/transport/accounts.ts`: `MANAGER_CALLS`, `checkManager` and the reading of ids at TikTok;
  `sendManager` (`target`); `packages/server/test/advertising/transport/{accounts.test.ts,requests.ts}`
- `packages/ads-wire-tiktok/src/transactions.ts` (TADMS07)

## Owns

- `packages/server/src/advertising/transport/accounts.ts` (three rows, and the reading of `advertiser_ids` and
  `filtering.account_ids`)
- `packages/server/test/advertising/transport/{accounts,requests}.test.ts`, `packages/server/test/advertising/transport/requests.ts`
  (samples)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The rows exactly as Q41.1212 gives them. The second look covers one id and refuses two, none, and an id under another name.
- One sample per row and its swapped form, in the form of the others there. The request of each sample is what TADT's real wire
  builds: made once with it, written down, and compared with the fixture of TADMS07, because the server does not import a wire.
- A line in `docs/DECISIONS.md`: the table grew by three rows, why, and that it was reviewed as a contract.

## Done when

- each sample passes with its `target`, is refused without it and in each swapped form; the list of trades needs none; the closing
  is refused for `sendWire` and `sendDiscovery`
- every older test of `transport/` passes unchanged
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh tadt`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/transport`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS07b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS07b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Everything else in `transport/`.

## Review

By an agent that did not see the work, on Opus at high effort. As a frozen contract: read the three rows against TikTok's pages, and
try two ids, an id as a number, a nested or repeated member. A reviewer does not run the full `pnpm verify` (contract section 1).
