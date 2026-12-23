# TADCS10a · The rules of targets, and when bidding may count on results

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It may be built
  beside one of TADCS04, 05a, 06, 09b; they own no file in common but `docs/DECISIONS.md` (from a worktree your lines stand in
  the report).
- Requirements: Q41.1715. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1715`

## Outcome

What to do next about a target (take, make, wait, ask staff), when a campaign at LinkedIn must be tied to it and what the answer
means, and whether an advertising account shows enough results to bid on are answers of pure functions.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4.15 4.16 4.21 4.22 4.25 4.26 4.32 4.33
  5.wire-shape` (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its
  section 4)
- with `req`: Q41.1715
- autobuild/SPEC.md "What the five wires do with results", the lines "Id of a target" and "After a target was made"
- `packages/ads-wire-linkedin/test/fixtures/{listConversions,createConversion}/`,
  `packages/ads-wire-meta/test/fixtures/createConversion/` (what a wire answers)

## Owns

- `packages/server/src/advertising/results/targets-rules.ts`
- `packages/server/src/advertising/results/bidding-rules.ts`
- `packages/server/test/advertising/results/targets-rules.test.ts`
- `packages/server/test/advertising/results/bidding-rules.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `targetKind(platform, kind)`: `both` at Meta and TikTok, else the kind. `targetName(kind, marker)`: `Leads qualified
  <marker>`, `Customers won <marker>`, `Leads and customers <marker>` (default 21), the marker 12 characters given by the
  caller: at most 40 characters.
- `nextTargetStep(input)` → `{ do: 'list' | 'make' | 'wait' | 'take' | 'choose' | 'next_number', … }`. Input: the row (or none),
  the last complete list (id and name, when it was read) or none, the answer of the last `createConversion`, platform, kind,
  whether the account is connected, `chosenAt`, `now`.
  - The list is always read first; ours by its exact name: `take`. None of ours: `make`.
  - `making` and the answer was lost: the list is read until the name is there; made again only after **two complete lists
    without it, 60 seconds apart**. A list that broke off counts for nothing.
  - **Google, a connected account, kind `qualified`** (default 32): ours not there by its exact name and `chosenAt` null:
    `choose`, whatever else the list holds; its `choices` are the list and `new`. Staff chose `new`: as any other.
  - Refused with `conflict` or a taken name: an empty list: the next number, at most 3 times; else `choose` with at most 50
    choices and `new` (default 22). A foreign target is never taken by itself, also when it is the only one. One with **exactly
    our name** is `take`: that it may be another tenant's is seen by the route (TADCS10b).
  - `missingSince` in and out: when the first complete list without our name was read.
  - Gone: the next number, at most one new target a day per account and kind.
- **LinkedIn has one rule per kind and account** (default 25; not what Q41.1715 says of newer ad groups). `nextTie({ platform,
  adGroupId, adGroupUnknown, originAt, row, now })` → `{ go: true } | { tie: true } | { waits: nextAt }`: another platform: go;
  `adGroupUnknown` and the origin younger than 7 days: waits an hour, older: go (default 33); no ad group: go; no row: tie;
  `tied`: go; `tying` or `refused`: tie again when `next_at` is reached, else wait. `tieAfter(outcome, attempt, now)` → `{
  state, nextAt, alarm }`: taken: `tied`; lost or `unknown`: `tying`; a certain refusal: `refused`; not sent or a rate:
  unchanged, after the wait (default 26). `outcome` is a small type of our own.
- `mayMakeTarget(made, now)`: at most one new target a day and 20 per account and kind, then `stopped` (alarm `results_target`):
  the second net.
- `routeIdOf(platform, accountExternalId, targetId)`: the target's own id at Meta and TikTok, `<account>/<target>` elsewhere.
- `showsResults({ platform, minSent, minShare, shown, days })` → `'ready' | 'removed' | 'keep'`. `days` are the last 14 days,
  newest first, each with `sent` and `all` of the `qualified` rows in the 30 days before its end (default 16). Google: `ready`
  when the newest day has `sent >= minSent` and `sent * 100 >= all * minShare`; shown and one of both missed on **all 14** days:
  `removed`; else `keep`. Every other platform: `removed` when shown, else `keep`. `won` is not an input. Whole numbers only.

## Done when

- `targets-rules.test.ts`: every step from no row to `ready`; a lost answer with the name found, not found once, not found
  twice; a list that broke off; a conflict with an empty list three times, with one foreign entry; a foreign entry of our name
  is `take`; a connected Google account with an empty list and with one entry, for both kinds; staff chose `new`
- LinkedIn: no ad group, one that is not ours yet on day 2 and 8, no row, `tying` before and after its time, `tied`, `refused`;
  every outcome of a tie; no state but `tied` ever lets a result go; the second new target of a day, the 21st
- `bidding-rules.test.ts`: no result, 29 of 29, 30 of 30, 30 of 37, 30 of 38, 30 of 60; shown and 13 days missed, 14 days
  missed; other platforms
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/targets-rules.test.ts
  packages/server/test/advertising/results/bidding-rules.test.ts`, `node autobuild/steps/tadc-checks.mjs attacks TADCS10a`,
  `node autobuild/steps/tadc-checks.mjs scope TADCS10a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Calling a platform, routes and rows (TADCS10b); counting the days and writing the row (TADCS11).

## Review

By an agent that did not see the work, on Opus at high effort. Find an order of answers after which two targets of ours stand at
the platform for one kind, and one after which a target that is not ours is used. Do not run the full `pnpm verify` (section 1).
