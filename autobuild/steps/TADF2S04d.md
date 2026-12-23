# TADF2S04d · [free] Pure pieces: judging the account's limit

## Outcome

One pure file says how much to ask for when Meta's own limit of an account is set, whether what Meta then shows is right, and whether a campaign may start under it. A mistake here lets an
account spend more than the customer paid, so it stands alone, with frozen cases, before the code that sends the requests.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1548`
- `packages/ads-wire-meta/src/change.ts` from `capText` on, `src/accounts.ts` `readCap`, the notes `getAccount` and `setAccountCap` in `src/notes.ts`
- `packages/server/test/advertising/platforms/meta/cases/`: `judgments.ts`, `cap.json`; `order.json`, the cases `set_account_cap.*`

## Owns

- `P/cap.ts`
- `PT/cap.test.ts`

## Do not change

- `PT/cases/**`: written before this code, they are its specification.

## Interfaces

```ts
import type { WireAccount, WireContext } from '@erp/ads-wire-meta';
type Cap = WireAccount['cap'];

/** What the wire will write for these two amounts, read back as our minor units, rounded down (S01c). */
export function askedMinor(ctx: WireContext, amounts: { spentMinor: number; moreMinor: number }): number;
/** Whose number of what was spent counts: Meta's when the account has a cap, else our own; never 0 for "unknown". */
export function spentForCap(before: Cap, ownSpentMinor: number | null): { spentMinor: number } | { refuse: 'spent_unknown' };
/** After `cap` (second: false) and after `cap_again` (second: true). */
export function judgeCap(at: { asked: number; usedSpentMinor: number; wholeUnitMinor: number; after: Cap; second: boolean }):
  'done' | { again: { spentMinor: number } } | { refuse: 'not_confirmed' | 'cap_unclear' };
/** Q41.1548, 9: a cap, a share, and less than 5 % above it. */
export function mayStartUnder(cap: Cap, shareLeftMinor: number | null): boolean;
```

**Settled**

- `askedMinor` holds **no table of currencies**: it calls the wire's own `setAccountCap.build`, reads `spend_cap` from the finished body and turns that decimal text into minor units with whole numbers (`BigInt`). So the
  binding expects exactly what leaves. What `build` throws goes through: a currency Meta does not list can have no cap.
- `getAccount` gives `cap: null` for "no cap" **and** for a currency Meta does not list. Both read as "no cap"; the second ends when `build` throws. No start is allowed either way.
- `spentMinor` lower than the one used is judged after the amount. A number that is no safe whole number of 0 or more throws; nothing is rounded up but by the wire.
- 5 % is reckoned in whole numbers (`left * 100 < share * 105`), and `left <= share` is always allowed, also at 0.
- **Later wiring.** S10 calls these from `nextStep` (`cap_before`, `cap`, `cap_after`, `cap_again`, `cap_check`), from the `expect` of `readBack`, and from `checksBeforeStart` (`check_cap`). The file does not change then.

## Done when

- `cap.test.ts`: every case of `cap.json`; 2,000 generated pairs (seeded; USD, JPY, TWD, BHD, PKR): what is asked is never above spent plus more, but for an amount below Meta's smallest unit; and what the wire's `getAccount` reads
  from Meta's answer to it is judged `done`
- a generated account that starts its count anew at the first cap, or once more at the second, is never left with more than `moreMinor` to spend when the judgment says `done`; one that starts anew only
  after a `done` cannot be seen here, and `mayStartUnder` then refuses the next start: a case shows it
- `cap: null` never becomes 0 anywhere: a test for each function
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/cap.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04d` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Free half:` (what of the free half stands, for the pause: files, open points, what S05 must look at first)

## Out of scope

- Any request, key or state of a change (S10); who proposes a cap and when (S07).

## Review

By an agent that did not see the work. Find numbers with which an account could spend more than `moreMinor` after a `done`; start with the count that starts anew, and with rounding.
