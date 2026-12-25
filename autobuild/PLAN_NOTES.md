# TADR: notes on the plan

Written by the planning agent on 25 December 2026, for the track session and the chain session. **Base commit: `fccd63fb6`** (`main` with TADH, the five wires and, since that commit, TADK's kernel `@erp/ads`). Missing are TADS and TADM. Short paths as in `autobuild/steps/TADR-common.md`: `P/` = `packages/server/src/advertising/platforms/`,
`PS/` = `packages/server/test/advertising/platforms/shared/`, `CAP/`, `CT/` the two folders `capacity/`, `KB/` = `tools/kpi/ads-bindings/`.

## Shape

34 steps, 14 of them free. The spec's outline has 19.

| Spec | Here | Why |
| --- | --- | --- |
| S01 | 01a, 01b, 01c, 01d | the shared types first, because five tracks import them; then the cases in three parts of a step's size |
| S02 | 02a, 02b, 02c, 02d, 02e | pure pieces; one reader for five forms of fixtures; the check in two halves (heard, said); what every wire must hold about money |
| S03, S13 | 03, 13 | as in the spec |
| S05 | 05a [free], 05b | the rule of the United States as a pure file; the list, the start and the wrapper |
| S06 | 06a [free], 06b, 06c | the door's edit; the frame with the sample; the runner of the cases |
| S07, S08 | 07a [free], 07b, 07c, 08a, 08b | the tool's frame; KAD26 and 27; KAD28; KAD29 and 43; KAD30 and 31 |
| S11, S12 | 11a, 11b; 12a [free], 12b | the setting and connecting; managed accounts; `ads_pace_near`; the other alert with KAD48 |
| S04, S09, S10, S14 to S19 | same numbers | |

## Which steps are free, and why

Free means: it needs only what is in `main` on 25 December 2026 (TADH, TADK and the five wires) and types the spec quotes, it can be tested now, and it need not be written again later.

| Candidate | Judged |
| --- | --- |
| The fake's third argument (06a) | **Free.** `transport/{fake,page,index}.ts` are in `main`. The review on Fable stays where it is, TADRS15: one reading, over the state that will be merged and together with `connect.ts`; an unseen Opus reviews the step at once, and nothing uses the argument before TADRS06b. If the free half should be merged earlier, TADRS15 runs before that (notes of `plan.json`) |
| `capacity/defaults.ts` and the limit (02a) | **Free**, with the schema of the stored value. The key in TADM's `settingSchemas`, reading and logging are not (11a) |
| `ads_pace_near` (12a) | **Free**: it reads `platform.ads_pace` only. It needs `ADS_APP_RATE` outside the transport: one re-export in the door's `index.ts` (06a) and one in `packages/server/src/index.ts` (12a) |
| `live-file.ts` (02a) | **Free as a whole**, not only its pure halves: it never touches a file or a binding |
| The KPI tool's frame (07a) | **Free**: arguments, a KPI by one file, seeds, children with databases of their own, shrinking, planted faults, names of readings, proven by a small KPI of its own. No KPI of a binding is |
| The rule of the United States (05a) | **Free as a pure file**, see the proposal. The wrapper needs `AdsBinding`, `defaultStep` and `refuse` (05b) |
| The import rule for `P/` (01a), the reader of fixtures (02b), the money checks (02e) | **Free**, not in the list of candidates: they read text, the wires in `main`, and a toy |
| What TADK's landing frees (fccd63fb6) | **No further step, but stronger free ones.** The real `ChangeAction`, `PlanPlace` and `guardChanges` stand behind the cases of 01b to 01d and the rule of 05a: whatever the kernel lets pass under a stop is never asked and never waits. The pure half of the money rule, `P/facts-rule.ts`, comes into 02a. The histories of KAD1 (`packages/ads/test/kad1/`) are played by its own `pipeline.ts` inside the kernel; ours need TADS's tables and jobs, so 07b and 07c stay after the pause. `createSimPlatform` is wrapped by TADS's simulated platforms, which `connect.ts` needs |
| **Not free** | `platforms/index.ts` and its entry type (needs `AdsBinding`), `connect.ts` and the runner (TADS's simulated platforms), the claim's line, the deposit, `accounts.connect`, migration 4196 (it counts `ads_routes`), `ads_capacity_near` |

**Order and gates.** Steps run one after another in one checkout. After TADRS05a the run pauses until `origin/main` holds TADS and TADM. The gate is TADF2's arrangement: `skip_verify` everywhere, the builder runs the full `pnpm verify` alone and to its end (`start`, `wait`), and the gate reads its log and its record (`verified`). `quick` runs the three `--only` phases and one vitest process side by side: the
same checks in half the time (measured here: 89 s against 190 s).

## Proposal: the rule of the United States, held once (for the chain session, before TADRS05a)

1. The shared ground can hold the rule for all five bindings. TADRS05a builds one pure file, `platforms/managed-places.ts`: one constant (`MANAGED_PLACES`), the boxes of the 48 states, Alaska and Hawaii, and the widest radius as data (Google and Microsoft 100 km, Meta 80, TikTok and LinkedIn none).
2. Planned places: `country` exactly `US`; a radius only with its centre in a box and within the limit. An empty list, no plan, or a value nobody can read is refused.
3. Each binding keeps one thing: `isUsPlace(place)`, its platform's own word for a place by id. The entry of a binding cannot be written without it (a required member of its type).
4. The shared ground asks, not the binding: at the start it wraps `nextStep`. For a managed row it judges the plan's places before the binding's first step, and the found places in every step that names some. So no binding can forget the rule, and a connected account is never asked.
5. Never asked: pause, removal, an equal or lower budget, an equal, nearer or first end day. Asked: creating a campaign, an ad group or an ad, a start, a higher budget, a later end day, and any kind of change nobody knows.
6. The refusal is `place_not_allowed`; nothing is sent. Only the chain session lifts the rule, by one constant, once TADS holds the dated table of rates.
7. Accepted as coarse, as at TADF2: Toronto, Vancouver, Monterrey, Tijuana or Nassau pass as the centre of a circle; no fee is named there today.
8. TADF2's file can later be an import: its boxes, constant and question "does it raise" are the same; its reading of Meta's ids becomes `isUsPlace`. One difference: creating an ad is asked here (TADT2's stricter reading), not at TADF2.
9. Question: is it right that the shared ground wraps every binding, so that TADF2S08, TADT2S09 and TADL2 drop their own check? Without an answer it is built so.

**`us-only.ts` of TADF2.** It is not on `origin/claude/final-build-tadf2` at `4f7b1490a` (fetched 25 December 2026): there stands the brief of TADF2S04c only, which was read instead. If the file is built by now, TADRS05a's report compares it (`Replaces:`).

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
| F7 a cap is heard as one sum | 06b, not free | the cap is set to `moreMinor + spentMinor` as heard; nothing is added |
| F8 real spending without a cap | 06b, not free | every value of an account carries an extra member `spentMinor` |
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
| L9 outcome as well as class; a point id with a dot | 02d, 02a free | `errors: { operation, code, class, outcome }[]`, a 5xx read as `not_applied` is a finding; ids of `live.json` are `[A-Za-z][A-Za-z0-9_.]{0,79}` |
| T1 `hardLimit` | 05b, not free (the entry type needs TADS's `AdsBinding`) | optional `hardLimit?(): boolean` in the entry of `platforms/index.ts`; true in `bindingReadiness` only together with what staff set |
| T2 an answer as CSV, once in an archive | 02d free | `csvForm(text, own)` compares the names of the header; `formOf` of the platform unpacks |
| T3 dotted paths, a name for one fixture | 02c free | as L8 and F9 |
| T4 sent only as a whole value | 02c free | whole text or number, or a whole segment of a path or an id; and not when another fixture with another value has the same text there (LinkedIn's rule) |
| T5 requests that presume a state | 02c free | `speakerFor(fixture)` builds the speaker with the state of that fixture |
| T6 a declared pair of twins | 01a free | as L3 |
| T7 a new speaker for each world | 01a free | `makeSpeaker` is a function, called for every world |
| T8 operations beside the wire | 01a, 02c free | `kit.operations` holds them as `<object>.<name>`; fixtures in folders of that name |
| T9 a KPI by one file, with its own `--plant` | 07a free | `tools/kpi/ads-bindings/kad22.mjs` with `id`, `platforms: ['tiktok']`, `faults` |

What stays in the bindings: their rules and lists, their look at TikTok's `shortPages` and `seen()`, Meta's `parts`, LinkedIn's table of codes, their own planted faults.

## Departures from the spec

`autobuild/SPEC.md` is unedited.

1. **No local copy of the wire's types** (S02). The types come from TADH's `transport/wire-types.ts`; a test that needs a real wire imports it by relative path. So nothing has to be turned into an import in S04 but what TADS's `wire.ts` replaces.
2. **`runWith(kit, world)`** in place of `(speaker, world)`: F1, T7.
3. **`readLive(value)`** without the wire's version, `mayRegister(live, { local })` without the environment: only `factsHold` needs the version, and `LOCAL_ENVS` lives in the file that loads the whole sign-in.
4. **`raising.ts`**: the spec gives no shape. Taken is the one TADL2 has built, `{ is, why }`; TADT2's plan says `{ kind, why }` and Meta's frozen list has bare words: both turn into this. `setStatus:paused` gives a word for one value.
5. **The wrapper of `nextStep`** (05b) is not in the spec; it comes from the decision of 25 December 2026.
6. **The entry of a binding** has two more members, `live` and `isUsPlace`, and the optional `hardLimit`.
7. **The live frame hears the finished request again** with the platform's speaker, for the second look at the closed list of refusals.
8. **Currencies are tested by behaviour**, not by comparing tables: every wire keeps its table under another name. One shared test function, run over the toy now and over every entry of the list from 05b on. That is the answer to "one shared test for all wires".
9. **Step kinds**: S04 is `integrate`, S15 and S16 are `harden`; the plan tool knows no `review`.
10. **S18 and S19 on Sonnet at medium** (the spec: S19 on Opus): `COORDINATION.md` section 13; so are the other steps of one package with named tests.

## What does not fit the code in `main`

- `importers.test.ts` (TADH) lets only four files of the transport be imported from outside, and `pacing.ts` is not one: `ADS_APP_RATE` has to go through `index.ts`.
- `ads-rules.test.ts` wants `ADS_WRONG_ACCOUNT_RULE` to be the last rule: new rules stand before it.
- `fake.test.ts` compares all arguments of the fake: these expectations get the third one.
- `P/index.ts` needs `platformAvailable` and `managerOf` as values, which Q41.1508, 1 forbids "below `platforms/`"; Q41.2201 says "every folder below". The rule is built for the folders, with these two names free for the files directly in `P/`.
- The five wires write their fixtures in five forms, which Q41.1504 does not say: TADRS02b.
- None of the five wires in `main` has the whole repair of its currencies; 02e lists them and does not fail for it.
- Counting `ads_routes` "by the primary key" (Q41.2214) depends on TADS's index: 10 may add a partial one in 4196.

- **The kernel exports no `isLowering`.** Q41.1519, 4 and Q41.2208, 1 speak of "the kernel's `isLowering`"; in `main` it is a local value inside `judge` (`packages/ads/src/guard.ts`, line 1119) that needs the guard's whole input. So TADS has to say whether a change lowers; no step here works it out a second time.

## Interfaces the waiting steps need

To be asked of the chain session, each as a file and a commit. The order is that of their use; the last column says what could start when they are fixed, reviewed **and in this checkout by way of `main`**.

| From | Interface, by name | Needed by |
| --- | --- | --- |
| TADS | `advertising/binding.ts`: `AdsBinding`, `ApplyStep`, `StepDone`, `ApplyFacts`, `ApplyEnv`, `ErrorVerdict`, `registerAdsBinding`, `adsBinding` | 05b, 06b, 13 |
| TADS | `core/steps.ts`: `defaultStep`, `isRaising`, `assertOrder`; `refuse(code, field?)` with its error class | 05b |
| TADS | what `ApplyFacts` holds before the first step: `campaign.targeting.places`, `account.origin`; that the input of the create steps holds `targeting.places` | 05b (the rule of the United States) |
| TADS | the function that says **a change lowers**, with its signature | 09, 05b |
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

- 15 warnings, all of one kind: "protect names paths that do not exist now". Right: earlier steps create these frozen cases, and `ab.mjs` guards a path that is absent. No errors.
- Tried on 25 December 2026: every command of `tadr-checks.mjs`, also with a planted report, a planted file outside a step and code changed after a run. `needs` fails today, as it must. The commands of tools that do not exist yet (`ads-bindings.mjs`, `ads-server.mjs`, `ads-managed.mjs`) could not be tried.
- **A full `pnpm verify` took 2,726 s here** (exit 0; 2,489 test files, 106,177 tests), about twice the 1,150 to 1,400 s of other containers. TADK landed in the checkout while it ran and light commands ran beside it, so it is no clean reading of `fccd63fb6`. If it stays so, the full runs of the 14 free steps alone take about 10 hours. No step leaves it out; whether the free half may share runs is for the chain session.
