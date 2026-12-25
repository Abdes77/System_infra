# TADR: notes on the plan

Written by the planning agent on 25 December 2026, for the track session and the chain session; corrected the same day after three critics (`autobuild/PLAN_REVIEW.md`) and the chain session's answer on the United States, and once more after TADRS01a (what TADS's plan at `cd34e15db`, TADF2's report at `c42015d12` and the review of TADRS01a showed; `PLAN_REVIEW.md`, round 2). **Base commit: `fccd63fb6`** (`main` with TADH, the five wires and, since that commit, TADK's kernel `@erp/ads`). Missing are TADS and TADM. Short paths as in `autobuild/steps/TADR-common.md`: `P/` = `packages/server/src/advertising/platforms/`,
`PS/` = `packages/server/test/advertising/platforms/shared/`, `CAP/`, `CT/` the two folders `capacity/`, `KB/` = `tools/kpi/ads-bindings/`.

## Shape

39 steps, 18 of them free, the last of these waiting for a text. The spec's outline has 19.

| Spec | Here | Why |
| --- | --- | --- |
| S01 | 01a, 01f, 01b, 01c, 01d, 01e | the shared types first, because five tracks import them (01f adds what the first look at three tracks showed to be missing); then the cases in four parts of a step's size |
| S02 | 02a, 02b, 02c, 02d, 02f, 02e | pure pieces; one reader for five forms of fixtures; the check in two halves (heard, said), and a mistake at every member, which tests the check itself; what every wire must hold about money |
| part of S01, S02 | 02g | everything about how a change of an account's cap is judged, taken out of 01c, 01d, 02a, 05a and 07a: TADS's text of it is not final |
| S03, S13 | 03, 13 | as in the spec |
| S05 | 05a [free], 05b | the rule of the United States as a pure file; the list, the start and the wrapper |
| S06 | 06a [free], 06b, 06c, 06d | the door's edit; the frame with the sample; the runner in two halves |
| S07, S08 | 07a [free], 07b, 07c, 08a, 08b | the tool's frame; KAD26 and 27; KAD28; KAD29 and 43; KAD30 and 31 |
| S11, S12 | 11a, 11b; 12a [free], 12b | the setting and connecting; managed accounts; `ads_pace_near`; the other alert with KAD48 |
| S04, S09, S10, S14 to S19 | same numbers | |

## Which steps are free, and why

Free means: it needs only what is in `main` on 25 December 2026 (TADH, TADK and the five wires) and types the spec quotes, it can be tested now, and it need not be written again later.

