# TADT2S11b · Spending that TikTok lists nowhere

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1581. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1581`.

## Outcome

Money that TikTok lists nowhere stops new spending of that tenant everywhere and says so in plain words, until it is over. In an account of ours it
stops the account. Nothing else that runs is touched.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.14 5.22 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/server/src/advertising/limits/guard-input.ts` (the row `account:<our account id>`, TADSS13),
  `packages/server/src/advertising/sync/figures.ts`, `packages/server/src/advertising/sync/` (`storePage`, `completeRead`, TADSS22a, 22b),
  `packages/server/src/advertising/changes/` (`stopIn`), `registerNeeds` (TADSS25c), all as merged; behaviour 5 in the report of TADT2S05
- `packages/ads/src/guard.ts` (`GuardItem`); `packages/ads-wire-tiktok/src/figures.ts`; `packages/i18n/locales/en.json` (how a need's text is named)
- `packages/server/src/advertising/platforms/tiktok/start.ts`; `packages/server/test/advertising/platforms/tiktok/errors/unknown-money.json`

## Owns

- `packages/server/src/advertising/platforms/tiktok/{unseen,needs,start}.ts` (in `start.ts` one line that registers the need)
- `packages/server/src/advertising/limits/guard-input.ts`, `packages/server/src/advertising/sync/figures.ts`, the file of `completeRead`
  (`packages/server/src/advertising/sync/figures-store.ts`, as merged)
- `packages/i18n/locales/{en,ar-XB}.json` (one text)
- `packages/server/test/advertising/limits/guard-input.test.ts` (added cases),
  `packages/server/test/advertising/platforms/tiktok/{unseen,start}.test.ts`

## Do not change

- `packages/ads/**`; the fixtures of TADS's guard input; the rows of another platform; `changes/**`
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **The difference** (TikTok only), per day: figures of level `account` less the sum of level `campaign`, both of **one** reading, `account` asked
  first, never below 0. TADS writes it as the row `account:<our account id>`, counted as a paused item. New, in the guard's input: while it is above 0
  on one of the last 3 days (today included, account's zone), that item is `active`, `ours: false`, `dailyMinor: null`, `endDay` the account's today.
  So the guard refuses raises in all accounts of the tenant at every platform, and TADS lets them wait; pauses, lower budgets and running ads go on.
  **Nothing is ever taken off here.**
- **The need `unseen_spending`**, ours, for the tenant: "something spends in your TikTok account that is in no campaign list, most likely a promoted
  post; end it in TikTok". `needs.ts` gives the provider; `startTiktok()` registers it (contract 5.22). It ends by itself after 3 days without a
  difference; then what waited is judged anew (`wakeWaiting`, as merged).
- **A managed account**: a difference of at least one whole unit of the currency on one day, in two readings at least 60 minutes apart: `stopIn` for
  the account, cause `changed_outside`, with its alarm; staff end it. **For this stop alone** (contract 5.14) the figure that was stored for a
  campaign of ours and that day **before** `completeRead` sets it to 0 for being missing is taken off. It must be read in the transaction of
  `completeRead`, before the zero, and is kept with the first reading: `ads_accounts.unlisted` = `{ day, minor, seenAt, known }`, written through
  `commitChange`'s transaction like the other marks of a reading. A campaign that comes back in the list leaves `known`. The column is emptied when
  the difference is over.
- No request more than TADS makes already. Nobody's guess: never "the rest of the account's limit", never 0.

## Done when

- `cases --step TADT2S11b` passes, **with the real wire and the speaker**
- `unseen.test.ts`: a promoted post in one of three accounts: the raises of all three wait, none is refused, no `limit.near`; it ends, and all go on
  after 3 days; it goes on for a month, and campaigns end at their end days; the limit really reached: `limit.near` once; 400 campaigns with half a
  cent never make a difference; the second reading after 59 and after 61 minutes; a removed campaign of ours missing in both readings, alone (no stop)
  and with a stranger's spending beside it (stop); another tenant is not touched
- `start.test.ts`: after `startAdsBindings()` the need is registered, once after two calls, and nothing is sent; the lock on transfers as before
- the guard inputs of the four other platforms are the same as before; the text stands in the catalog, and `pnpm i18n:test-language` leaves no
  difference
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/unseen.test.ts packages/server/test/advertising/platforms/tiktok/start.test.ts
  packages/server/test/advertising/limits packages/server/test/advertising/sync`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S11b`,
  `node autobuild/steps/tadt2-checks.mjs proof KAD2`, `node autobuild/steps/tadt2-checks.mjs proof KAD3`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S11b` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S11b` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`

## Out of scope

- Seeing GMV Max, which no figure shows (TADT2S23 writes it into the threat model); stopping a person's promoted post (we cannot).

## Review

By an agent that did not see the work, on Opus at high effort. Find spending of a stranger that the deduction hides. Then find a tenant that is
stopped for ever and is not told why, and a managed account that is stopped by our own removed campaign. A reviewer does not run the full `pnpm
verify` (contract section 1).
