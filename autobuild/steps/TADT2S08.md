# TADT2S08 · Registration, live.json, raising, readiness

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1501, Q41.1502, Q41.1508, Q41.1512, Q41.1576, Q41.1582, Q41.1585. Print them in full: `node autobuild/steps/tadt2-checks.mjs req
  Q41.1501 Q41.1502 Q41.1508 Q41.1512 Q41.1576 Q41.1582 Q41.1585`.

## Outcome

TikTok stands in the list of bindings. It is registered in a local environment only, moves no money anywhere else, and says of every request it can
name whether it raises, lowers, prepares or reads.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.8 5.9 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/server/src/advertising/platforms/index.ts`, `packages/server/src/advertising/platforms/live-file.ts`,
  `packages/server/src/advertising/binding.ts`, `packages/server/src/advertising/managed/extras.ts` (as merged);
  `packages/server/test/advertising/platforms/shared/sample/` (a binding as an example)
- `packages/ads-wire-tiktok/src/{index,transactions,call-to-action}.ts`; `packages/server/src/auth/instance.ts` (`LOCAL_ENVS`)
- `docs/HOWTO.md`, "Add a platform binding" (TADR)

## Owns

- `packages/server/src/advertising/platforms/tiktok/{index,start,raising}.ts`, `packages/server/src/advertising/platforms/tiktok/live.json`
- `packages/server/src/advertising/platforms/index.ts` (one line)
- `packages/server/test/advertising/platforms/tiktok/{binding,start,raising,live}.test.ts`

## Do not change

- TADR's rules in `platforms/index.ts` and `live-file.ts`; `managed/**`; the capacity row (TADT2S23)
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- `index.ts` exports one frozen `binding: AdsBinding`: `platform` `tiktok`, `connectorKey` `tiktok_ads`, `feature` `advertising.tiktok`, `wire`,
  `leads` `{ pollMinutes: 10 }`, `results` `{ waitMinutesAfterClick: 0 }`, `figureDays` 30, `namesAlways` false, `markerSettleMinutes` 15.
  `placeFound` and `countrySpend` as contract 5.31. `capAvailable` is not defined. `nextStep`, `checksBeforeStart`, `onError`, `namedAs`, `identityRefusal` come with 09, 10 and 12: until then they are
  left out, and no stand-in is written. It exports nothing that sends.
- `platforms/index.ts` gets the entry `{ binding, live, raising, isUsPlace, start: startTiktok, hardLimit }` (contract 5.30). Until TADT2S09 has built
  `isUsPlace`, ours answers false for every place, so no managed campaign can be made; a test says so. We never call `registerAdsBinding`. `start.ts`: `startTiktok(): void` calls `registerManagedExtras` with the wire's
  `managedExtras` and does nothing else until TADT2S11b, which adds one line for a need (contract 5.22). **The second lock:** the constant
  `transfersPassed`, `false`. While it is false and the environment is not local, `targetOf` is left out; TADM's door then refuses `moveBalance` and
  `closeAccount` with `not_available`, whatever staff set. A test refuses `true` while `transfer_in` or `transfer_back` in `live.json` is not
  `confirmed`.
- `live.json`: `apiVersion` `v1.3`, `checkedOn` null, `everPassed` false, every point `open`. `money`: `budget_known`, `budget_set`, `made_paused`,
  `end_day_kept`, `stop_kept`. Other points: `approval`, `button_portfolio`, `button_list`, `custom_identity`, `ad_echo`, `list_lag`, `repeat_id`,
  `video_name`, `country_served`, `figures_account`, `lead_hook`, `transfer_in`, `transfer_back`, `result_repeat`. The transfer points are not in `money`: connected
  accounts need no transfer.
- `raising.ts`: a frozen record name → `{ kind: 'read' | 'setup' | 'lowers' | 'raises', why }`, names as contract 5.9. `raises`: `setStatus` active,
  `setBudget`, `setEndDay`, `manager.moveBalance`. `lowers`: `setStatus` paused and removed. `setup`: the three creates, **`createAd`** (no step may
  name it), `tiktokAds.createAdWithCallToAction`, `tiktokAds.createCallToAction`, `uploadImage`, `uploadVideo`, `setBid`, `createConversion`,
  `sendResults`, `manager.createAccount`, `managedExtras.closeAccount`. All others `read`, `managedExtras.listLinkedIdentities` and
  `tiktokAds.readFixedBudget` and `tiktokAds.readSpendByCountry` among them.
- `bindingReadiness('tiktok')`: `manager` true when `managerOf('tiktok')` has an id; `hardLimit` when, besides, `transfersPassed` is true; `differs`
  when a point says so. **How TADR's function learns `transfersPassed`:** our `hardLimit` in the
  entry gives the constant of `start.ts`; TADR takes it together with what staff set. The member missing: `STATUS: BLOCKED`. TADR's function gets no
  line about TikTok.

## Done when

- `binding.test.ts`: each value against the wire, the features and `LEAD_RULES` (when they exist); the import test of Q41.1508 point 1 covers
  `packages/server/src/advertising/platforms/tiktok/`; frozen; nothing that sends is exported; two calls of `startAdsBindings()` register once
- `placeFound`, in `binding.test.ts`: every kind of place as TikTok's fixtures list it; a label without a country or with two is refused, never guessed
- `live.test.ts`: each sentence of Q41.1502 for this file: registered in `LOCAL_ENVS`, in no other environment; `everPassed` true with an open money
  point keeps it registered and raises nothing; no id, name or token in the file
- `start.test.ts`: outside a local environment `targetOf` is not there and `moveBalance` and `closeAccount` are `not_available`; in a local one both
  work; `transfersPassed = true` with an open point is refused
- readiness, in `binding.test.ts`: without a manager; with one and `transfersPassed` false (`hardLimit` false); with both; `liveCheck` `never`, then
  `differs` by a planted file; no request is sent
- `raising.test.ts`: every operation of the wire, `tiktokAds` and `managedExtras` is listed, and nothing else; a planted new operation fails
- `pnpm check` passes as part of the three phases; `/api/health` and the start of both apps work without a new variable
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/binding.test.ts packages/server/test/advertising/platforms/tiktok/start.test.ts
  packages/server/test/advertising/platforms/tiktok/raising.test.ts packages/server/test/advertising/platforms/tiktok/live.test.ts
  packages/server/test/advertising/platforms/shared`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S08` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S08` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`

## Out of scope

- The order of requests (09), errors (10), identities (12); the staff page (TADO).

## Review

By an agent that did not see the work, on Opus at high effort. Is there any environment or setting in which a transfer leaves while `transfersPassed`
is false? Is any operation listed milder than it is? A reviewer does not run the full `pnpm verify` (contract section 1).
