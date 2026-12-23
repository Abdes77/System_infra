# TADF2S01a · [free] Cases first: the order of requests

## Outcome

One frozen file says, for every kind of change at Meta, which requests leave in which order, what each is called, how a
lost answer is cleared up, which one can raise spending, and how the change ends. Later steps build `nextStep` against it,
so it is written now, from the spec, by somebody who does not write that code.

## Read

- `autobuild/steps/TADF2-common.md`, all of it
- `node autobuild/steps/tadf2-checks.mjs req Q41.1545 Q41.1546 Q41.1547 Q41.1548 Q41.1549 Q41.1550 Q41.1551 Q41.1554`
- `autobuild/SPEC.md` lines 65 to 130 (the contract of a binding: `ApplyStep`, `StepDone`)
- `packages/ads-wire-meta/src/wire.ts` lines 150 to 460 (inputs and outputs of the operations)

## Owns

- `PT/cases/order.json`
- `PT/cases/order.ts` (types and reader)
- `PT/cases/order.test.ts`

## Interfaces

`order.json` is `{ "cases": OrderCase[] }`; `order.ts` exports the types and `orderCases(): OrderCase[]`, which reads the
file, checks each member and throws with the case's id. TADF2S09a, TADF2S09b and TADF2S10 run every case.

```ts
interface OrderCase {
  id: string;               // '<change>.<what>', [a-z0-9_.], unique
  requirement: string;      // 'Q41.1547' or with its point 'Q41.1547.2'
  change: string;           // a row of the table of Q41.1545
  origin: 'managed' | 'connected';
  given: string;            // one sentence: the situation
  facts: Record<string, unknown>;  // only what the case needs, in plain members named as in the spec
  steps: OrderStep[];       // the requests that leave, in order; [] when nothing is sent
  end: 'applied' | 'failed' | 'waiting' | 'in_flight';  // 'waiting': a refusal a person must settle (Q41.1553, 4, then `wait`)
  code: string | null;      // the refusal or 'not_confirmed'
}
interface OrderStep {
  key: string | null;       // null only where from is 'core' and the spec names no key
  from: 'core' | 'binding'; // 'core': a step of TADS's defaultStep
  operation: string;        // a name of the wire, or readDsaDefaults / setDsaDefaults
  after: 'marker' | 'value' | 'repeat' | null;  // null: the core or TADI owns the read-back
  raises: boolean;          // whether the core counts this step as raising
  atMs?: number;            // when it is built, counted from the first step; default: at once
  facts?: Record<string, unknown>;  // what of the case's facts is another from this step on
  names: string[];          // which ids it names besides the account: 'page', 'campaign', 'ad_set', 'picture', 'video', 'form', 'object'
  answer: unknown;          // what Meta answered, in our words: ids, states, amounts
  waitMs?: number;          // where a waitWhen answers a time: the same step is asked again after it
}
```

**Settled:** the first read of the two names is `dsa_read:1` (then `:2`). When both names stand as wanted, `dsa_set` and
`dsa_check` do not appear. The ids in keys are `<A>`, `<B>`, `<C>` for our ids of ad sets. A key of a `core` step is
written only where the spec gives it: the reads that find places have `null`. `raises` is what the core counts (Q41.1519.4): `false` for every step of
`set_account_cap`, although `raising.json` (S01c) calls the operation `raises`.

**The limit departs from the spec, on the stricter side** (`node autobuild/steps/tadf2-checks.mjs req Q41.1548` for the rest):

- `cap_before:1`, then `cap`. A reading 60 seconds old or more when `cap` would be built is made again (`cap_before:2` and on), as with the names.
- Asked for is what was spent plus the smaller of `moreMinor` and `facts.account.shareLeftMinor` **at that moment**; unknown: `share_unknown`. Below one whole unit of the currency it asks for one whole unit, unless the
  account's limit is already that low or lower: then `cap_too_small`, and nothing is sent.
- `cap_after` has `waitMs` 60,000 while the new limit cannot be seen, up to 15 minutes after `cap`; only then `not_confirmed`. After an account's **first** limit with own figures above 0 it is read once more at 15 minutes, also when all looks right: the
  count may start anew late. The same after `cap_again` with `cap_check`, then `cap_unclear`.
- 17/1885172 is no refusal: the change waits for the next hour (`in_flight`, `code` null).

Cases at least (more where the spec has more); each sentence of the spec that has a number or a code has one:

| Change | Cases |
| --- | --- |
| `create_campaign` | plain; places to find; a category; a bid with an amount (`bid_not_confirmed`, nothing sent) |
| `create_ad_group` | no European place; `country:FR`; a radius in CH; a city in CH; managed with names missing, other and same; `dsa_read` 61 s old at `dsa_set` (read again); read back wrong; connected with both, none, one; name missing (`waiting`), 513 characters; our own name missing (`waiting`); end day from the mirror, from the change, unknown; leads with the Page |
| `create_ad` | picture; video with still (running twice, ready); video failed once, then ready; failed twice (`video_refused`); running at 3 h; two headlines (`one_text_per_ad`); picture too large; a GIF; lead form; phone |
| `create_lead_form` | with the Page; without (`page_missing`) |
| `set_status` | campaign start managed and connected; a start with an ad set without an end; with a later end; with a second page; day unknown; no cap; cap 5 % above the share; share unknown; pause; removed; ad set and ad start |
| `set_budget`, `set_end_day` | budget; three ad sets; one archived between two runs; one added between two runs; no ad set |
| `set_bid` | an amount while `bid_unit` is open; the same when confirmed (three ad sets); cap taken away; `bid_no_way_back` |
| `set_account_cap` | connected (`not_ours`); first cap, count goes on; first cap, count starts anew; our own figures unknown; later cap; `cap_before` 61 s old; spent 950 when written, 150 more since, share 50 left; share unknown; below one unit with a higher limit there and with none; not visible for 3 minutes, for 16 minutes; the count starts anew only at 14 minutes; still lower at the end (`cap_unclear`); 10 changes a day |
| the rest | `create_keywords`, `add_negative_keywords` (`keywords_not_supported`) |

## Done when

- `order.test.ts` reads every case and proves: ids unique; each row of the table and each case above is there (a list of
  ids in the test); a step that raises is the last of its case, except in `set_end_day`; keys match
  `^[a-z][a-z0-9_]{0,39}(:[a-z0-9_-]{1,40})?$` once `<A>` is put in as a UUID, and are unique in a case, but that a step with `waitMs` may stand again directly after itself
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/cases/order.test.ts` passes
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S01a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
  (`TADF2-common.md`, section 3)
- the report has `Verify: exit 0`, `Rule 14:`, `Not clear in the spec:` (each place where two readings were possible,
  which one the file has, and why)

## Out of scope

- Attack and error cases (S01b), countries, names and the cap as judgments (S01c). Any code of the binding.

## Review

By an agent that did not see the work: take the spec, write the steps of ten cases yourself, then compare.
