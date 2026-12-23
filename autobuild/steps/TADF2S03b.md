# TADF2S03b · [free] The speaker: creating and changing

## Outcome

The speaker understands the eight requests that make or change a campaign, an ad set, an ad and the account's limit, and answers them. These carry
the money and the end days, so a wrong unit or a swapped id of the wire must show here.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1504 Q41.1546 Q41.1548 Q41.1554`
- `docs/research/advertising-wire-meta.md`, sections `createCampaign`, `createAdGroup`, `createAd`, `setStatus`, `setBudget`, `setEndDay`, `setBid`,
  `setAccountCap`, "Tables"
- `packages/ads-wire-meta/src/wire.ts` lines 170 to 290 and 360 to 400; the fixtures of these operations
- `packages/server/test/advertising/platforms/meta/`: `speaker.ts`, `speaker/*.ts`, `speaker-check.ts`, `unheard.json`, `speaker.test.ts`

## Owns

- `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/unheard.json`, `PT/speaker-check.ts`, `PT/speaker.test.ts`, `PT/speaker-changes.test.ts`

## Do not change

- `PT/cases/**`, `PT/fields.json`, `PT/fixtures.ts`; the wire package. The check of S03a may gain rules, never lose one.

## Interfaces

`PT/speaker/changes.ts` and `PT/speaker/creates.ts`; `hear` gives the input as `wire.ts` types it.

**Settled: what Meta's request cannot tell, and how it is heard.** Each line is an entry of `HEARD_AS` with its reason (or of `unheard.json` where nothing is sent):

| Operation | What is lost | Heard as |
| --- | --- | --- |
| `setAccountCap` | only the sum of `spentMinor` and `moreMinor` is sent, rounded down, 0 as the smallest unit | `{ moreMinor: <the sent amount in our minor units>, spentMinor: 0 }` |
| `createCampaign` | `sales` and `visits` are both traffic; `calls` and `leads` both leads; `max_clicks` and `max_conversions` without an amount are one strategy, an amount is not sent | the first of each pair in this order: `visits`, `leads`, `max_clicks`; the amount: not heard |
| `createCampaign` | `startDay`, `endDay`, `targeting` (but for the countries of a category), `kind` | not heard |
| `createAdGroup` | `sales` and `visits`; the strategy of the bid; labels of places; `categories`; languages when one has no number; `startDay` when it is not sent | `visits`; the amount alone; the rest not heard |
| `createAd` | `campaignId`, `businessName`, ratios, `finalUrl` with a lead form (Meta's fixed link is sent), a button Meta fixes | not heard, or as sent |
| `setStatus`, `setBudget`, `setBid`, `setEndDay` | `kind`, `parentId`, `campaignId` | not heard |
| all amounts | rounded down to Meta's unit | the rounded amount in our minor units |

- A day is read from the text of the time (`2027-01-31T23:59:59-0500` is 31 January), and the offset must be that of the account's zone on that day; else `hear`
  throws. An ad set's end that is not the last second of its day throws too.
- `marker` is read from the end of the name; a name without one throws, as the wire always sends it. `requestId` from the header.
- Language numbers and Meta's currency units: small tables of the speaker's own, from Meta's pages, only for what the fixtures use; anything else throws with the name.
- An answer to a change holds `success`; to a create `id`. The error of the limit is 17/1885172.

## Done when

- the eight operations pass the check for all their fixtures; `OPEN` has 21 names left
- `speaker-changes.test.ts`: 300 generated inputs (seeded) of budget, cap and end day over USD, JPY, TWD, BHD and three zones with a change of clocks, built by the wire,
  heard as the rounded input; a budget in the wrong unit, a swapped ad set id and an end one day later, each planted, are found
- every line of `HEARD_AS` is used by a fixture (an entry nobody needs fails)
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/speaker.test.ts
  packages/server/test/advertising/platforms/meta/speaker-changes.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S03b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not confirmed:`, `Provides:`, `For TADR:`

## Out of scope

- Judging whether a change is allowed (the simulated platform). Media and the extras (S03c).

## Review

By an agent that did not see the work. For each line of `HEARD_AS` ask: does it hide a mistake of the wire that costs money? The cap above all.
