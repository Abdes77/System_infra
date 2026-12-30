# TADSS07b · The binding, and the package lines

- Mark: needs TADK and TADH. Exactly: from `@erp/ads`: `AdsPlatform`, `Change`, `ChangeAction`, `PlanCampaign`, `PlanAdGroup`; from
  TADH: `transport/wire-types.ts` and its byte test, `ADS_PLATFORMS`, the feature keys. Read what TADSS01 wrote in docs/DECISIONS.md
  ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1101, Q41.1103. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1101 Q41.1103`

## Outcome

The place every platform plugs into exists, one copy of the wire contract serves door and core, and the server may import the
kernel.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md (A: the types; B: what each binding uses)
- docs/design/part-41.md lines 2268 to 2286
- packages/server/src/advertising/transport/{wire-types,platforms,index}.ts and
  packages/server/test/advertising/transport/wire-types.test.ts
- `git show origin/claude/final-build-tadt2:autobuild/steps/TADT2S02b.md` (the types of its spending by country)
- .dependency-cruiser.cjs lines 155 to 185; packages/server/package.json (dependencies)

## Owns

- packages/server/src/advertising/core/refuse.ts
- packages/server/src/advertising/binding.ts, core/objects.ts (the row type `AdsObjectRow` only), transport/wire-types.ts (it
  becomes one re-export)
- packages/server/test/advertising/binding.test.ts, contract-copy.test.ts (added), transport/wire-types.test.ts
- .dependency-cruiser.cjs (`T('ads')` in the row `packages/server`), packages/server/package.json (`@erp/ads`), pnpm-lock.yaml. `@erp/ads-text` has
  both already (TADW)
- every file of this track that names `AdsPlatform`, for its import line alone
- packages/server/test/advertising/{text-lengths,wrapped-only,seams}.test.ts; docs/DECISIONS.md: also the `Decision line:` of TADSS25a, 02d and 02c

## Do not change

- Every other file of `transport/`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `binding.ts`: **the block of Q41.1103 is only the older half of the contract. The whole is that block plus every type of Q41.1519
  (Part A, `autobuild/steps/TADS-part-a.md`, A), word for word, comments too**: the added members of `AdsBinding` (`onError`,
  `namedAs`, `idsOf`, `findPlace`, `identityRefusal`, `identityNames`, `markerSettleMinutes`), `ErrorVerdict`, the added members of
  `ApplyStep` (`name`, `raises`, `readBack`, `confirm`, `whenFine`, `waitWhen`, `asset`, `carry`) and of `ApplyFacts` (`account`,
  `advertiser`, `joined`, `language`, `phones`, `carried`, `conversions`); with `AdsBinding`, `ApplyStep`, `StepDone`, `ApplyFacts`,
  `ApplyEnv`, `registerAdsBinding`, `adsBinding`, and `applyStep(step): ApplyStep`, a typed maker that checks `key`.
  `ApplyEnv.account` and `AdsObjectRow` are the row types of `accounts/rows.ts` and a new `core/objects.ts` type (all columns of
  `ads_objects`). `applyChange` is **not** here: TADSS10c.
- It throws at start for: two bindings of one platform; a `feature` that is no key of `FEATURES` or differs from `ADS_PLATFORMS`; a
  `wire.platform` or `connectorKey` that differs; `figureDays` outside 1 to 90.
- `transport/wire-types.ts` is `export type * from '../wire.ts';` with one comment. TADH's byte test becomes: the file is exactly
  that, and `wire.ts` is the contract file. Stronger, not weaker; a line in docs/DECISIONS.md says so.
- Two more members of `AdsBinding`, decided by the chain session: `pauseAfterFailedCheck?: true` (a failed check before a start
  pauses the campaign in the same transaction; TikTok sets it, LinkedIn must not) and `tieConversion?: WireOperation<{ adGroupId:
  string; conversionId: string }, { id: string }>`. All new members are optional.
- `core/refuse.ts`: `class AdsRefusal extends Error` with `code` and `field`, and `refuse(code, field?): ApplyStep`, a step whose
  `build` throws it. It is another thing than a `TypeError` with a `WireError` as cause, which is a wire's mistake.
- Start-up also throws for `markerSettleMinutes` outside 1 to 60 and for a `tieConversion` whose `effect` is not `change`.
- `@erp/ads/simulate` is for tests only: no file below `src/` may import it.

**Replan of 25 December 2026** (it wins over the lines above):

- **This step fixes the interface nine tracks wait for.** Beside the block of Q41.1103 and Part A it has the following; where they
  differ from `TADS-part-a.md` these win:
- `objectIds: readonly ObjectId[]` in place of `readonly string[]` (orders 510 and 456): `interface ObjectId { kind: ObjectIdKind; id:
  string }`, `type ObjectIdKind = 'campaign' | 'ad_group' | 'ad' | 'keyword' | 'lead_form' | 'conversion' | 'identity' | 'place' |
  'target' | 'image' | 'video' | 'dataset' | 'lead' | 'report' | 'task' | 'billing_setup' | 'account_budget' | 'extension' | 'call_to_action'`. Required and not optional, so that no binding can forget the
  kind; nothing is built on the old form yet. **The list is the result of a sweep** over every request in the fixtures of the five wires, read by the door's own `named()` (the table is in TADSS10d): without `billing_setup` and `account_budget` no cap could leave at Google.
- `ApplyFacts.account` is **always there, for every kind of change** (TADT2, point 1: `nextStep` is pure and must know whether the row
  is managed): `{ origin: 'managed' | 'connected'; currency: string; spentMinor: number | null; shareLeftMinor: number | null }`.
  `shareLeftMinor` is **after** the reserve for the platform's fee (contract section 11): a binding takes nothing off again.
- `ApplyFacts.places?: readonly GroupPlaces[]` (TADT2, point 2; all five need it for a managed start): `interface GroupPlaces {
  adGroupId: string | null; planKey: string | null; places: readonly FactPlace[] | null }` has **every** ad group of the campaign that
  is not removed, also one that is still to be made; `places` null: nobody can say what was sent, and a binding refuses a managed row
  then. `interface FactPlace { kind: 'platform' | 'radius'; id: string | null; label: string; country: string | null; planCountry:
  string; latitude: number | null; longitude: number | null; km: number | null; excluded: boolean }`; `country` is the platform's own
  word, never the plan's.
- `AdsBinding.placeFound?(found: { id: string; label: string }, asked: { place: PlanPlace; origin: 'managed' | 'connected' }): {
  country: string | null } | { refused: string }` (TADT2, point 3), pure: reads the platform's own country out of the one answer that
  was taken (TikTok: the last word of the label), or refuses the place. `findPlace` may answer `country?: string | null` beside `id` and
  `label`.
- `AdsBinding.countrySpend?: { days: number; wire: { read: WireOperation<CountrySpendInput, CountrySpendPage> } | { submit: …; poll: …;
  download: WireOperation<…, CountrySpendRow[]> } }`, the two ways figures have in `wire.ts`. `interface CountrySpendRow { country:
  string | null; day: string; spendMinor: number; known: boolean }`; `CountrySpendPage extends Paged<CountrySpendRow>` with
  `unassigned?: readonly { day: string; unassignedMinor: number }[]`. The operation `tiktokAds.readSpendByCountry` of TADT2 and Meta's
  of the same shape fit it as they are.
- **`ApplyFacts.effect: SpendEffect | null`** of `@erp/ads` (contract section 13); **`ApplyFacts.foundPlaces`** (section 15). `FactPlace.label` is the platform's stored answer too. `loadFacts` fills `campaign` with `targeting.places` as the plan has them, `account`, `effect`, `places` and
  `foundPlaces` **before the first `nextStep`** (TADSS09b, 16): the comment of each member says so.
- **The cap** (contract sections 12, 13 and 15). `interface CapReading { counterId: string; counterMinor: number; limitMinor: number | null }`; `limitMinor` null: no limit stands there.
  `AdsBinding.capCounter?(ctx, facts): ApplyStep`, a read whose `keep` gives a `CapReading`. `AdsBinding.capTraits?: { withoutLimit: 'endless' | 'nothing'; figuresLagMinutes: number; worksAfterMinutes: number; leastLimitMinor(currency: string): number; restartsAt?(now: string, timeZone: string): string | null }`, all pure: how far our figures may be behind the
  counter, how long after a cap the one before may still be at work, the least limit that can be written (below it nothing is written), the next instant at which the counter begins anew by itself.
  `ApplyFacts.cap?: (CapReading & { counterAt: string }) | null`: **of the newest complete reading at this claim**. `ApplyStep.limitMinor?: number`, which every changing step of `set_account_cap` must give. Start-up throws for `capAvailable` without `capCounter` or `capTraits`, and for a lag or a delay outside 0 to 1,440. `AdsBinding.billedUnitMinor?(currency: string): number`.
- `refuse(code, field?, { waits?: 'funds' })`: with `waits` the change waits with that reason and does not end (a check before a start that finds no cap at work yet).
- `readBack` of a step holds for `after: 'repeat'` too: a pause is confirmed with it when it is given (LinkedIn's `readState`).
- **Registering and the seam for tests**: contract section 15, `markWrapped`, `bareOf`, `registerAdsBinding` that throws `bare_binding`, `setAdsBindingForTests`. The entry `{ binding, live, raising, isUsPlace, start?, hardLimit? }` is TADR's type, in TADR's file.
- `text-lengths.test.ts` is the test of Q41.1197, word for word: all pairs that `@erp/ads` and `@erp/ads-text` both have are equal (26 today), the first rule of a field counts; it lists the three second rules by name, so that a fourth shows.
  It also gives each address `checkUrl` accepts to Meta's `webLink`.
- **One `AdsPlatform`** (design 14.3; order 513). `@erp/ads` declares it; every file of `packages/server/src/advertising/` outside
  `transport/` imports it from there, none from `wire.ts`. `wire.ts` stays the contract file byte for byte, `@erp/ads-text` and
  `@erp/db` may import nothing of ours: a type test says that `AdsPlatform` of `@erp/ads`, of `wire.ts`, of `transport/wire-types.ts`
  (now one with `wire.ts`), of `@erp/ads-text`, `AdsPlatformKey` of `@erp/db` and the enum of the API are equal, and a test over the
  sources refuses a further declaration in the server.
- Start-up also throws for `countrySpend.days` outside 1 to 90. Main's eighth key `advertising.text` is no platform's: run
  `packages/server/test/connectors` too (it reads `FEATURE_KEYS`).
- **`leads.subscription`, optional** (TADF2, 25 December 2026; Meta alone has it today): a pure function of the binding. TADI reads the Page's subscribed fields with the Page's token and hands the answer over, with the instant of that reading; the binding answers one of `{ kind: 'nothing' }`,
  `{ kind: 'subscribe'; input: { identityId: string; seen: readonly string[] }; readAt: string }` (the caller sends `subscribeLeads` with it within 60 seconds of `readAt`, else it reads again) or `{ kind: 'need'; code: 'lead_subscription' }`. An unclear reading is never `subscribe`: a bare
  `subscribeLeads({ identityId })` would write `leadgen` alone over the Page's other fields. Take the exact type of `seen` from the wire in `main` when the step is built; it differs until TADF2S04h is there: say so in the report. A platform without such a subscription leaves the member out.
- **Decision lines to write into docs/DECISIONS.md** (contract section 16): the `Decision line:` of autobuild/reports/TADSS25a.md **and** the one of TADSS25a.review.md, then those of 02d and 02c with their reviews.
- **`leads.subscription`, settled anew** (25 December 2026, read in the code of `claude/final-build-tadf2`, `packages/ads-wire-meta/src/page-fields.ts`; it replaces `seen: readonly string[]` above). The wire's `subscribeLeads` throws without its own whole reading (`{ identityId, appId, at, known: true, fields }`, at most 60 seconds
  old), so a list of texts would never subscribe anything. The member has two parts: **`read`**, which gives the read to send for one identity (the operation and its input, in the form a step of this file gives them, so that TADI sends it through the core like any other read), and **`next(reading)`**, pure, with `reading` = `{ identityId, answer: unknown, readAt }`
  and the three answers as before. In `subscribe` the `input` is `{ identityId: string; seen: unknown }`: `seen` is required and opaque; only the binding knows its form, the core and TADI hand it on unread. Cases: a binding that gives `next` without `read` throws at start-up; `subscribe` without `seen` does not type-check; the answer of `read` reaches `next` unchanged.
- **A prepared patch**: `autobuild/reports/TADSS07b.prepared.patch` with `TADSS07b.prepared.md` (written on 25 December 2026; 108 tests of the step's six files green, 32 planted faults found; the tests that need the database and the full run are not done). It has the old form of `leads.subscription`: change it as above. Read the notes first, above all "contradictions" and the table of names.
  Keep what is right, prove everything anew: it is no proof. Its two files outside "Owns" are yours: `packages/server/src/advertising/binding.type-cases.ts` if the server's typecheck really covers `src` alone (say so in the report), and `packages/server/test/advertising/binding-setup.ts`. Delete the patch file when it is applied.

## Done when

- `leads.subscription`: a binding without it registers; the type has no answer that subscribes without `seen` (a type test)
- a binding with `capAvailable` and without `capCounter` or `capTraits` throws at start-up; and: a planted bare registration throws `bare_binding`, and so does a second one of a platform; `wrapped-only.test.ts` finds a planted call outside `platforms/`; `seams.test.ts`: the seam works with `APP_ENV=test`, throws in a child process with `APP_ENV=production`, and no file
  below `src/` calls it; `text-lengths.test.ts`; and: type tests: a bare text in `objectIds` does not compile; facts without `account` do not; the operation of TADT2S02b (its types copied
  into the test) fits `countrySpend`; the six declarations of the platform are one set, and a planted seventh in the server fails
- a binding with every new member and one with none are both accepted; a type test holds the names of all members of Q41.1103 and
  Q41.1519; `refuse` throws `AdsRefusal` with its code when it is built
- `binding.test.ts`: each refusal; the simplest binding (no optional member) is accepted
- `contract-copy.test.ts` covers `wire-types.ts` and every wire package
- `pnpm test packages/server/test/advertising/transport` passes unchanged but for `wire-types.test.ts`
- `pnpm install --frozen-lockfile` and `pnpm check` pass
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/binding.test.ts
  packages/server/test/advertising/contract-copy.test.ts packages/server/test/advertising/transport/wire-types.test.ts
  packages/server/test/advertising/text-lengths.test.ts packages/server/test/advertising/wrapped-only.test.ts packages/server/test/advertising/seams.test.ts` passes, and
  so do the other commands of the plan for this step: `node autobuild/steps/tads-checks.mjs contract`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS07b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS07b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- `defaultStep` (TADSS09a), sending (TADSS10b).

## Review

By an agent that did not see the work, on Opus at high effort. Compare the interface with Q41.1103 member by member, comments included.
Then write, on paper, a managed start for each of the five platforms from `facts` alone: what is missing? And look for a platform type declared once more in the server. A reviewer does not run the
full `pnpm verify` (contract section 1).