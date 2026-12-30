# TADSS09b · Finding places, targets and files

- Mark: needs TADK and TADH. Exactly: `PlanPlace`, `PlanTargeting`, `PlanMedia` of `@erp/ads`; `ApplyFacts` (TADSS07b). Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1105. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1105`

## Outcome

The words and files of a plan become ids of the platform, once per account, and an unclear place stops the campaign instead of
widening it.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A: `findPlace`, `asset`, `carry`, `ApplyFacts`
- packages/ads/src/model.ts
- packages/server/src/advertising/core/{steps,owned}.ts, binding.ts
- packages/db/migrations/tenant/0305_file_objects.sql; packages/server/src/adapters/object-store.ts (`signDownload`)

## Owns

- packages/server/src/advertising/core/assets.ts, core/facts.ts
- packages/server/test/advertising/assets.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `core/assets.ts`: the reads `findTargets` as steps, the choice of an answer (exactly one that fits every part the plan names,
  compared without case and marks, else `place_unclear`), `targets_not_found`, words left out noted in `noted`, a radius without a
  search, entries used for 90 days (`now`), forgotten when a create names them `notFound`: the row becomes `state` `none` without
  its id (no app role may delete it), and a `none` is always looked for again.
- `core/facts.ts`: `loadFacts(db, change, …): ApplyFacts` from rows of this account only: goal, campaign, group, mirror rows,
  assets, media (a `clean` file of the tenant; at most 6 MiB for bytes; a link for one hour), marker, `requestId` (first 32
  characters of the change key).
- An image goes as bytes only where `mediaBy` says so, in an `uploadImage` request that sets `maxRequestBytes`, and is never larger than the smaller of our 6 MiB and the wire's own limit (Google: `IMAGE_LIMITS.maxBytes`, 4,700,000); everything else
  stays under 262,144 bytes. A file over the limit is `media_too_large`, `failed`, before anything is sent.
- What a wire refuses of a targeting (Google: interest targets on Demand Gen until OP6 of docs/research/advertising-wire-google.md
  is confirmed; a gender) ends as `failed`, `invalid`, with the wire's code shown to staff; nothing is dropped to make it pass. Read
  the `WIRE_NOTES` of each wire in `main`.
- A step only builds; it sends nothing here.
- **Part A** (`autobuild/steps/TADS-part-a.md`, A). `findPlace` of a binding replaces `findTargets` for a place: null asks again in
  1 minute, `{ refused }` ends the change like `refuse(code)`. A step's `asset` becomes a row of `ads_assets` in the transaction
  that stores the step (a function here, called by TADSS10c).
- `loadFacts` also fills `account` (`origin`; `spentMinor` is `accountSpent` of TADSS22a: level `account` only, 0 when no campaign
  ever ran, null when a day is missing; `shareLeftMinor` null here, TADSS16 fills it), `advertiser` (null members until TADM has
  them, never a guess), `joined`, `language`, `phones`, and `conversions`: the rows of `ads_assets` of this account, kind `dataset`,
  whose key begins with `results:`. `carried` is the run's, not a row's. Only for the kinds of change that need them.
- LinkedIn: a managed account has no search for audiences (TADHS16): such a target is left out and noted, like a word without an
  answer.
- From TADSS04: a `ready` asset must have a `platform_id`, a `none` one has none (`ads_assets_platform_id_state`): both change in
  one statement.

**From the finished steps (23 December 2026, chain C):**

- `accountSpent(on, accountId, now)` takes `now` (TADSS22a).

**Replan of 25 December 2026** (it wins over the lines above):

- **`account` for every kind of change** and **`places`** (TADT2, points 1 and 2). `loadFacts` fills `places` for the creates, a
  `set_status` to active, a `set_budget` and a `set_end_day`: for each ad group of the campaign that is not removed the places recorded
  with it (`ads_objects.data.places`, written by TADSS15d), for one still to be made those found for the plan, null where nothing was
  recorded. A pause, a removal and the rest get no `places` and never wait for them.
- **The platform's own country** (point 3): the one answer taken for a place goes through the binding's `placeFound`; its country is
  stored in `ads_assets.country` (TADSS04b) and stands in `FactPlace.country`. `{ refused }` ends the change with that code like
  `refuse(code)`. **A country that is named and is not the plan's: `place_unclear`, at every platform and for both origins.** None
  named: null, and for a **managed** account a place of kind `platform`
  without a country fails closed: `place_unclear`; for a connected one it is the binding's to say.
- **The country is brought into the column's form before the write** (merge of 30 December 2026). `ads_assets.country` takes two capital letters or null (`ads_assets_country_check`); anything else is refused by the database as a failed check, **not** as `place_unclear`, and would undo the whole transaction. One pure function in `core/assets.ts`, asked for every answer of `placeFound` and of `findPlace` (`country`): white space at the ends off, exactly two letters A to Z in either case become capitals, everything else (a name, three letters, an empty text) becomes null. No table of names and no guess.
  The comparison with the plan's country, the row and `FactPlace.country` all take the result of that function, never the raw word. After it the rules above hold as they are: another country, or null for a managed place of kind `platform`: `place_unclear`, before anything is sent.
- A place found before this column was filled is looked for again.
- **The label is the platform's answer** (contract section 15): `findTargets`' or `findPlace`' own text goes into `ads_assets.label` and from there into `facts.foundPlaces`, `FactPlace.label` and `targeting.places[].label` of a create's input; the plan's text goes into none of them. One rule for all platforms.
- `campaign.targeting.places` (the plan's), `account.origin`, `places` and `foundPlaces` are there before the first `nextStep` of every kind of change that TADR asks about: creates, a start, a budget, an end day, keywords.

## Done when

- the platform's word for the country as `us`, ` US `, `USA`, `United States`, an empty text and null: `US`, `US`, null, null, null, null in the row, no failed check of the database in any case, and `place_unclear` for the managed one of kind `platform` in the last four
- a managed place whose country nobody can read: nothing is sent; a picture of 4,700,001 bytes at Google: `media_too_large`; and: at every simulated platform: a place whose stored answer differs from the plan's word is handed over with the platform's; two ids with one name stay two; an id without a stored answer is not in `foundPlaces`; and: a start of a campaign with three ad groups, one made by an older version, one by a person, one still to be made: all three stand in
  `places`, the person's with null; a found place whose label says another country; a binding that refuses the place; `account` in the
  facts of every kind of action (a table over `ChangeAction`)
- a place list that is not ready, one refused; `conversions` of another account and of another kind of asset are left out; a missing
  day of figures gives null, not 0
- `assets.test.ts`: two Springfields, a city without its region, accents, a country only, a radius, an answer of another country,
  none; 89 and 91 days; `notFound` found again; files of another tenant, infected, too large; an image of 300 KB goes, a body of 300
  KB does not
- attack cases on files and places are run
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/assets.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS09b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Sending; places from Microsoft's file (TADB2).

## Review

By an agent that did not see the work, on Fable at high effort. Find an answer list for which a wrong place is taken. Then find a kind
of change for which a binding cannot tell a managed row, or a place it is not told of. A reviewer does not run the full `pnpm verify`
(contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the choice of places and the files of a tenant (money, isolation). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS09b | second look at the choice of places and the files of a tenant (money, isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS09b'` |
```
