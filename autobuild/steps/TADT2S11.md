# TADT2S11 · Budgets and spending nobody can read

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1576, Q41.1581, Q41.1508. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1576 Q41.1581 Q41.1508`.

## Outcome

Money that nobody can read, or that TikTok lists nowhere, stops new spending of that tenant everywhere and says so in plain words, until it is over.
Nothing that runs is touched, and nobody is told that a limit is near when it is not.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.1 5.3 5.12 5.14 7` (the contract file: short names, gate, rules, what the plan settled)
- Behaviours 3 and 6 in the report of TADT2S05; `packages/server/src/advertising/limits/guard-input.ts`,
  `packages/server/src/advertising/sync/{structure,figures}.ts`, `packages/server/src/advertising/watch/job.ts`,
  `packages/server/src/advertising/changes/claim.ts`; the `registerNeeds` provider of TADS (as merged)
- `packages/ads/src/guard.ts` (`raisingReasons`, `GuardItem`), `packages/ads/src/watch.ts` (where `near` is answered);
  `packages/ads-wire-tiktok/src/figures.ts`
- `packages/i18n/locales/en.json` (how a need's text is named)

## Owns

- `packages/server/src/advertising/limits/guard-input.ts`, `packages/server/src/advertising/sync/{figures,structure}.ts`,
  `packages/server/src/advertising/watch/job.ts`, `packages/server/src/advertising/changes/claim.ts`
- `packages/server/src/advertising/platforms/tiktok/{unseen,needs}.ts`
- `packages/i18n/locales/{en,ar-XB}.json` (two texts)
- `packages/server/test/advertising/limits/guard-input.test.ts` (added cases),
  `packages/server/test/advertising/platforms/tiktok/{unseen,unknown-budget}.test.ts`

## Do not change

- `packages/ads/**` (the guard's rule stands); the fixtures of TADS's guard input; how another platform's rows are built
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **Unknown budget** (Q41.1576 point 4). Look first: TADS was asked for both halves. What is missing: in `changes/claim.ts` one line: a refusal
  `unknown_budget` is `waiting`, `stale`, and judged again after each complete read of structure or figures, like `no_figures`; in `sync/structure.ts`
  one place: the need `budget_unknown` for a campaign that is active and whose `dailyMinor` is null: to the tenant for a person's campaign, and to
  staff as an alarm once a day for every one, our own too. It names the campaign by our id, and ends with the first read that shows a budget. Both
  hold for every platform.
- A person's campaign whose budget stands on its ad groups (contract 5.12): if TADS takes it for unknown, its budget is the sum of its ad groups that
  are not removed; one unknown among them: null.
- **Unlisted spending** (Q41.1581), TikTok only. The difference per day: figures of level `account` less the sum of level `campaign`, both of **one**
  reading, `account` asked first, never below 0. TADS writes it as the row `account:<our account id>`, counted as a paused item. New: while it is
  above 0 on one of the last 3 days (today included, account's zone), that item is `active`, `ours: false`, `dailyMinor: null`, `endDay` the account's
  today. So the guard refuses raises in all accounts of the tenant at every platform; pauses, lower budgets and running ads go on.
- The need `unseen_spending`: "something spends in your TikTok account that is in no campaign list, most likely a promoted post; end it in TikTok";
  ends by itself after 3 days without a difference; then what waited is judged anew.
- **A managed account**: a difference of at least one whole unit of the currency on one day, in two readings at least 60 minutes apart:
  `changed_outside`, the account is paused by TADS's `stopIn` with its alarm; staff end it. Before that, spending our mirror knows for a campaign of
  ours that is missing from the `campaign` answer is taken off (contract 5.14).
- **No false alarm** (`watch/job.ts`): with an unknown budget the kernel answers `near` for every account and looks every 15 minutes. The event
  `advertising.limit.near` goes out only when what is **known** has reached 80 % of a limit; the looks stay. Holds for every platform.
- Nobody's guess: never "the rest of the account's limit", never 0. No request more than TADS makes already.

## Done when

- `cases --step TADT2S11` passes
- `unknown-budget.test.ts`: the word vanishes after go-live with campaigns of ours running at TikTok and Google: raises of both wait, need and alarm
  come within one structure read, pauses work, all goes on when the word returns; an ordinary campaign made by hand blocks nothing; a campaign with
  budgets on its ad groups
- `unseen.test.ts`: a promoted post in one of three accounts: the raises of all three wait, none is refused, no `limit.near`; it ends, and all go on
  after 3 days; it goes on for a month, and campaigns end at their end days; the limit really reached: `limit.near` once; rounding alone (400
  campaigns with half a cent) never makes a difference; the second reading after 59 and after 61 minutes; another tenant is not touched
- the guard inputs of the four other platforms are the same as before for TADS's fixtures
- both texts stand in the catalog, name no internal code, and `pnpm i18n:test-language` leaves no difference
- KAD2 and KAD3 pass (`C proof KAD2`, `C proof KAD3`)
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/unseen.test.ts packages/server/test/advertising/platforms/tiktok/unknown-budget.test.ts
  packages/server/test/advertising/limits packages/server/test/advertising/sync`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S11`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD2`, `node autobuild/steps/tadt2-checks.mjs proof KAD3`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S11` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S11` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`, `Built here:`

## Out of scope

- Seeing GMV Max, which no figure shows (TADT2S22 writes it into the threat model); stopping a person's promoted post (we cannot).

## Review

By an agent that did not see the work, on Opus at high effort. Find a way in which money nobody can read is counted as 0, or as less than it may be.
Then find one in which a tenant is stopped for ever and is not told why. A reviewer does not run the full `pnpm verify` (contract section 1).
