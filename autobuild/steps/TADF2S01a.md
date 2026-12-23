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
file, checks each member and throws with the case's id. TADF2S09a and TADF2S09b run every case.

```ts
interface OrderCase {
  id: string;               // '<change>.<what>', [a-z0-9_.], unique
  requirement: string;      // 'Q41.1547' or with its point 'Q41.1547.2'
  change: string;           // a row of the table of Q41.1545
  origin: 'managed' | 'connected';
  given: string;            // one sentence: the situation
  facts: Record<string, unknown>;  // only what the case needs, in plain members named as in the spec
  steps: OrderStep[];       // the requests that leave, in order; [] when nothing is sent
  end: 'applied' | 'failed' | 'in_flight';
  code: string | null;      // the refusal or 'not_confirmed'
}
interface OrderStep {
  key: string | null;       // null only where from is 'core' and the spec names no key
  from: 'core' | 'binding'; // 'core': a step of TADS's defaultStep
  operation: string;        // a name of the wire, or readDsaDefaults / setDsaDefaults
  after: 'marker' | 'value' | 'repeat';
  raises: boolean;          // as the table's last column
  names: string[];          // which ids it names besides the account: 'page', 'campaign', 'ad_set', 'picture', 'video', 'form', 'object'
  answer: unknown;          // what Meta answered, in our words: ids, states, amounts
  waitMs?: number;          // where the spec has a waitWhen
}
```

**Settled:** the first read of the two names is `dsa_read:1` (then `:2`). When both names stand as wanted, `dsa_set` and
`dsa_check` do not appear. The ids in keys are `<A>`, `<B>`, `<C>` for our ids of ad sets. A key of a `core` step is
written only where the spec gives it: the reads that find places have `null`. `set_account_cap` steps have `raises: false`
in this file for reads and `true` for `cap` and `cap_again`, as `raising.ts` lists the operation; the note of the case says so.

Cases at least (more where the spec has more); each sentence of the spec that has a number or a code has one:

| Change | Cases |
| --- | --- |
| `create_campaign` | plain; places to find; a category; a bid with an amount (`bid_not_confirmed`, nothing sent) |
| `create_ad_group` | no European place; `country:FR`; a radius in CH; a city in CH; managed with names missing, other and same; `dsa_read` 61 s old at `dsa_set` (read again); read back wrong; connected with both, none, one; name missing, 513 characters; our own name missing; end day from the mirror, from the change, unknown; leads with the Page |
| `create_ad` | picture; video with still (running twice, ready); video failed once, then ready; failed twice (`video_refused`); running at 3 h; two headlines (`one_text_per_ad`); picture too large; a GIF; lead form; phone |
| `create_lead_form` | with the Page; without (`page_missing`) |
| `set_status` | campaign start managed and connected; a start with an ad set without an end; with a later end; with a second page; day unknown; no cap; cap 5 % above the share; share unknown; pause; removed; ad set and ad start |
| `set_budget`, `set_end_day` | budget; three ad sets; one archived between two runs; one added between two runs; no ad set |
| `set_bid` | an amount while `bid_unit` is open; the same when confirmed (three ad sets); cap taken away; `bid_no_way_back` |
| `set_account_cap` | connected (`not_ours`); first cap, count goes on; first cap, count starts anew; our own figures unknown; later cap; read back without a cap; still lower at the end (`cap_unclear`) |
| the rest | `create_keywords`, `add_negative_keywords` (`keywords_not_supported`) |

## Done when

- `order.test.ts` reads every case and proves: ids unique; each row of the table and each case above is there (a list of
  ids in the test); a step that raises is the last of its case, except in `set_end_day` and `set_account_cap`; keys match
  `^[a-z][a-z0-9_]{0,39}(:[a-z0-9_-]{1,40})?$` once `<A>` is put in as a UUID, and are unique in a case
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
