# TADSS13b · What advertising needs, what is left for an account, and its cap

> **DO NOT BUILD YET** (25 December 2026). The cap rule of contract section 12 (sixth round) is argued, but the runs on its last text are missing (`autobuild/PLAN_REVIEW.md`, "Round six"). The orchestrator takes this line out when both models are at 0 and every planted fault is found.

- Mark: needs TADK. Exactly: `worstCase` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from
  the specs") first; the merged code wins over this brief.
- Requirements: Q41.1135. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1135`

## Outcome

Lead finding knows what advertising may still need, and a binding knows how much of the money an account may still use, each from
the figures of the guard. One pure rule says which cap an account gets, and when.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/limits/{guard-input,share,funds}.ts
- the hand-over of part 39, "TADS" 6: autobuild/specs/part-39/HANDOVER.md
- docs/design/part-41.md lines 295 to 320; the requirement Q41.1164
- autobuild/steps/TADS-part-a.md, A: `ApplyFacts.account`
- packages/server/src/advertising/platform-fees/fees.ts (TADSS07c); contract section 11

## Owns

- packages/server/src/advertising/limits/ads-needs.ts, limits/share-left.ts, limits/cap.ts; changes/journal.ts (`isCapUnderWay` and its SQL)
- packages/server/test/advertising/limits/{ads-needs,share-left,cap}.test.ts

## Do not change

- `limits/guard-input.ts` (TADSS13) but for an export.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `limits/ads-needs.ts`: `adsNeeds(tx)` word for word as in the hand-over (point 6). From `budgetTotal`, `buildGuardInput` and `worstCase`, never from a sum of its
  own; **`budgetMinor` is 0 when no budget is in force** and is not lessened by the share; what cannot be computed is `unknown`,
  never 0. It takes the locks itself, from `ads_settings` on; the caller may hold none of a later table.
- `shareLeft(tx, { accountId })`: the account's share of the funds that are left, the amount the daily cap of Q41.1164 is computed
  from. Rounded down, never below 0; the shares of all managed accounts together never exceed what is left after `openMinor` of lead
  finding. **Null** for a connected account, without a funds row, or when anything is unknown. TADSS16 puts it into
  `facts.account.shareLeftMinor`; TADSS20b's cap uses this same function.
- What an account has spent is `accountSpent` (TADSS22a), the figures of level `account`; null there is null here.
- `shareLeft` takes the caller's transaction and locks what `budgetTotal` locks; it can be called from the daily job (TADSS20b) and
  from the record (TADSS16), both of which hold `ads_settings`. A test calls it in a transaction that already holds `ads_settings`.

**From the finished steps (23 December 2026, chain C):**

- `accountSpent(on, accountId, now)` takes `now` (TADSS22a).

**Replan of 25 December 2026** (it wins over the lines above):

- **`shareLeft` is the one place where the platform's fee is held back** (orders 484 to 545). First the account's share of the money
  left, as above and without any fee; then `mostWithFee(share, dearestRatePpm(platform, day))`, rounded down. The rate is the dearest of
  the platform's table **whatever countries the plan names**: 100.00 left at Meta or Google is 95.23. No caller and no binding takes it
  off again; `adsNeeds`, the guard, `notBookedMinor`, `leftMinor` and the ceiling do not know it.
- A platform without rows in the table: null, so no cap, never the full share.
- (30 December 2026) **The reserve is the same for every tenant, whoever pays the fee** (contract section 11, CF8): neither the terms nor `country_fees_at` is read here. A country fee that is booked has lowered the money left already and is not taken off again; one that is not booked yet is not looked for. No other line of this brief changes. **For the replan that takes the block at the top out**: "a country fee is booked" is an event that lowers the money received without a refund (contract section 11, "For whoever reads section 12 anew"); it goes into the generated days of `cap.test.ts`, judged as after a small refund.
- The held-back part is not lost: with 100.00 received and 95.23 spent the next answer is 4.54, then 0.21. A test walks that down.
- **`limits/cap.ts`** holds the rule of contract section 12, the whole of "The cap": pure `nextCaps(facts)`, `capMayLeave(facts, accountId, moreMinor)`, `capEffect(facts, accountId, moreMinor)` (`raises`, `lowers`, or null while the platform is not confirmed: contract section 13) and `nextCapReading(before, read, figuresMinor, traits)`, which makes the stored reading from the one before (the base, also below 0: made when nothing ran for the lag, else only rising; the sign; not confirmed); `LOWER_WAIT_MINUTES` = 12 and `capPause(facts, accountId): 'now' | string | null` (at once, the instant, or none: number 5); and
  `capFacts(tx, { now })`, which reads the newest reading (4116), **every limit that can have been at work since it began** (contract section 12, (b)), since when nothing of the account has run, those written with their `since`, `wait_reason` and `next_at`, those sent today, whether a stop stands, and `capUnitsConfirmed` of each platform. TADSS15c claims with it, TADSS20b proposes with it, TADSS22b stores with it and asks it after a reading; nobody else decides on a cap.
- `isCapUnderWay` and its twin in SQL (changes/journal.ts) see `sending`, `unknown` and any open or recorded changing step (`open_step`, `partial`), **whatever its key**: today they look for the key `cap` alone, so Meta's cap after `cap_before` and Google's `propose_cap` in doubt count as not under way, and the run that would cancel them throws
  (run on the branch). The cases of TADSS15a stay as they are.

## Done when

- **a counter that starts anew**: 100.00 received, limit 80.00, counter 60.00 under order A; the next reading says 0.00 under order B: a sign: its campaigns are paused in that run, no account of the tenant is raised or started, and 60 minutes after the pause was read back a reading makes the base and it goes on. The same with a lower counter of the same id, with figures 3.00 above base + counter, and with a second fall during the pause; a fall of 0.20 pauses nothing. Planted fault: the id left out of the comparison turns it red
- **`cap.test.ts`, sequences of one day**: 200,000 generated days (seeded, about a minute) of all that contract section 12 names under "What must always hold", with one to three accounts at different rates and traits; truth, counter and figures are three numbers, the figures behind by up to the lag, the counter older than the figures in a third of the accounts; after every event its seven sentences. **Each planted fault is found**: a cancelled row counts as proposed; the live counter
  plus `moreMinor`; the figures alone as spent; a counter that began anew counts as money that came back; a raise beside a sign, of this account or of another one of the tenant; a sign without a pause; each of the three signs not looked at; a base made while something runs, also when the counter stands still; the limit before a lowering forgotten, also while that one is in doubt; the reading's limit forgotten before the next reading; an old limit that still worked when the reading began counted as gone; a cap written and not sent left out of the others' sum; of two caps the new one counts, not the higher; a raise that does not see the others' caps; the fee left out of them; no lowering for another account; a shut account waits for a payment; a lowering only from 5 %; a cap
  proposed under a stop, and `refused` by it; `cap_full` that waits for an applied cap; no pause while a cap is in doubt, held or cannot be written; "no limit there" read as "nothing may leave"; **the platform's fact ignored; asked at the claim alone; a lowering cap that waits not counted; its clock started anew by each new amount; the newest reading for a step in doubt; the base left out; the base taken while the figures lag; the same key after somebody took the limit away; a start without a fresh look at the limit; a cap written as a lowering one and judged as such at the claim although it raises by then**
- **a cap never leaves while the platform is not confirmed, whatever the two numbers say**: Meta's (23.50 read as `2350`, `100.00` to be written) higher, lower and equal, a first cap, and the fact going away between writing, claim, sending and reading back: `capEffect` null each time, the campaigns paused in the same run when the caps do not fit, on again when they fit and it is confirmed; nothing waits for ever;
  **the base**: 300.00 on the counter, no figures, 250.00 received, nothing of ours ever ran: base -300.00, the share is the whole 250.00 and no pause; the same account first read after 40.00 of ours, figures an hour late: nothing of the 40.00 is lost at any moment, and the base only rises while it runs, and is exact at the first reading an hour after the last campaign stood still;
  `capPause`: a table of every state and every `WAIT_REASONS` value, with `next_at` before and after minute 12, null and in the past, and one reason that does not exist yet: `now` or an instant, never null while the caps do not fit and the account leaves more than its share
- `isCapUnderWay` with Meta's, Google's and Microsoft's own keys in each state, in TypeScript and in SQL alike
- a tenant that accepted the country fees and one that did not: the same `shareLeft` in every state; 4.76 booked as country fee: the next share is worked out from 4.76 less, once
- 100.00 at 5 %: 95.23 with a plan of the United States only and with one of Austria; two accounts at two platforms, each with its own
  rate, together with their fees never more than what is left; the walk down to the last minor unit; a platform without rows: null; on
  31 December and 1 January
- `ads-needs.test.ts`: no budget in force, no account, a closed one, no funds row, no rate, a limit above and below what was spent
- `share-left.test.ts`: two accounts with shares 3 to 1: together never more than what is left; connected, unknown, no funds: null;
  what lead finding holds open lowers it
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/ads-needs.test.ts
  packages/server/test/advertising/limits/share-left.test.ts packages/server/test/advertising/limits/cap.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS13b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Proposing the cap (TADSS20b).

## Review

By an agent that did not see the work, on Fable at high effort. Find a state in which either figure is higher than the money. Write a day after which an account with money stays shut, or two caps together pass it. Then look
for a second place that takes the fee off, or a first that forgets it. A reviewer does not run the full `pnpm verify` (contract section
1).

**A half-filled `cap_reading`** passes the check of the table (review of TADSS04b): whoever reads it takes an incomplete one as none, with a test case for each missing key.


**`adsAlarm` is never called by who holds the tenant's row** (review of TADSS05d): its count has no time limit and would wait for the caller itself. Collect the alarms and raise them after the commit.


**On `fable`/`high`** (contract section 2). Look first at: `adsNeeds`, `shareLeft` and the rule of the cap (money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS13b | second look at `adsNeeds`, `shareLeft` and the rule of the cap (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS13b'` |
```