| Candidate | Judged |
| --- | --- |
| The fake's third argument (06a) | **Free.** `transport/{fake,page,index}.ts` are in `main`. The review on Fable stays where it is, TADRS15: one reading, over the state that will be merged and together with `connect.ts`; an unseen Opus reviews the step at once, and nothing uses the argument before TADRS06b. If the free half should be merged earlier, TADRS15 runs before that (notes of `plan.json`) |
| `capacity/defaults.ts` and the limit (02a) | **Free**, with the schema of the stored value. The key in TADM's `settingSchemas`, reading and logging are not (11a) |
| `ads_pace_near` (12a) | **Free**: it reads `platform.ads_pace` only. It needs `ADS_APP_RATE` outside the transport: one re-export in the door's `index.ts` and one in `packages/server/src/index.ts`, both in 06a |
| `live-file.ts` (02a) | **Free as a whole**, not only its pure halves: it never touches a file or a binding |
| The KPI tool's frame (07a) | **Free**: arguments, a KPI by one file, seeds, children with databases of their own, shrinking, planted faults, names of readings, proven by a small KPI of its own. No KPI of a binding is |
| The rule of the United States (05a) | **Free as a pure file**, see the proposal. The wrapper needs `AdsBinding`, `defaultStep` and `refuse` (05b) |
| The import rule for `P/` (01a), the reader of fixtures (02b), the money checks (02e) | **Free**, not in the list of candidates: they read text, the wires in `main`, and a toy |
| What TADK's landing frees (fccd63fb6) | **No further step, but stronger free ones.** The real `ChangeAction`, `PlanPlace` and `guardChanges` stand behind the cases of 01b to 01d and the rule of 05a: whatever the kernel lets pass under a stop is never asked and never waits. The pure half of the money rule, `P/facts-rule.ts`, comes into 02a. The histories of KAD1 (`packages/ads/test/kad1/`) are played by its own `pipeline.ts` inside the kernel; ours need TADS's tables and jobs, so 07b and 07c stay after the pause. `createSimPlatform` is wrapped by TADS's simulated platforms, which `connect.ts` needs |
| **Not free** | `platforms/index.ts` and its entry type (needs `AdsBinding`), `connect.ts` and the runner (TADS's simulated platforms), the claim's line, the deposit, `accounts.connect`, migration 4196 (it counts `ads_routes`), `ads_capacity_near` |

**Order and gates.** Steps run one after another in one checkout. After TADRS05a the run pauses until `origin/main` holds TADS and TADM; how a pause is made between two steps stands in the notes of `plan.json`. The gate is TADF2's arrangement: `skip_verify` everywhere, the builder runs the full `pnpm verify` alone and to its end
(`start`, `wait`), and the gate asks for its record (`verified`), which holds a mark of the whole code before and after the run, so that it counts only for exactly the code that stands at the gate. A reviewer who changed code runs it again. `quick` runs the three `--only` phases and one vitest process side by side (measured here: 89 s against 190 s); `apart` runs them one after
the other where tests fail on a busy machine.

**Decided by the track session, 25 December 2026: every step keeps a full `pnpm verify` of its own, run alone, as often as planned.** No run is shared between steps, although order 159 of the board would allow it. The chain session would also let the steps that only add tests lean on the full run of the next step (25 December 2026); that is not used either.

**TADRS02g waits for TADS's confirmed cap rule.** It is the last free step, after TADRS05a. The pause before it lasts until the chain session passes on "confirmed"; then the track session puts commit, file and section into the brief's line `Confirmed text:`, corrects what is marked there, replans and resumes. If TADS and TADM are in `main` first, the step is moved behind TADRS04 in
`plan.json` (nothing before TADRS06d depends on it) and the run goes on. Truly needed by: 06d (plays the cases), 07c and 09. What no longer holds afterwards in 04, 05b, 06b, 06d, 07c, 09, 14, 16 is marked "not confirmed, see TADRS02g" and corrected from its report. Nothing else says what a cap may do; the live frame (03) refuses every cap without a flag, which is no judgement of one.

## The rule of the United States, held once

The proposal (one pure file, one constant, one wrapper of `nextStep` for every binding, `isUsPlace` as the one thing a binding gives) was **agreed by the chain session on 25 December 2026** with nine conditions, N1 to N9 in the brief TADRS05a. TADRS05a and TADRS05b build it, both reviewed on Fable at high effort. All nine can be built. Five things about them:

1. **N4, a bare registration.** TADS plans that `registerAdsBinding` throws `bare_binding` for one no wrapper marked (`markWrapped`, `bareOf`). Our test over all callers and the planted bare registration stay as the second proof.
2. **N3, places by their id, and TikTok.** At TikTok, LinkedIn and Microsoft an id does not show its country. The word of the platform about that id exists only in the answer of its `findTargets`, which the core stores with the id and gives as `facts.foundPlaces` (planned). So the wrapper never hands over the label of the plan or of the request: it takes the platform's stored answer **by the id** and gives that as `label`, or `''`, which refuses. A stored country that is not US refuses whatever `isUsPlace` says. TikTok's
   `isUsPlace` reads the `region_code` its wire wrote into that answer. If TADS stores no such answer, no managed campaign can start at these three platforms; it fails closed.
3. **N5, the step in doubt.** The refusal is the binding's own step with `build` replaced by the refusal. So it is found by its key and read back, and cannot be sent. This needs no flag from the core. TADS plans the same from its side: the read-back asks the bare binding and never calls `build` of the step in doubt (TADRS04, point 6).
4. **N6, a binding without the rule, in tests only.** TADS's `setAdsBindingForTests` takes a bare one and throws outside `APP_ENV=test`; no second switch of ours.
5. **Ad groups that stand.** A start, a raise and a later end day also look at `facts.places`, every ad group as it stands at the platform, not only at the plan.

**What a change does to spending has one answer, the core's**: `lowers`, `raises` or `neither` (planned: `spendEffect` of `@erp/ads`, for a cap the server's `effectOfChange`, both read as `facts.effect`). TADRS01d, 02a and 05a take the word as an argument, `null` where nobody judged it, and null is always the strict side. What `neither` means is said by each rule, on the strict side unless it is a pause or a removal:

