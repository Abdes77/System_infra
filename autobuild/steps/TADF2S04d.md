# TADF2S04d · [free] Pure pieces: the account's limit

## Outcome

One pure file says how much to ask for when Meta's own limit of an account is set, whether what Meta then shows is right, wrong or not visible yet, and whether a campaign may start under it. A mistake here lets an account spend more than the customer paid, so it stands alone, with frozen cases, before the code that sends the requests.

## Read

- `autobuild/steps/TADF2-common.md`; `node autobuild/steps/tadf2-checks.mjs req Q41.1548`
- `packages/ads-wire-meta/src/change.ts` from `capText` on, `src/accounts.ts` `readCap`, the notes `getAccount` and `setAccountCap` in `src/notes.ts`
- `packages/server/test/advertising/platforms/meta/cases/`: `judgments.ts`, `cap.json`; in `order.json` the cases `set_account_cap.*`

## Owns

- `P/cap.ts`
- `PT/cap.test.ts`
- `PT/cases/cap.json`, `PT/cases/judgments.test.ts` (only what "The hidden rest" below says)

## Do not change

- All else in `PT/cases/`, and in the two files above every case "The hidden rest" does not name: written before this code, they are its specification. From the next step on both are frozen again.

## Interfaces

```ts
import type { WireAccount, WireContext } from '@erp/ads-wire-meta';
type Cap = WireAccount['cap'];

/** What the wire will write for these two amounts, read back as our minor units, rounded down. */
export function askedMinor(ctx: WireContext, amounts: { spentMinor: number; moreMinor: number }): number;
/** The input of `setAccountCap`. `atMost`: the amount asked for before, for the second request; else null. */
export function capRequest(ctx: WireContext, at: {
  before: Cap; ownSpentMinor: number | null; moreMinor: number; shareLeftMinor: number | null; atMost: number | null;
}): { spentMinor: number; moreMinor: number } | { refuse: 'share_unknown' | 'share_used_up' | 'spent_unknown' };
/** The least share of the funds with which a limit can be asked for: one whole unit, in PKR two rupees. */
export function leastShareMinor(ctx: WireContext): number;
/** What a look at the account says, `sinceSetMs` after the limit was set. */
export function judgeCap(at: {
  asked: number; usedSpentMinor: number; wholeUnitMinor: number; after: Cap; second: boolean; first: boolean; ownSpentMinor: number | null; sinceSetMs: number;
}): 'done' | { lookAgainMs: number } | { again: { spentMinor: number } } | { refuse: 'not_confirmed' | 'cap_unclear' };
/** A cap, a share of one whole unit or more, and the cap leaves less than 5 % above it. */
export function mayStartUnder(cap: Cap, shareLeftMinor: number | null, wholeUnitMinor: number): boolean;
```

