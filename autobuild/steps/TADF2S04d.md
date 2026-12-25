# TADF2S04d · [free] Pure pieces: the account's limit, and our own name that is too long

## Outcome

One small pure file says which limit leaves for an account at Meta, whether what Meta then shows is right, wrong or not visible yet, what a second request asks for when Meta began to count anew, and whether a campaign may start under it. A mistake here lets an account spend more than the customer paid.

**Smaller than first planned (25 December 2026).** How much may be spent is reckoned by the core alone: TADS plans one rule for all platforms (section 12 of its contract), in which a limit is **Meta's count at the last complete reading plus `moreMinor`, never a live count plus the rest**. That is safer than what stood here: with 950.00 spent at the reading, a share of 200.00 and 150.00 spent since, the live count gave 1,300.00 as long as the figures had not seen the 150.00; now it is
1,150.00. So the share, `atMost`, the 60 seconds of a reading and the unit taken off in PKR leave this file. Nothing of TADS is imported or assumed: the functions take plain numbers.

And one correction from TADF2S04c's review: when **our own** payer name has more than 512 characters, staff are asked to shorten it, not the customer, who cannot.

## Read

- `autobuild/steps/TADF2-common.md`; `node autobuild/steps/tadf2-checks.mjs req Q41.1548` (where this brief differs, it wins)
- `packages/ads-wire-meta/src/change.ts` from `capText` on, `src/account-counter.ts`, the notes `setAccountCap` and `readAccountCounter`
- `P/names.ts` (`judgeNames`), `P/person.ts` (`OURS`); in `PT` the places that name the code: `grep -rn "too_long" packages/server/test/advertising/platforms/meta --include=*.ts`
- `packages/server/test/advertising/platforms/meta/cases/`: `judgments.ts`, `judgments.test.ts` from "the limit" on, `cap.json`

## Owns

- `P/cap.ts`
- `PT/cap.test.ts`
- `PT/cases/cap.json`, `PT/cases/judgments.ts`, `PT/cases/judgments.test.ts` (only the parts of the limit, as "The cases" below says, and the new code)
- for the new code alone: `P/names.ts`, `P/person.ts`, `PT/names.test.ts`, `PT/person.test.ts`, `PT/speaker-manager.test.ts`, `PT/cases/names.json`, `PT/cases/errors.json`, `PT/cases/errors.test.ts`

## Do not change

- All else in `PT/cases/`, `order.json` too: its cases of `set_account_cap` are corrected in TADF2S09c, when TADS's rule is in `main`. From the next step on the files in `PT/cases/` are frozen again.

## Interfaces

```ts
import type { WireContext } from '@erp/ads-wire-meta';
/** As readAccountCounter gives it. */
export interface Seen { counterMinor: number; limitMinor: number | null }
type Limit = { limitMinor: number; spentMinor: number; moreMinor: number };   // the last two are the input of setAccountCap
type No = { refuse: 'counter_unknown' | 'counter_fell' | 'share_used_up' };

/** The limit of a change: the count of the reading it was worked out from, plus what the change names. `live`: Meta's count just now. */
export function limitFor(ctx: WireContext, at: { counterMinor: number | null; moreMinor: number; liveMinor: number }): Limit | No;
/** After Meta began to count anew. `counterMinor`: the count the limit of this change rests on, never a newer reading's; `lastMinor`: the highest count seen before the fall; `setMinor`: the limit this change set. */
export function limitAgain(ctx: WireContext, at: { counterMinor: number; lastMinor: number; moreMinor: number; shareLeftMinor: number | null; setMinor: number }): Limit | No;
/** What a look at the account says, `sinceSetMs` after the limit was set. `highestMinor`: the highest count seen so far in this change. */
export function judgeCap(at: { limitMinor: number; highestMinor: number; wholeUnitMinor: number; after: Seen; second: boolean; first: boolean; sinceSetMs: number }):
  'done' | { lookAgainMs: number } | 'again' | { refuse: 'not_confirmed' | 'cap_unclear' };
/** A limit, a share of one whole unit or more, and the limit leaves less than 5 % above it. */
export function mayStartUnder(seen: Seen, shareLeftMinor: number | null, wholeUnitMinor: number): boolean;
```

**Settled**

