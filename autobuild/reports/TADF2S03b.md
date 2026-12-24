STATUS: DONE

# TADF2S03b: the speaker, creating, changing, pictures and videos

`PT` is `packages/server/test/advertising/platforms/meta`.

## Done when

- **The eleven operations pass the check for all their fixtures; `OPEN` has 18 names left; every line of `HEARD_AS` is used.** `speaker.test.ts`,
  "the speaker of Meta": 18 operations give no finding, the 18 in `OPEN` still give one each. `HEARD_AS` has 20 lines, each with its reason; the check
  reports each line that changes no fixture, and each whole member a line leaves out although it stands in the request (both proven with a planted line).
- **`speaker-changes.test.ts`.**
  - 300 generated inputs (seeded) of budget, cap and end day over USD, JPY, TWD and BHD in New York, Berlin and Santiago (where the clock changes at
    midnight), built by the wire, are heard as the input rounded down; days of a change of clocks are among them for each zone.
  - Planted and found in every generated input they touch: a budget or a cap in the wrong unit, a cap in cents, a cap that forgets what is spent (where that is two units of Meta or more), the
    id of the campaign for that of the ad set, an end one day later. A budget in yen is the one case where the wrong unit changes nothing.
  - Planted and found over the fixtures: another campaign, ad set or Page, a bid times 1,000, a forgotten bid strategy, a campaign that is active at once,
    calls sent as leads.
  - The largest picture (4,718,000 bytes, a name of 100 characters) passes within 6,291,456 bytes; a body of one byte more throws.
  - A byte pattern of 255, 256, 257 and 1,024 bytes comes through wire and speaker unchanged, and the wire reads the hash that is answered.
  - 59 requests that are not what we mean are refused, each for its own reason.
- `node autobuild/steps/tadf2-checks.mjs tests .../speaker.test.ts .../speaker-changes.test.ts`: 216 passed, ok
- `T` (`pnpm test packages/server/test/advertising/platforms/meta`): 9 files, 2726 tests passed
- `tadf2-checks` `free`, `untouched`, `types`, `scope TADF2S03b`: each ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- the full `pnpm verify`, first run, no failure:

Verify: exit 0

Rule 14: nothing generic in this step. The offset of a zone comes from `Intl`, base64 from `Buffer`.

Not confirmed:
- what the fixtures themselves mark so: what `bid_amount` counts, `spend_cap` as text, `name` of a picture, a city by its key alone, `destination_spec`
  inside `POST /ads`, the answer to a change of an ad set or an ad
- the status of an error: 400, as in S03a
- the address, the width and the height said for a picture are made up; the page explains neither them nor the key of the map
- that Meta refuses a request in which a switch is missing: it takes most of them (see Deviations)
- opened on 2026-12-24: the page on currencies (offsets of BHD, CAD, EUR, JOD, PKR and USD: 100; the eleven with 1 are as in S03a). All else is from
  `docs/research/advertising-wire-meta.md` and the fixtures

Provides:
- `PT/speaker/creates.ts`: `hearCreate(parts: Parts, look: Look): Understood | null`, `createAnswers`, `made: Sayer` (answers `{ id }`)
- `PT/speaker/changes.ts`: `hearChange(parts, look)`, `changeAnswers`
- `PT/speaker/media.ts`: `hearMedia(parts, look)`, `mediaAnswers`
- `PT/speaker/targeting.ts`: `targetingHeard(from: { targeting: Json | undefined } | { countries: Json }): Record<string, Json>`
- `PT/speaker/answer.ts`: also `ours(theirs, money): number`, `unitsHeard(name, value, money): number`, `capHeard(value, money): number`,
  `dayHeard(name, value, edge: 'first' | 'last', timeZone): string`
- `PT/speaker/request.ts`: also `objectOf(name, value, { required, optional })`, `entriesOf`, `textOf`, `meaningOf(name, value, table)`
- `PT/speaker/look.ts`: also `known(money: Money | null, id: string): Money`
- `PT/speaker-check.ts`: `HEARD_AS: AllHeardAs`, where `AllHeardAs` is `Readonly<Record<string, readonly HeardAs[]>>`: a list of lines per operation

For TADR:
1. A member that is absent from `Heard.input` is not known; it is not null. The simulated platform must not read a missing `kind`, `parentId`, `startDay`,
   `languages`, `strategy` or amount as "none".
2. The amount of a new campaign's bid is absent when the strategy has a cap. The amount arrives with the ad set, as `bid.maxClickMinor`, also for a target.
3. The cap is heard as `{ moreMinor: <the whole cap>, spentMinor: 0 }`: the simulated platform must set the cap to that sum and must not add what is spent.
4. An amount, an end or a start throws when `Look` does not know the account of the object: without currency and zone nothing can be heard. `setStatus` is
   heard all the same, with `accountId` null. An object that is archived or deleted must therefore still have an owner in `Look`.
5. `objectIds` of a new ad set or ad: the object it is made below, then the Page.
6. A region or a city comes back without its country (`region:3847`), and places come back in the order countries, regions, cities, zips, points.
7. An ad with a form has `finalUrl` `https://fb.me/`, as Meta keeps it.

Deviations:
- **The size.** About 1,650 new lines of code and tests, where the common rules name about 770: three creates and eight other operations with their refusals.
- `PT/speaker/targeting.ts` is a file the brief does not name; it keeps `creates.ts` readable.
- `HEARD_AS` is a list of lines per operation, not one function, so that each line is judged alone. The one test of S03a that passed a single entry was adapted.
- Table, "`setBid` on a campaign: `max_clicks` or `max_conversions`": the speaker does so and a test shows it, but no fixture has `max_conversions` there, and
  the wire package is frozen. A line of `HEARD_AS` for it would be one nobody needs, so there is none.
- Table, `createCampaign`: the amount is not heard, but that there is one is (the member is left out, not null). Otherwise a forgotten cap would not show.
- Not in the table, but lost as well: the country of a region or a city, the labels of interests, `campaignKind` of an ad set and an ad.
- Stricter than Meta, on purpose: a missing switch that Meta would decide by itself, a cap of 0, `DELETED`, a radius in miles, a key against repeats on a
  change (reasons in `docs/DECISIONS.md`).
- `amount` of S03a now throws for a currency that is not in its table, as the brief asks; before, any unknown one counted as hundredths.
- `lastSecond` of S03a was wrong for a day whose clock goes back at midnight (Santiago, 3 April 2027): it gave the first of the two last seconds. Repaired, with a test.
- `createAd` with an Instagram account inside is refused for now: `createAdOnInstagram` goes to the same address and belongs to S04b.
- The wire's behaviour for inputs without a fixture was looked at by running it; of its source only the notes and types were read.

Skipped: none