| | places (05a) | open facts about money (02a, 09) |
| --- | --- | --- |
| pause, removal | never asked | pass |
| start | asked | waits |
| budget, end day | asked unless `lowers` | wait unless `lowers` |
| cap | open, TADRS02g; until then asked, as an unknown kind | open, TADRS02g; until then waits, as an unknown kind |
| creates, keywords, bid | asked, also with `neither` | pass: what is made is paused (Q41.2208, 1) |
| lead form | never asked | passes |

**TADF2's `us-only.ts`** can become an import: `plannedRefusal` and `foundRefusal` take its place, its reading of Meta's ids becomes `isUsPlace`, and its `raisesSpending` goes away for `asksForPlaces(change, effect)`. Two differences: creating an ad or keywords is asked here too, and an empty list beside excluded places in a request of its own is not judged (Microsoft). The file itself was not on `origin/claude/final-build-tadf2` at `4f7b1490a`; its brief was read.

## Asks of the bindings

F: Meta (TADF2), L: LinkedIn (TADL2), T: TikTok (TADT2). All 30 are taken: 25 in free steps, 5 after the pause (F5, F7, F8, F11, T1). Refused: none; two are met in another form (L5, L7), said in the row.

| Ask | Step | Form |
| --- | --- | --- |
| F1 a look into the world, handed over first; archived and deleted objects keep an owner | 01a free; filled in 06b | `SpeakerLook` (`account`, `owner`, `pageOf`, `ours`, `now`) in `PS/speaker.ts`; `kit.makeSpeaker(look, traits)`; so `runWith(kit, world)`, not `(speaker, world)` |
| F2 refuse before the simulated platform acts | 01a free; asked in 06b | optional `Speaker.refusalOf(heard): string \| null`, one for all three |
| F3 `now` in `hear` | 01a free | `hear(request, { asPage, now })`, and `look.now()` |
| F4 an answer to `sendResults` with a count for the whole request | 01a free | `SayResult`: `{ ok: true, value, received? }` |
| F5 `findByMarker` and `findAccounts` without the marker | 06b, not free (TADS's simulated platform) | the frame answers with all objects of the kind, archived too, deleted never |
| F6 an absent member is unknown | 01a free (the contract of `Heard.input`); held in 06b | the frame never hands on null for it, and throws, naming it, when it cannot act without it |
| F7 a cap is heard as one sum | 02g (cases, waits for the confirmed text); 06b, 06d, not free | the cap is set to the sum as heard; nothing is added. Not confirmed: the sum is `facts.cap.counterMinor` plus what may leave (the reading's counter, never the live one), at most the step's `limitMinor`; the binding gives `capCounter`, reached through `kit.entry.binding` |
| F8 real spending without a cap | 01f free; filled in 06b | optional `AccountFacts.spentMinor`, by `look.account(id)`; no extra member in a value any more |
| F9 "heard as", with a reason, needed by a fixture; exceptions for one fixture | 02c free | list `changed` (path, rule, reason); the path `''` is the whole input, several entries with one path run in order; every list takes `<operation>/<file>.json` as a key |
| F10 runs the wire's operations; compares exact ids | 02c free | each fixture is heard twice, as recorded and as the wire builds it now; `namedIds` by operation, compared in order |
| F11 a `findByMarker` that no longer compares | 07b, not free (the fault is named in 07a) | shared planted fault `marker_not_compared` of KAD26 |
| F12 planted faults for each platform, of the binding and the core; fixed names of the readings | 01a, 07a free | `kit.faults` with `at` and `kpis`; readings `<KPI>:<platform>` (`KAD26:meta`), without a platform `<KPI>` |
| L1 currency beside an amount | 01a free | optional `Heard.currency` |
| L2 the exact start | 01a free | optional `Heard.startAt` (UTC) |
| L3 two operations, one request | 01a free; used in 02c | `kit.sameRequest`: asked for as the first name, heard as the second; the same as T6 |
| L4 how often a result was counted | 01a free | optional `Speaker.counted(): ReadonlyMap<string, number>`, by `<conversionId> <key>`, as theirs |
| L5 traits a run can switch on | 01a free | `makeSpeaker(look, traits)`, yes or no by name; `batchNamesNothing` and `repeatCountsTwice` are shared names. `currencyOf` is no trait any more: `look.account(id).currency` says it |
| L6 LinkedIn's own word and schedule; the Page's and the member's id | 01a free; called in 06b | optional `kit.dress(heard, value, look)` adds the platform's own words to a value before `say` |
| L7 `changed`, `alike`, `lost` beside `unheard` | 02c, 02d free | the three lists as they are. The rules stay functions of the platform, given by name (`rules`), not a closed list in the shared file |
| L8 nested paths in all lists | 02c free | `.` into objects, `[]` into lists; the same for T3 |
| L9 outcome as well as class; a point id with a dot | 02d, 02a free | `errors: { operation, code, class, outcome, message?, field?, retryAfterMs? }[]`, a 5xx read as `not_applied` is a finding; ids of `live.json` are `[A-Za-z][A-Za-z0-9_.]{0,79}` |
| T1 `hardLimit` | 05b, not free (the entry type needs TADS's `AdsBinding`) | optional `hardLimit?(): boolean` in the entry of `platforms/index.ts`; true in `bindingReadiness` only together with what staff set. **Changed on 25 December 2026**: the entry is `{ binding, live, raising, isUsPlace, start?, hardLimit? }`; `raising` is new, and `isUsPlace({ id, label })` gets as `label` the platform's own stored answer for that id, never a text of the plan |
| T2 an answer as CSV, once in an archive | 02d free | `csvForm(text, own)` compares the names of the header; `formOf` of the platform unpacks |
| T3 dotted paths, a name for one fixture | 02c free | as L8 and F9 |
| T4 sent only as a whole value | 02c free | whole text or number, or a whole segment of a path or an id; and not when another fixture with another value has the same text there (LinkedIn's rule) |
| T5 requests that presume a state | 02c free | `speakerFor(fixture)` builds the speaker with the state of that fixture |
| T6 a declared pair of twins | 01a free | as L3 |
| T7 a new speaker for each world | 01a free | `makeSpeaker` is a function, called for every world |
| T8 operations beside the wire | 01a, 02c free | `kit.operations` holds them as `<object>.<name>`; fixtures in folders of that name |
| T9 a KPI by one file, with its own `--plant` | 07a free | `tools/kpi/ads-bindings/kad22.mjs` with `id`, `platforms: ['tiktok']`, `faults` |

**New on 25 December 2026, after TADRS01a** (Meta's 20 points and the review):

| Ask | Step | Form |
| --- | --- | --- |
| a failed answer names a wait and a field | 01f, 02d free | `{ ok: false, code, retryAfterMs?, field? }`; message and field compared too |
| whether an ad shows a video; the business's Pages and open requests | 01f free | optional `look.isVideo(adId)`, `look.clientPages(managerId): { granted, asked }`, as Meta built them |
| what an id names | 01f free; compared in 02c, 06b | optional `Heard.objectKinds`, 19 words, those TADS plans |
| extras with bare names (LinkedIn, Meta) | 01f, 02b free | the contract's name has the prefix; `withContractNames(speaker, names)`, and the same table as `names` of a `FixtureSource`; `raising.ts` writes full names itself |
| answers beside the fixtures (PROBES) | 02d free | `given`; an operation nobody probed is a finding of 02f |
| the four faults at every member, in errors too | 02f free | `blindSpots(subject)`, with `unread` and its reasons |
| whose an exchanged id is | 02c free, 06b and 07b not | one world with two tenants; in the check `speakerFor(fixture, foreign?)` |

**Changed since the first draft, beside T1:** a `kit.ts` hands over `entry` (the entry of `platforms/index.ts`) in place of `binding` and `isUsPlace` apart; a binding never registers itself; `asksForPlaces(change, effect)` reads no amounts or days any more and takes one of four words in place of true, false or null. Nothing else in the table changed its form. F5, F7, F8, F11 and T1 stay after the pause.

What stays in the bindings: their rules and lists, their look at TikTok's `shortPages` and `seen()`, Meta's `parts`, LinkedIn's table of codes, their own planted faults.

## Departures from the spec

`autobuild/SPEC.md` is unedited.

1. **No local copy of the wire's types** (S02). The types come from TADH's `transport/wire-types.ts`; a test that needs a real wire imports it by relative path. So nothing has to be turned into an import in S04 but what TADS's `wire.ts` replaces.
2. **`runWith(kit, world)`** in place of `(speaker, world)`: F1, T7.
3. **`readLive(value)`** without the wire's version, `mayRegister(live, { local })` without the environment: only `factsHold` needs the version, and `LOCAL_ENVS` lives in the file that loads the whole sign-in.
4. **`raising.ts`**: the spec gives no shape. Taken is the one TADL2 has built, `{ is, why }`; TADT2's plan says `{ kind, why }` and Meta's frozen list has bare words: both turn into this. `setStatus:paused` gives a word for one value.
5. **The wrapper of `nextStep`** (05b) is not in the spec; it comes from the decision of 25 December 2026.
6. **The entry of a binding** has three more members, `live`, `raising` and `isUsPlace`, and the optional `hardLimit`. An entry with `everPassed: false` is skipped outside a local environment and is no failure (Q41.2201 can be read otherwise).
7. **The live frame hears the finished request again** with the platform's speaker, for the second look at the closed list of refusals.
8. **Currencies are tested by behaviour**, not by comparing tables: every wire keeps its table under another name. One shared test function, run over the toy now and over every entry of the list from 05b on. That is the answer to "one shared test for all wires".
9. **Step kinds**: S04 is `integrate`, S15 and S16 are `harden`; the plan tool knows no `review`.
10. **S18 and S19 on Sonnet at medium** (the spec: S19 on Opus): `COORDINATION.md` section 13; so are the other steps of one package with named tests. 08b went back to Opus after the review.

## What does not fit the code in `main`

- `importers.test.ts` (TADH) lets only four files of the transport be imported from outside, and `pacing.ts` is not one: `ADS_APP_RATE` has to go through `index.ts`.
- `ads-rules.test.ts` wants `ADS_WRONG_ACCOUNT_RULE` to be the last rule: new rules stand before it.
- `fake.test.ts` compares all arguments of the fake: these expectations get the third one.
- `P/index.ts` needs `platformAvailable` and `managerOf` as values, which Q41.1508, 1 forbids "below `platforms/`"; Q41.2201 says "every folder below". The rule is built for the folders, with these two names free for the files directly in `P/`.
- The five wires write their fixtures in five forms, which Q41.1504 does not say: TADRS02b.
- None of the five wires in `main` has the whole repair of its currencies; 02e lists them and does not fail for it.
- Counting `ads_routes` "by the primary key" (Q41.2214) depends on TADS's index: 10 may add a partial one in 4196.

- **Dropped on 25 December 2026** (ruled by the chain session): that a cap called lower may leave while a fact about money is open. Q41.2208, 1 holds to the letter, every cap waits. *Since then TADS's rule of caps is open again: TADRS02g writes whatever is confirmed.*
  The reason: Meta gives `spend_cap` in the smallest unit (`2350`) and takes it in whole units (`100.00`), so a raise read as lower; Google reads and writes different fields; no other wire has a cap. The core asks one fact for each platform, `registerCapUnits` (TADS), which 05b fills with `moneyFactsHold`.
- **The kernel exports no `isLowering`.** Q41.1519, 4 and Q41.2208, 1 speak of "the kernel's `isLowering`"; in `main` it is a local value inside `judge` (`packages/ads/src/guard.ts`, line 1119) that needs the guard's whole input. So TADS has to say whether a change lowers; no step here works it out a second time.

## Interfaces the waiting steps need

To be asked of the chain session, each as a file and a commit. The order is that of their use; the last column says what could start when they are fixed, reviewed **and in this checkout by way of `main`**.

**TADS has planned names for nearly all of them** (`git show cd34e15db:autobuild/steps/TADS-contract.md`, sections 12, 13, 15; nothing is built): `ApplyFacts.{effect, foundPlaces, places, account, cap}`, `ApplyStep.{limitMinor, objectIds: { kind, id }[]}`, `AdsBinding.{capCounter, placeFound, countrySpend, billedUnitMinor}`, `markWrapped`, `bareOf`, `setAdsBindingForTests`, `setSendObserverForTests`, `spendEffect`, `effectOfChange`, `CLAIM_CHECKS` of `changes/checks.ts`,
`core/{steps,order-of-steps,refuse,apply}.ts`, `tools/kpi/ads-server-run.ts`. The briefs name them as planned; TADRS04 holds each against the code.

| From | Interface, by name | Needed by |
| --- | --- | --- |
| TADS | `advertising/binding.ts`: `AdsBinding`, `ApplyStep`, `StepDone`, `ApplyFacts`, `ApplyEnv`, `ErrorVerdict`, `registerAdsBinding`, `adsBinding` | 05b, 06b, 13 |
| TADS | `core/steps.ts`: `defaultStep`, `isRaising`, `assertOrder`; `refuse(code, field?)` with its error class | 05b |
| TADS | what `ApplyFacts` holds before the first step: `campaign.targeting.places`, `account.origin`; that the input of the create steps holds `targeting.places` | 05b (the rule of the United States) |
| TADS | **what a change does to spending**: `spendEffect`, `effectOfChange`, `facts.effect`; null for an end day between those of two ad groups | 09, 05b |
| TADS | the platform's stored answer for a place by its id (`ads_assets`: kind, key, label, platform id) as `nextStep` can read it, and that its label is what the wire answered, never the plan's | 05b (N3) |
| TADS | `changes/read-back.ts`: a step in doubt is found by its key and read back without calling its `build`; a `build` that throws a refusal ends the change with that code | 05b (N5) |
| TADS | `setAdsBindingForTests`; `registerAdsBinding` that throws `bare_binding`, `markWrapped`, `bareOf` | 06b, 05b (N4, N6) |
| TADS | `setSendObserverForTests`: what is in flight, with the step's `objectIds`; for a procedure without a change too | 06b |
| TADS | `capCounter`, `facts.cap`, `limitMinor` | 06b, 07c |
| TADS | `registerCapUnits(platform, { confirmed(): Promise<boolean> })` of `limits/cap-units.ts`, asked at each judgement; and the confirmed text of the cap rule, with what `effectOfChange` answers for a cap | 05b; 02g, 09 |
| TADS | `changes/claim.ts`: the list of checks that may only refuse: the type of a check, what it is given, what it answers (`waiting`, reason, `next_at`), and whether pauses, `endPlan` and the watchdog pass through it | 09 |
| TADS | `test/advertising/sim/`: `startSim`, `startWorld` (input, result, the set clock, fates, a second tenant, a person's change, lists without a marker, the spending of an account), and the simulated wires of Google and Meta | 06b, 06c, 07b |
| TADS | `core/clock.ts` (`adsNow` and its setter for tests); the names of the jobs (`advertising.apply`, `.pause`, `.read-structure`, `.figures`, `.sweep`) and how a test runs one | 06c, 08a |
| TADS | the procedures `advertising.accounts.{discover, connect, identity, disconnect}`, `advertising.stop`, `admin.advertising.tenant.stop`: input, answer, error codes; `accounts/connect.ts`: where the account is read, where its route is claimed | 06c, 11a |
| TADS | the table `platform.ads_routes` (columns, primary key, indexes, `released_at`, `kept_closed`, the kinds `account`, `page`, `form`) and `ads_route_put` | 10, 11a, 12b |
| TADS | `tools/kpi/ads-server.mjs` and its run file: what KAD2 and KAD3 export (a history, its invariants, the crash points); `tools/ads/platform-switch.mjs` | 07c, 08a |
| TADS | `registerNeeds`, `core/alarm.ts` (codes), `funds-port.ts` (`bookSpend`) with its test stand-in | 06c |
| TADM | `managed/settings.ts`: `settingSchemas` (the form of an entry), the reader inside a transaction, `managedSettings.set`; which setting says that a platform's hard limit is on | 11a, 05b (`hardLimit`) |
| TADM | `managed/create.ts`: the place under the locks before `ads_slot_take`; `managed/reasons.ts` (the ordered list); `managed/facts.ts`; `managed/choose-rules.ts` (passed over after 24 hours) | 11b |
| TADM | `managed/tasks.ts`: how a staff task without a tenant is put and ended | 11b |
| TADM | `managed/deposit-job.ts`: the one named place before money in is claimed | 09 |
| TADM | `test/advertising/managed/sim/`: `startManagerSim`; `registerManagedExtras`; `tools/kpi/ads-managed.mjs --only KAD17` | 06b, 11b |

**What could be pulled forward then:** 10 needs only `ads_routes`, and 05b only the first four rows of TADS and the setting's name of TADM. The rest hangs on running code (the simulated platforms, the claim, `create.ts`).

## Decided by default

- After TADRS01a: the names of extras have a prefix, and a small table does it for a speaker that was built without; `Heard` gets no `limit`, because no run needs it; `SpeakerKit` gets no `capCounter`, because it is the binding's.
- `isUsPlace` of a binding and TADS's `placeFound`, `foundPlaces[id].country` are two words about one place. Both stay; a contradiction refuses.
- No job and no schedule is added, so `defineJob`'s new form for unpaid accounts does not concern this track.
- What may not stand in a public repository: the reports of TADRS14 to 17 hold number, area, severity and who repairs; the rest stands outside, in the scratchpad's `private/<step id>.md`, where TADRS17 reads it. If the container is a new one, the track session puts the files back from its messages first.

- No step builds a screen or writes into `autobuild/UI_DEFERRED.md` (a correction of 25 December 2026): steps with something to show have `For the screens:` in their report, and TADRS18 gathers these lines for TADU1 and TADU2.
- 4197 stays free unless a finding of the reviews needs a migration.
- A platform's reading is `KAD26:<platform>`; the sample's readings are never recorded.
- `live.json` with an empty `money` is refused; a point id may hold a dot and is at most 80 characters.
- A managed change is asked for its places also when nobody knows whether the row is managed.
- The task `capacity_full` and its text are 11b's; a connection that waits puts it too.
- Tests outside the track that are red under load go to `autobuild/FINDINGS.md` with ids `TADR-<step>-<n>`; the two known files may come from `9bd16328a`.

## Asks of other tracks

Beside the spec's table: **TADS**: what 04 looks for, above all the found places in the steps' input and the campaign's places in `facts` before the first step. **TADM**: one named place before money in is claimed (TADMS19b), and a staff task without a tenant. **TADF2, TADT2, TADL2**: a file `kit.ts` beside their speaker. **TADG2, TADB2**: the same from their first step on; they need no check of their own.

## Warnings of `validate`, and what was tried

- 18 warnings, all of one kind: "protect names paths that do not exist now". Right: earlier steps create these frozen cases, and `ab.mjs` guards a path that is absent. No errors.
- `tadr-checks.mjs` was tried in this checkout and in a scratch clone with a stand-in for `pnpm`: a run beside another refused; `phases` and `tests` refused beside a full verify; a red run; code changed after a run, and during it; the same code committed (still counts); a run that was killed; a reading without its run, and without its row; a review without and with changed code; a frozen case changed by a reviewer (allowed) and by a
  builder (refused); an import that stands only in a text, and a real one. `needs` fails today, as it must. The commands of tools that do not exist yet could not be tried.
- **No fable tier for builds**: `ab.mjs` cannot do that and print Fable reviews at once; the first note of `plan.json` says what the session does.
- **A full `pnpm verify` took 2,726 s here** (exit 0; 2,489 test files, 106,177 tests), about twice the 1,150 to 1,400 s of other containers. TADK landed in the checkout while it ran and light commands ran beside it, so it is no clean reading. Two more, for TADRS01a, took 3,075 s and 2,834 s. At that speed the full runs of the 18 free steps take about 14 hours.