- `limitFor`: `counterMinor + moreMinor`, whatever `liveMinor` says; `liveMinor` never raises it. `limitMinor` is what the wire writes for it, read back (rounded down in TWD, CRC, BHD, JOD), so the core compares what really leaves. A count nobody read: `counter_unknown`, never 0. **`liveMinor` below `counterMinor`: `counter_fell`**, no limit: Meta began to count anew since the reading, and with 120.00 at the reading, 100.00 more and 0 now, 220.00 would let 120.00 too much out.
- **Less than one whole unit of the currency** in `moreMinor`, 0 included, or a limit that is not at least one whole unit above `liveMinor`: `share_used_up`, nothing is sent. The first by the decision of the chain session (whether Meta takes `"0.40"` stands on no page, and `"0"` is "no limit"); the second spares a request Meta refuses, of which it takes ten a day. The core pauses the campaigns.
- `judgeCap`: right is a limit not above `limitMinor` and at most one whole unit below. Not visible or not right: again every 60 seconds for 15 minutes, then `not_confirmed` (after a second request `cap_unclear`). A count below `highestMinor`: `again` once, then `cap_unclear`. The first limit of an account whose count was not 0 is looked at once more at 15 minutes, because the count may start anew late.
- `limitAgain`: when the count starts anew it starts at 0, so the limit is **the smaller of `moreMinor` and the share of now, less what was spent between the reading and the last count before** (`lastMinor - counterMinor`), and never the new count plus the rest: with 50.00 at the reading, 100.00 more, 53.00 seen last and 2.00 now it is 97.00, not 102.00. **Always lower than `setMinor`, else `counter_unknown`**: only a limit that is lower than the one that stands may leave a second time (the core's rule); when the share fell and money was spent too, both are taken off, which is at most too careful until the next reading; below one whole unit `share_used_up`; an unknown share `counter_unknown`.
- The text Meta takes is the wire's alone: `limitMinor` is found by calling the wire's own `setAccountCap.build` and reading `spend_cap` from the body with whole numbers (`BigInt`). No table of currencies here; what `build` throws goes through.
- **`our_name_too_long`**: `judgeNames` gives it when the payer name of a managed account has more than 512 characters, looked at before the customer's; `dsa_name_too_long` stays for the customer's name. A name that is missing still comes first (`managed_missing_before_too_long` stays). `personFor`: `staff`, `our_name`, `wait`, as for `our_name_missing`: the change goes on when the name is shorter. `names.json`: `managed_payer_513` gets it, and a new `managed_both_513` too; `errors.json`: one new row, managed; no case of `order.json` has a payer name that is too long. It departs from the table of Q41.1553, 4 on purpose.
- `mayStartUnder`: 5 % in whole numbers (`left * 100 < share * 105`), `left <= share` allowed, no start without a limit, with an unknown share or with less than one whole unit of it. A number that is no safe whole number of 0 or more throws.
- **Later wiring.** TADF2S10 calls these from `nextStep`, the `waitWhen` of the looks and `checksBeforeStart`. The file does not change then.

## The cases

`cap.json`: `ask` (23 rows, the wire's text) and `start` (26) stay as they are. `request` (34 rows) is replaced by `request` for `limitFor` and `again` for `limitAgain`; `judge` (50 rows) keeps its ids and ends, with `usedSpentMinor` as `highestMinor`, `after` as `Seen`, without `ownSpentMinor`; a row that differed only by it goes. `judgments.ts` follows with its types, `judgments.test.ts` with its own rule, written from this brief. At least these rows, in cents unless a currency stands there:

| List | Row | Counter, more, live (or last, share, set) | Then |
| --- | --- | --- | --- |
| request | `grown_since` | 95000, 20000, 110000 | 115000 |
| request | `nothing_since`, `first`, `new_account` | 12000, 10000, 12000; 5000, 10000, 5000; 0, 10000, 0 | 22000; 15000; 10000 |
| request | `one_unit`, `below_unit`, `nothing` | 48000, 100, 48000; 48000, 99, 48000; 0, 0, 0 | 48100; `share_used_up`; `share_used_up` |
| request | `eaten_up`, `almost_eaten_up` | 12000, 500, 12401; 12000, 500, 12400 | `share_used_up`; 12500 |
| request | `unknown`; `fell`, `fell_by_one` | null, 10000, 0; 12000, 10000, 0; 12000, 10000, 11999 | `counter_unknown`; `counter_fell` twice |
| request | `twd_rest`, `bhd_rest`, `jpy` | TWD 100000, 35050, 100000; BHD 1000, 1009, 1000; JPY 5000, 3000, 5000 | 135000; 2000; 8000 |
| request | `pkr_hidden_rest`, `pkr_one` | PKR 100 (Meta: 10,040 hundredths), 20, 100; 100, 1, 100 | 120 (19.60 are left, not 20.60); 101 |
| again | `at_once`, `spent_between`, `share_fell` | 5000, 10000, 5000, 10000, 15000; 5000, 10000, 5300, 10000, 15000; 12000, 10000, 12000, 7000, 22000 | 10000; 9700; 7000 |
| again | `below_unit`, `share_unknown` | 12000, 10000, 12000, 40, 22000; 12000, 10000, 12000, null, 22000 | `share_used_up`; `counter_unknown` |

(The numbers of `again` are counter, more, last, share, set.) `Cases corrected:` names every id that went, came or changed.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S04d.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S04d <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`, `Cases corrected:` (each id, before and after), `Free half:` (what stands, for the pause: files, open points, what S05a must look at first)
- `cap.test.ts`: every case of `cap.json`; 2,000 generated accounts (seeded; USD, JPY, TWD, BHD, PKR; the truth in Meta's own unit, spending between the reading, the live count and the request): **what Meta then lets out, counted from the reading, is never more than `moreMinor`, in no currency and without an exception**; with less than one whole unit nothing is asked
- the same accounts with a count that starts anew at the first limit, at once or up to 14 minutes later, or once more at the second: after `done` no more is left than was meant, but for what was spent between two looks, and the test says how much that can be
- **the planted fault "live count plus `moreMinor`"** is found by `grown_since` and by the generated accounts
- a count or limit that is null never becomes 0: a test for each function; 2,000 generated calls of `limitAgain`: the answer is always lower than `setMinor`
- 512 and 513 characters for our name and for the customer's, alone and together: the code, who is asked and what then; no name stands in a refusal
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/cap.test.ts packages/server/test/advertising/platforms/meta/cases/judgments.test.ts packages/server/test/advertising/platforms/meta/names.test.ts packages/server/test/advertising/platforms/meta/person.test.ts` and `T` pass; `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04d` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- How much may be spent, when a limit is written, cancelled or replaced by a pause (TADS). Any request, key or state of a change (TADF2S10).

## Review

By an agent that did not see the work. Find numbers with which an account can spend more than `moreMinor` after the reading, before or after a `done`; start with the count that starts anew, with money spent between two looks, and with rounding.
