# TAB4S02b · The rows of a proposal, and the money

## Outcome

One question is claimed once, paid once and saved once, whatever two processes do at the same time and wherever one of them is killed. The month's amount is never passed by questions that run together.

## Read

- autobuild/steps/TAB4-common.md; packages/db/migrations/platform/4330_experiment_proposals.sql
- packages/server-admin/src/playbooks/store.ts: claim, lease, compare-and-set of a generation, the exemplar
- packages/server-admin/src/experiments/store.ts; packages/server/src/ai/prices.ts (`costOf`, null for an unknown model)

## Owns

- packages/server-admin/src/experiments/propose/{home.ts,store.ts,money.ts,settings.ts}
- packages/server/src/experiments/propose/hash.ts and its export in packages/server/src/experiments/index.ts; there also `export { costOf } from '../ai/prices.ts'`, because no entry of `@erp/server` that `server-admin` may import has it; both names in the exact list in packages/server/test/experiments/kinds.test.ts
- packages/server-admin/test/experiments/propose/{store.test.ts,money.test.ts,ai-settings-lock.ts}

## Interfaces

- `home.ts`: the type `ProposalHome` that the platform fills here and a tenant in TAB4S05b, so that choosing, asking and entering know one shape and never which database is behind it. `Proposal` is the row in camel case.
  `{ scope; read: Reader; addDue(subjects, now); begin(subject, holder, now): Promise<Held | 'taken' | 'amount_used' | 'off'>; finish(held: Held, saved: Saved, now): Promise<Proposal | null>; closeLost(now): Promise<number>; move(id, rev, change: Change, now, tx?): Promise<Proposal | null>; toEnter(now, most): Promise<Proposal[]>; of(kind, subject): Promise<Proposal[]>; get(id); nextDue(): Promise<Proposal | null>; dropDue(id): Promise<boolean>; chosenOn(day: string): Promise<number>; testsOf(kind, subject): Promise<{ open: boolean; returnedAt: Date | null }>; expired(now, most): Promise<Proposal[]>; lastAsked(): Promise<Date | null>; versionsTried(kind, subject, inUse: Json): Promise<string[]> }`,
  `Held { proposal: Proposal; holder: string; month: string }`, `Saved { state: 'written' | 'refused'; content?; reason?; inUse?: { ref: string; content: Json }; codes: string[]; spent }`; `inUse` is the version that was in use **when the question was asked**, required with `content`, and `finish` stores it as version `a`. The home never asks `current` itself: another version may have come into use while the model wrote,
  `Change { state?; codes?; forecast?; amounts?; versions?; testId?; testRev?; enterAfter?; decidedBy? }`.
