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

## Do not change

- `PT/cases/**`: written before this code, they are its specification.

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
/** What a look at the account says, `sinceSetMs` after the limit was set. */
export function judgeCap(at: {
  asked: number; usedSpentMinor: number; wholeUnitMinor: number; after: Cap; second: boolean; first: boolean; ownSpentMinor: number | null; sinceSetMs: number;
}): 'done' | { lookAgainMs: number } | { again: { spentMinor: number } } | { refuse: 'not_confirmed' | 'cap_unclear' };
/** A cap, a share of one whole unit or more, and the cap leaves less than 5 % above it. */
export function mayStartUnder(cap: Cap, shareLeftMinor: number | null, wholeUnitMinor: number): boolean;
```

**Settled** (the rules stand in `cap.json` and in S01c's brief; where they are stricter than the spec, they win)

- `capRequest`: what was spent plus the smaller of `moreMinor` and `shareLeftMinor`, both unknown values refused; less than one whole unit of the currency left, 0 included: `share_used_up`, whatever limit stands there (the core pauses the campaigns, S07); never above `atMost`. **Never more than spent plus what is left, not by a cent.** **`moreMinor` alone is never enough**: it was fixed when the change was written.
- `judgeCap`: not visible is asked again every 60 seconds for 15 minutes; a first limit with spending before it is looked at once more at 15 minutes; a lower count gives `again` once.
- `askedMinor` holds **no table of currencies**: it calls the wire's own `setAccountCap.build`, reads `spend_cap` from the finished body and turns that decimal text into minor units with whole numbers (`BigInt`). So the binding expects exactly what leaves. What `build` throws goes through: a currency Meta does not list or we do not know can have no cap (TADF2S04e).
- `getAccount` gives `cap: null` for "no cap" **and** for a currency Meta does not list or we do not know. No start is allowed either way.
- What Meta counts is counted **in its own unit**: the generated accounts draw the spending and the limit in whole units or hundredths as Meta has them and read them through the wire (review of TADF2S01c: 1.50 TWD spent plus 1.00 is written as `"2"`). `ownSpentMinor: null` is never read as 0, also when it becomes null between the request and the look.
- A number that is no safe whole number of 0 or more throws. 5 % is reckoned in whole numbers (`left * 100 < share * 105`), and `left <= share` is allowed, both only with one whole unit of the share or more.
- **Later wiring.** S10 calls these from `nextStep`, from the `waitWhen` of the looks and the `expect` of `readBack`, and from `checksBeforeStart`. The file does not change then.

## Done when

- `cap.test.ts`: every case of `cap.json`; 2,000 generated accounts (seeded; USD, JPY, TWD, BHD, PKR): what is asked is never above spent plus the smaller of the two, without an exception; with less than one whole unit nothing is asked; never above `atMost`; and what the wire's `getAccount` reads from Meta's answer to it is judged right
- a generated account whose count starts anew at the first limit, at once or up to 14 minutes later, or once more at the second, is never left with more than was meant when the judgment says `done`; one that starts anew only after a `done` cannot be seen here, and `mayStartUnder` then refuses the next start: a case shows it
- `cap: null` never becomes 0 anywhere: a test for each function
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/cap.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04d` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Free half:` (what stands, for the pause: files, open points, what S05a must look at first)

## Out of scope

- Any request, key or state of a change (S10); who proposes a limit and when (S07).

## Review

By an agent that did not see the work. Find numbers with which an account could spend more than its share after a `done`; start with the count that starts anew, with money spent while the change waited, and with rounding.
