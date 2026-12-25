STATUS: DONE

# TADSS07b: The binding, and the package lines

Verify: exit 0 in 3042 s (2558 test files, 112352 tests)

That is `tads-checks.mjs save TADSS07b`, one run, on databases made anew (the ten of `tools/db/lib.mjs` dropped, `db:setup`, both `db:migrate`, `tools/seed/platform.test.ts` 10 of 10). No code changed after it.

The prepared patch applied cleanly, was read against the brief, changed as listed below, and its file deleted. Everything here was run anew.

## Changed against the prepared patch

- `leads.subscription` as settled anew: `{ read(identityId): ApplyStep; next(reading): LeadSubscriptionStep }`, `seen: unknown`, start-up fault `lead_subscription_incomplete`, its type cases and tests, its DECISIONS line.
- The comment "Else the id in `keep`" of `ApplyStep.asset` stood behind `label`; it stands at `platformId` again, as in Part A.

## Done when

- **`leads.subscription`.** A binding without it registers ("takes one that polls for leads and has no subscription"). Type cases: `subscribe` without `seen` does not compile, nobody can look into `seen`, `next` without `read` does not compile. Tests: `next` without `read` throws at start-up; the answer of `read` reaches `next`, and `seen`, as the very same object; an unclear reading is `need`.
- **Refusals at start-up.** `binding.test.ts`: bare, second of a platform, `capAvailable` without `capCounter` or `capTraits`, feature, connector, wire, days, minutes, tie, subscription; and the bounds themselves are taken. The simplest binding is accepted for each of the five platforms, and one with every member.
- **`wrapped-only.test.ts`** finds five planted forms in four places outside `platforms/`, none in the sources. **`seams.test.ts`**: works with `APP_ENV=test`; in a child process `production` (and every other value) throws; no file below `src/` calls the seam or imports `@erp/ads/simulate`.
- **`text-lengths.test.ts`**: 26 pairs equal, the three second rules by name, each address `checkPlan` takes goes through Meta's `webLink`.
- **Type tests** (`binding.type-cases.ts`, held by `verify.mjs --only typecheck`): bare text in `objectIds`, facts without `account`; the operation of TADT2S02b fits `countrySpend`; the names of all members of `AdsBinding`, `ApplyStep` and `ApplyFacts`; one platform set. A planted seventh declaration in the server fails in nine forms.
- **`refuse`** throws `AdsRefusal` with code, field and `waits` when it is built, not before.
- **`contract-copy.test.ts`** covers the server's `wire.ts`, `wire-types.ts` and every `packages/ads-wire-*/src/wire.ts`.
- `node autobuild/steps/tads-checks.mjs tests <the six files>`: 6 files, 112 tests passed, `tads-checks tests: ok`.
- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors`: exit 0. The rest of `test/advertising`: exit 0. Together 84 files, 3,943 tests. Under `transport/` only `wire-types.test.ts` changed.
- `pnpm install --offline --frozen-lockfile`: exit 0. `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0 (`check` is `pnpm check`).
- `tads-checks.mjs` `contract`, `scope`, `attacks --step TADSS07b` (no case names this step), `needs tadk tadh`: ok.
- **Do the tests bite?** The code was written before the tests, so no red run came first. Planted faults, one at a time: 22 of 22 turned the tests red, 7 of 7 turned typecheck red. The scratch script is deleted.

## Lines for the gate

Rule 14: nothing generic here (contracts and glue of the platform), so nothing was searched, copied or added; used what exists: `@erp/ads`, `ADS_PLATFORMS`, `isFeatureKey`, the wire contract.
Provides: from `advertising/binding.ts` the types and functions below; from `core/refuse.ts` `refuse`, `AdsRefusal`; from `core/objects.ts` `AdsObjectRow`.
- `applyStep<I, O>(step): ApplyStep`; throws `TypeError` for a key that is none
- `markWrapped(wrapped: AdsBinding, bare: AdsBinding): void`, `bareOf(binding: AdsBinding): AdsBinding`
- `registerAdsBinding(binding: AdsBinding): void`, throws `AdsBindingError` with `code: AdsBindingFault`; `adsBinding(platform: AdsPlatform): AdsBinding | null`
- `setAdsBindingForTests(platform: AdsPlatform, binding: AdsBinding | null): void`
- `refuse(code: string, field?: string, options?: { waits?: 'funds' }): ApplyStep`; `AdsRefusal { code; field: string | null; waits: 'funds' | null }`
- Types: `AdsBinding`, `LeadSubscription`, `LeadSubscriptionReading`, `LeadSubscriptionStep`, `ErrorVerdict`, `CountrySpendDays`, `CountrySpendInput`, `CountrySpendRow`, `CountrySpendPage`, `CapReading`, `ObjectIdKind`, `ObjectId`, `ApplyStep`, `StepDone`, `FactPlace`, `GroupPlaces`, `ApplyFacts`, `ApplyEnv`
- `AdsObjectRow`: 33 members, the columns of `tenant.ads_objects` (a test compares the names with the schema, not the types)

Size: 828 + 782 lines in new files (230 of the 828 are type cases), besides small changes in existing files.
Skipped: none (no live check in this step).

## For TADI and TADF2

- `subscribeLeads` of Meta's wire in this checkout still takes `{ identityId }` alone. The wire that needs `seen` (`MetaPageFields`, TADF2S04h) is on `claude/final-build-tadf2`. `seen: unknown` fits both, so this type need not change when it lands.
- `reading.answer` is what the operation of `read` answered, not what `keep` made of it. TADI must hand on that value.
- `readPageFields` needs our app's id in its input. No facts or context carry it: Meta's binding puts it there itself.
- `build` and `parse` were proven here with a small wire of the test's own, not with Meta's.

Deviations:
- Two files outside "Owns", as the brief allows: `src/advertising/binding.type-cases.ts` (the server's tsconfig really includes `src` alone) and `test/advertising/binding-setup.ts`.
- A subscription with `read` and without `next` is refused as well; the brief names only the other way round.
- `asset`, `readBack`, `checksBeforeStart`, `label` of `findPlace` and some further comments are not word for word: they say what the replan settled (every start, `repeat` too, the platform's own text), or left out a remark to the planners.
- `facts.effect` and `facts.foundPlaces` are required; `places` and `cap` optional.
- `not_built` for a platform without an entry in `ADS_PLATFORMS` (Amazon). Days and minutes must be whole numbers.
- "Six declarations": `wire.ts` and `wire-types.ts` are one now, so the type case compares five others with the kernel's.
- The members that hang on the cap rule carry the comment "May change until TADSS13b", from the prepared patch; no brief asks for it. TADSS13b takes the words out or changes the members.
- docs/DECISIONS.md has the lines of 25a, of its review, of 02d and of 02c. The reviews of 02d and 02c give none.