- **`begin` claims and reserves, `finish` settles and saves, each as one act of its home.** For the platform each is one transaction: `begin` takes the `due` row of the subject (one unanswered row per subject), `finish` answers null and writes nothing, the money included, when `holder` lost its lease. A tenant has two databases and its own order (TAB4S05b). Nobody else calls `reserve` or `settle`.
- `move` compares `rev`, adds one and answers null for another. **With `state`** only along the arrows of the common page; `waits_since` is `now` when it gets to `waits` and null when it leaves it; to `waits` only with a `testId` and a `testRev`; `enter_after` is null outside `written`; `decidedBy` only with `state`. **Without `state`** it changes the other members and nothing else. With `tx` it writes in the caller's transaction, so that a draft, an audit row and the proposal are one act.
- `nextDue`: the oldest `due` row. `dropDue` deletes a row only while it is still `due` (true when it did). `chosenOn('YYYY-MM-DD')`: rows of that UTC day by `at`, all kinds, every state. `testsOf`: `open` for a test in `running`, `waits` or `watching`, `returnedAt` the end of the last one `returned`. `expired`: `written` rows whose `at`, and `waits` rows whose `waits_since`, is 30 days old, oldest first; so a `too_few` proposal of day 31 that staff take up has its own 30 days. `lastAsked`: the newest `asked_at` of the home, without rows closed as `amount_used`, `not_asked` or `unavailable`.
- A later step may add a member it needs to `ProposalHome` and to the home it owns; it names it in `For later steps:`.
- `toEnter`: rows `written` whose `enter_after` is null or past, oldest first.
- **No database error leaves the store**: the detail of a 23514 or 23505 holds the row, and so a version's text and the reason (rule 7). Both become a code of our own. A null of `versions`, `forecast` or `amounts` is written as SQL null, never as JSON null, the way `columnsOf` of packages/server/src/experiments/row.ts does. A case plants a mark in a version that breaks a check and finds it in no error.
- `store.ts`: `platformHome(): ProposalHome`. `addDue` and `finish` refuse a kind that is unknown or of scope `tenant` (`wrong_home`), nothing is written. A 23505 on `(kind, subject, sha256)` inside `finish` undoes that whole transaction; `finish` then runs once more by itself as `refused`, `tried_before`, `sha256` null, so the money is settled exactly once. `versionsTried`: the hash of every version `b` to `d` of every test of the subject, of `inUse`, and of every proposal of it.
- `hash.ts`: `proposalHash(content: Json): string`, sha256 of `canonicalJson` (`@erp/workflow`). It stands in `@erp/server`, because `server-admin` may not import `@erp/workflow` (.dependency-cruiser.cjs); it is imported from `@erp/server/experiments`.
- `money.ts`, for both homes, each with the caller's transaction as first argument: `reserve(tx, kind, scope, now): Promise<'ok' | 'amount_used' | 'off'>` locks the settings row; `off` when `on` is false; `amount_used` when this month's sum plus 1,000,000 is above `month_most_micro_usd`, or when for scope `tenant` the tenants' part would pass half of that amount; else it adds 1,000,000 and one call. `settle(tx, kind, month, spent)` replaces the reserved dollar by the true cost (`ceil(costOf × 1,000,000)`). `spent.usage` null, or a cost that is null, leaves it; **a usage of zeros costs 0 whatever the model, also without one**: else each 503 would leave a dollar booked, and the tenants' half of a month would be gone in minutes. `roomFor(scope, now)`: the same question without a lock and without a change, to ask before a row is written. `monthUse(now)`; `monthIsUsed(now)`: true exactly when `roomFor('platform', now)` answers `amount_used` (49.5 of 50 dollars can ask nothing more either).
- `settings.ts`: `readAiSettings(conn)`, `saveAiSettings(tx, { rev, on, monthMostMicroUsd })`, `changed_since` for another `rev`.
- **One clock**: the platform database's. `proposalClock(): Promise<Date>` reads it; the runner asks it and hands the answer on as `now`. No function of `propose/` reads another clock and no SQL there says `now()`, so a lease means the same to two processes on two machines, and a test sets the time.
- `ai-settings-lock.ts`: `holdAiSettings(): Promise<() => Promise<void>>`, after packages/db/test/ads-managers-lock.ts: a session advisory lock (key `4330000001`) on a migrator connection of its own; when it gets it and again when it gives it back, the settings row is as the migration made it, and `platform.experiment_ai_use` and `platform.experiment_proposals` are empty. A process that dies loses the lock, and the next holder cleans up. **One file does not take it**: packages/db/test/experiment-proposals-tables.test.ts (TAB4S02a) commits a `due` row of the kind `test.at_once` for a moment. So a test here uses kinds and subjects of its own and a clock of its own in the past (year 2001: its rows are then the oldest, and that row is never `nextDue` before them), looks at its own ids only, and never expects a whole table to be empty or `nextDue` to be null.
- A claim lasts `PROPOSAL_LEASE_MS` = 600,000 from the `now` of `begin`. `closeLost`: an `asking` row whose lease ran out becomes `refused`, code `lost`, its dollar stays. A `due` row older than a day is deleted: nothing was asked.

## Done when

- store.test.ts, on the real database: `finish` with a `content` and without `inUse` is refused, and version `a` is what was handed in although `current` answers another; two `begin` at once, one wins; a `finish` by a holder that lost its lease changes neither the row nor the month; a process killed between the statements of `begin` and of `finish` leaves both or neither; every arrow that is not on the common page is refused; a tenant kind is refused and leaves no row; a source test finds no other clock; `dropDue` beside `begin`: one of them; a `waits` row that came from `too_few` on day 31 is not `expired`, 30 days later it is; `move` without `state` leaves state and `waits_since`; `move` in a `tx` that is rolled back changes nothing; a repeat that reaches the unique index is `tried_before` and counted once
- `TAB4 attack 12: …` 20 reservations at once with room for 3: exactly 3; the same for the tenants' half
- money.test.ts: known price, unknown model, no usage, zeros with an unknown model and with none; `monthIsUsed` at 49 and at 49.000001 of 50 dollars; the month changes at 00:00 UTC and an answer after midnight is settled in the month it was reserved in; `on` false; amount 0; `roomFor` answers as `reserve` would
- docs/DECISIONS.md: reserve and settle; that "tenant kinds together use at most half of the month" (the gate's words), so that one kind with a question per week and tenant cannot stop the platform's own; the one clock
- the three phases and one full `pnpm verify` exit 0

## Out of scope

- Which subject is due (TAB4S05a), the tenant's home (TAB4S05b), the model.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests --attacks '12' packages/server-admin/test/experiments/propose/store.test.ts packages/server-admin/test/experiments/propose/money.test.ts`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'tenant kinds together use at most half of the month'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S02b`
- `node autobuild/steps/tab4-checks.mjs report TAB4S02b 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