**Settled** (the rules stand in `cap.json` and in S01c's brief; where they are stricter than the spec, they win)

- `capRequest`: what was spent plus the smaller of `moreMinor` and `shareLeftMinor`, both unknown values refused; less than one whole unit of the currency left, 0 included: `share_used_up`, whatever limit stands there (the core pauses the campaigns, S07); never above `atMost`. **Never more than spent plus what is left, not by a cent.** **`moreMinor` alone is never enough**: it was fixed when the change was written.
- **The hidden rest** (decided by the chain session on the strict line: never more than the share, not by a cent). Where Meta's unit is **finer** than ours, `getAccount` rounds what was spent up. PKR: Meta counts 10,040 hundredths, we read 101 rupees; with a share of 20, "121.00" would leave 20.60. The rest is always less than one of our units, so `capRequest` takes **one of our minor units off** the smaller of `moreMinor` and the share: 101 and 19, written "120.00",
  leaves 19.60. It does so for every request in such a currency, also when 0 was read: one rule, and it costs one rupee.
  - Which currency it is, the wire tells, no table: `spend_cap` for one whole unit has more decimals than `currencyDigits`. Today that is PKR alone; a test over all currencies of the wire says so.
  - **When that leaves less than one whole unit** (a share or a `moreMinor` of 1 rupee): `share_used_up`, as for every share below the least. `leastShareMinor` says the least, and the core pauses by the same number (S07): with "one whole unit" it would propose a limit at 1 rupee that is refused again and again. S10 hands the same number to `mayStartUnder` in the place of the whole unit.
  - **The first limit has the rest too, and a larger one:** our own figures are a sum of days, each rounded up, so 30 days can hide almost 30 rupees. The one unit off does not cover that. `judgeCap` does: Meta then shows less spent than was used, which is `again`, and the second request reckons from Meta's own count with a rest below one rupee. No start goes out before `done`. The same holds in every currency when our figures are too high.
  - `mayStartUnder` keeps the 5 % of the spec; the rest of below one rupee stands inside it for shares of 20 rupees or more. Named for TADF2S19.
  - **Cases corrected** in `cap.json`: `pkr_share_1` is `share_used_up`. New: `pkr_share_2` (1500 and 1), `pkr_hidden_rest` (before 101 spent, share 20: 101 and 19), `pkr_change_1` (`share_used_up`), `pkr_first` (no limit, 1500 of our own, share 100: 1500 and 99), `pkr_second` (`atMost` does not take a second unit off when it already cuts lower), and under `judge` `pkr_days_rounded_up` (first, 1530 used, Meta shows 1501: `again`). In `judgments.test.ts` the test's own rule of the request
    learns the unit off, its currencies written out there. `order.json` has no case in PKR and does not change.
- `judgeCap`: not visible is asked again every 60 seconds for 15 minutes; a first limit with spending before it is looked at once more at 15 minutes; a lower count gives `again` once.
- `askedMinor` holds **no table of currencies**: it calls the wire's own `setAccountCap.build`, reads `spend_cap` from the finished body and turns that decimal text into minor units with whole numbers (`BigInt`). So the binding expects exactly what leaves. What `build` throws goes through: a currency Meta does not list or we do not know can have no cap (TADF2S04e).
- `getAccount` gives `cap: null` for "no cap" **and** for a currency Meta does not list or we do not know. No start is allowed either way.
- What Meta counts is counted **in its own unit**: the generated accounts draw the spending and the limit in whole units or hundredths as Meta has them and read them through the wire (review of TADF2S01c: 1.50 TWD spent plus 1.00 is written as `"2"`). `ownSpentMinor: null` is never read as 0, also when it becomes null between the request and the look.
- A number that is no safe whole number of 0 or more throws. 5 % is reckoned in whole numbers (`left * 100 < share * 105`), and `left <= share` is allowed, both only with one whole unit of the share or more.
- **Later wiring.** S10 calls these from `nextStep`, from the `waitWhen` of the looks and the `expect` of `readBack`, and from `checksBeforeStart`. The file does not change then.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S04d.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S04d <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `Rule 14:`, `Provides:`, `Cases corrected:` (each id, before and after), `Free half:` (what stands, for the pause: files, open points, what S05a must look at first)
- `cap.test.ts`: every case of `cap.json`; 2,000 generated accounts (seeded; USD, JPY, TWD, BHD, PKR): what is asked is never above spent plus the smaller of the two; **and what Meta then lets the account spend, reckoned in Meta's own unit from its own count, is never more than the share, in no currency and without an exception** (Meta's count drawn in hundredths, PKR with every rest from 0 to 99); with less than `leastShareMinor` nothing is asked; never above `atMost`; and what the wire's `getAccount` reads from Meta's answer to it is judged right
- a generated account whose count starts anew at the first limit, at once or up to 14 minutes later, or once more at the second, is never left with more than was meant when the judgment says `done`; one that starts anew only after a `done` cannot be seen here, and `mayStartUnder` then refuses the next start: a case shows it
- a first limit in PKR over 30 days, each rounded up: `again`, then `done` with no more left than the share
- `cap: null` never becomes 0 anywhere: a test for each function
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/cap.test.ts packages/server/test/advertising/platforms/meta/cases/judgments.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04d` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- Any request, key or state of a change (S10); who proposes a limit and when (S07).

## Review

By an agent that did not see the work. Find numbers with which an account could spend more than its share after a `done`; start with the count that starts anew, with money spent while the change waited, and with rounding.
