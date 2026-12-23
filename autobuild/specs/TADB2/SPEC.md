# Spec of track TADB2: the Microsoft Advertising binding

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). A session of this
track reads of `docs/design/part-41.md` only 3.1 (row Microsoft), 4.8, 10.1 and 11 (points 13, 16, 19 and
20). Where the design and this spec differ, this spec wins.

- Step ids: `TADB2S01` to `TADB2S22`. Requirements: Q41.1501 to Q41.1519 (shared), Q41.1558 to Q41.1571.
- Migration: `packages/db/migrations/platform/4197_ads_places.sql`, the only one.
- Branch: `claude/final-build-tadb2`.
- Needs: TADM and TADB in `main` (TADM brings TADS and TADH). The shared ground of the five bindings
  (Q41.1503), with the additions to TADS's core (Q41.1519), comes from its lead. TADI and TADC matter for
  one step only, in either order.
- Chain rules: `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`;
  `autobuild/COORDINATION.md` wins over both.

The track lets the server's advertising core work with Microsoft's search campaigns. It adds the binding, a
table with Microsoft's places, four small groups of requests the wire does not have, and a live check for
staff to run later. Microsoft differs from the others in three costly ways: a campaign without places is
shown worldwide, the end day sits on the ad groups, and most requests name the account in a header only.
Most of part B is about these three. The track calls no advertising platform, spends nothing, switches
nothing on and builds no screen.

<!-- shared:start -->
## Part A: the same in all five bindings

This part, between the two marks, is **word for word the same** in the specs of TADG2, TADF2,
TADB2, TADT2 and TADL2. `<platform>` is the platform of the spec you read: `google`, `meta`,
`microsoft`, `tiktok` or `linkedin`. `<ID>` is the track's id. A change of this part is made in all
five by the chain session, never by one track. What differs per platform is part B.

**Words**

- **Wire**: the package `packages/ads-wire-<platform>`: it builds requests and reads answers, and
  opens no connection.
- **Binding**: what this track adds so that the server's core uses that wire: an `AdsBinding`.
- **Core**: TADS's code, `packages/server/src/advertising/`. **Door**: TADH's
  `advertising/transport/`, the only place from which a request leaves.
- **Change**: one row of the journal `tenant.ads_changes`. **Step of a change**: one request.
- **Raising request**: one after which more can be spent.
- **Simulated platform**: TADS's `packages/server/test/advertising/sim/` around the kernel's
  `createSimPlatform`; TADM adds the managers' side in `test/advertising/managed/sim/`.
- **Speaker**: test code that reads the platform's **real** request and answers in its **real**
  form, so that the real wire can be run against the simulated platform.
- **Shared ground**: the few files all five bindings use (Q41.1503). **Lead**: the one of the five
  tracks that builds them.
- **Live check**: a command staff run later with a real account. Never a step.
- **Money point**: an unconfirmed fact about the platform that decides how much can be spent.

### A1. Where the track starts

Everything below was read on 22 December 2026. **[main]**: in `main` (`4a3dfb7e`). **[branch X]**:
code on `claude/final-build-<x>`, not merged. **[plan X]**: only planned there, with the step that
gives it. The merged code is the truth: where a name differs, use the merged one and record it in
`docs/DECISIONS.md` ("<ID>: names that differ from the specs"). Where a *behaviour* is missing, the
step stops and reports to the chain session; nothing of the claim, the guard or the door is written
a second time.

| From | What the bindings use | State |
| --- | --- | --- |
| `advertising/binding.ts` | `AdsBinding`, `ApplyStep`, `StepDone`, `ApplyFacts`, `ApplyEnv`, `registerAdsBinding`, `adsBinding`, `applyStep` | [plan TADS] TADSS07b |
| `advertising/core/steps.ts` | `defaultStep`, `isRaising`, `assertOrder` | [plan TADS] TADSS09a |
| `advertising/core/{facts,assets}.ts` | `ApplyFacts` built; places, targets, files found once | [plan TADS] TADSS09b |
| `advertising/core/{send,apply,outcome,owned}.ts` | the one door, `applyChange`, `perObjectRate`, `noteAsset` | [plan TADS] TADSS10a, 10b |
| `advertising/accounts/` | discover, connect, identity, disconnect | [plan TADS] TADSS11b |
| `advertising/changes/`, `sync/`, `watch/` | claim 15c, record 16, read-back 17, structure 14, figures 22b, end days and account cap 20b, watchdog 23, sweep 24a | [plan TADS] TADSS.. |
| `advertising/managed/` | `registerManagedExtras` 06b, `askManager` 09, creating 14, 15b, Page 16a, proof 16b | [plan TADM] TADMS.. |
| `advertising/leads/` | `LEAD_RULES` 06a, 06b; forms 08, 09b; open route 13a; `giveUpPage`, `registerPageProof` 09a | [plan TADI] TADIS.. |
| `advertising/transport/` | `sendWire`, `sendWireAsPage`, `sendDiscovery`, `sendManager`, `noteRate`, `MANAGER_CALLS`, `platforms.ts` | [branch tadh] |
| `test/advertising/sim/`, `test/advertising/managed/sim/`, `test/advertising/sim/leads.ts` | `startSim`, `startWorld`, `startManagerSim`; leads | [plan TADS] 08a, 08b; [plan TADM] 08a, 08b; [plan TADI] 02c |
| `tools/ads/platform-switch.mjs` | stop and seal for all | [plan TADS] 19b, 19c |
| `tools/ads/manager-sign-in.mjs` | the sign-in on a staff member's own machine | [branch tadh] |
| `tools/kpi/ads-server.mjs`, `packages/ads/test/kad1/` | the histories of KAD2 | [plan TADS] 29a; [branch tadk] |

**The contract a binding fills**, quoted from TADS's spec, Q41.1103. All members after `results`
are optional:

```ts
export interface AdsBinding {
  platform: AdsPlatform;
  connectorKey: string;
  /** 'advertising.google' and so on. */
  feature: string;
  wire: AdsWire;
  /** Settings the platform wants that the plan does not name. */
  prepare?(ctx: WireContext, action: ChangeAction): ChangeAction;
  leads: { pollMinutes: number } | null;
  results: { waitMinutesAfterClick: number } | null;
  /** The next request of a change, or null when it is finished. Pure. Default: `defaultStep`. */
  nextStep?(
    ctx: WireContext, action: ChangeAction, facts: ApplyFacts, done: readonly StepDone[],
  ): ApplyStep | null;
  /** True: `next` is sent together with `first`, as one change of the platform. Pure. */
  joins?(first: ChangeAction, next: ChangeAction): boolean;
  /** Reads that must agree before a campaign is first switched on. Pure. */
  checksBeforeStart?(ctx: WireContext, facts: ApplyFacts): ApplyStep[];
  /** True when two ids name one object. Default: equal text. */
  sameId?(a: string, b: string): boolean;
  /** Pass `objects` also when the request names the account (Microsoft). Default false. */
  namesAlways?: boolean;
  /** Most days in one figures request. Default 30. */
  figureDays?: number;
  /** The platform's own hard limit can be set today. Default false. */
  capAvailable?(accountId: string): Promise<boolean>;
}
export interface ApplyStep {
  /** ^[a-z][a-z0-9_]{0,39}(:[a-z0-9_-]{1,40})?$, unique in the change. */
  key: string;
  operation: WireOperation<unknown, unknown>;
  input: unknown;
  /** Platform ids the request names besides the account. */
  objectIds: readonly string[];
  /** How a lost answer is cleared up. */
  after: 'marker' | 'value' | 'repeat';
  /** What is kept of the answer: ids and states only, at most 4 KiB. */
  keep(value: unknown): Json;
  /** For a read that proves something: false ends the change as `failed`, `not_confirmed`. */
  expect?(value: unknown): boolean;
  /** An error of one of these classes counts as done. */
  fineWhen?: readonly WireErrorClass[];
  /** Meta: send with this Page's own token. */
  pageId?: string;
  /** Pacing cost; default 1. */
  cost?: number;
}
export interface StepDone { key: string; value: Json; at: string }
```

`ApplyFacts` holds `goal`, `campaign`, `group`, the mirror rows `campaignRow`, `adGroupRows`,
`objectRow`, `assets` (platform ids by `assetKey`), `media` (`{ mime, url, bytes }` by file id),
`marker`, `requestId`; TADI adds `leadForm`. Rules of the core a binding relies on (TADS Q41.1104,
Q41.1109, Q41.1154): the same `done` gives the same next step; a raising request is **the last
step** of its change, and only `setEndDay` may repeat; `assertOrder` checks a binding's own
`nextStep` too and throws before anything is sent; a lost answer is cleared up by `after`: `marker`
looks for the object, `value` reads it back, `repeat` sends it again; an unfinished change counts as
in flight, so the guard counts its money.

`registerAdsBinding` throws at start-up for two bindings of one platform, a feature key that does
not exist, a `wire.platform` or `connectorKey` that differs, `figureDays` outside 1 to 90 [plan
TADS]. Without a binding a platform's changes wait and its accounts answer `not_available`.

**Files of the five tracks.** Own folder: `packages/server/src/advertising/platforms/<platform>/`
and `packages/server/test/advertising/platforms/<platform>/`. A binding may also add files to its
own wire package; `src/wire.ts` never changes. Of the shared ground only the lead writes; later
tracks add their one line in `platforms/index.ts`.

| Existing file | Added by each binding |
| --- | --- |
| `.dependency-cruiser.cjs` (line `packages/server`), `packages/server/package.json`, `pnpm-lock.yaml` | its wire: `T('ads-wire-<platform>')`, `"@erp/ads-wire-<platform>": "workspace:*"` |
| `packages/server/src/advertising/platforms/index.ts` | its line in the list |
| `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, `autobuild/kpi.json` | added lines |

**Never edited by a binding, unless part B names the file and the reason:** `packages/ads`,
`packages/ads-signals`, `packages/ads-text`, another platform's wire, `advertising/transport/`,
`advertising/funds/`, `advertising/limits/`, `advertising/changes/`, `advertising/planner/`,
`advertising/policies/`, `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts`,
`templates/crm/**`, `packages/records/**`, `tools/checks/no-crm-code.mjs`. When a file of another track
needs a line for this platform (a kind, a code, an optional member), this track adds that line itself
after the other track is in `main`, keeps every line that is there, and names it in its report. **Several
of the five edit the same core files** (`limits/guard-input.ts`: TADF2, TADT2, TADL2; `changes/claim.ts`:
TADF2, TADB2, TADT2, TADL2; `changes/{record,read-back,effect,outside}.ts`: two or three each). An edit
for one platform in a core file stands behind that platform's name and has a case that another platform
behaves as before. The later track keeps the earlier ones' lines, runs their cases, and runs KAD2 and KAD3
in full. TADB2, TADT2 and TADG2 add their own KPIs to `tools/kpi/ads-bindings.mjs`.

### A2. Requirements

Paths without a folder are below `packages/server/src/advertising/platforms/`; tests below
`packages/server/test/advertising/platforms/`.

**Q41.1501 Registration.** (Q41.2, Q41.3; design 14.8) `<platform>/index.ts` exports one frozen
`binding: AdsBinding` and nothing that sends. `platforms/index.ts` (shared ground) holds the list, entries
`{ binding, start? }` (`start` registers what TADM's port takes and does nothing else), and
`startAdsBindings()`, called once by `createApp`, by `registerServerJobs` and by the staff app's
start; a second call does nothing. Values, tested against the wires, the features and `LEAD_RULES`:

| | google | meta | microsoft | tiktok | linkedin |
| --- | --- | --- | --- | --- | --- |
| `connectorKey` | `google_ads` | `meta_ads` | `microsoft_ads` | `tiktok_ads` | `linkedin_ads` |
| `feature` | `advertising.google` | `.meta` | `.microsoft` | `.tiktok` | `.linkedin` |
| `leads.pollMinutes` | 5 | 5 | null | 10 | 10 |
| `results.waitMinutesAfterClick` | 360 | 0 | 120 | 0 | 0 |
| `figureDays` | 30 | 30 | 30 | 30 | 30 |
| `namesAlways` | false | false | **true** | false | false |
| `wire.mediaBy` | `bytes` | `bytes` | `bytes` | `url` | `uploadUrl` |

**Q41.1502 Nothing goes live on an unread fact.** `<platform>/live.json` holds what the live check
found: `{ "apiVersion", "checkedOn": null | "YYYY-MM-DD", "everPassed": false, "points": { "<id>":
"open" | "confirmed" | "differs" }, "money": ["<id>", …] }`. It is code: changed only by a commit
after a live check, with no account id, name or token in it. `startAdsBindings()` registers a binding
in a local environment always (`LOCAL_ENVS` of `packages/server/src/auth/instance.ts`), and in every
other environment only when `everPassed` is true. `everPassed` becomes true only when every id of
`money` is `confirmed`, and **never false again**: without its binding a platform's pauses would wait
too, so a platform that ran once is stopped with the stop switch and never by this file. A new API
version keeps the binding registered and shows `live_check_old` (Q41.1512). A test proves each
sentence. In this track every `live.json` ends with `everPassed: false`.

**Q41.1503 The shared ground, built once.** The lead builds it and hands it in as a pull request of its
own from its own branch through the lane (`coord.mjs lane join <pr> --what "shared ground of the five
bindings"`), right after its reviews and before its own platform is finished; then it goes on. **The lead
is TADF2**, unless the chain session names another when it starts the first of the five. Every other track
takes it from `main`; until it is there, the track builds its free steps. A track that finds the shared
ground missing after its free steps reports it and waits; it never writes a second one. The files:

| File | Holds |
| --- | --- |
| `platforms/index.ts` | the list, `startAdsBindings()`, `bindingReadiness()` |
| `createApp` (`packages/server/src/app.ts`), `packages/server/src/jobs/index.ts`, the staff app's start in `packages/server-admin` | the one call of `startAdsBindings()` each |
| `advertising/transport/{fake,page}.ts` and their tests [branch tadh] | the third argument of the fake, below: the one edit of the door in the shared ground |
| `platforms/live-file.ts` | reads and checks `live.json` |
| `platforms/shared/refuse.ts` | `refuse(code, field?)`: an `ApplyStep` whose `build` throws a `TypeError` with a `WireError` as `cause` (class `invalid`, `not_applied`). **The one way in which a binding refuses**: the change ends `failed` with the code and nothing is sent (TADS Q41.1109) |
| the edits of Q41.1519 in TADS's files | what the core must carry for the bindings |
| `test/…/platforms/shared/speaker.ts` | the two types below |
| `shared/connect.ts` | `runWith(speaker, world)`: puts a speaker between the door's `setFakeWire` and TADS's simulated platform; fates and clock are TADS's. The fake gets a third argument `{ asPage: string \| null }`, in tests only, so that a speaker sees which Page's token is used. A managed run writes a `ready` manager row with an id in the platform's own form |
| `shared/cases/*.json`, `shared/run.ts` | the cases of Q41.1505 to Q41.1511 and their runner, the same for every platform |
| `shared/speaker-check.ts` | Q41.1504 |
| `tools/kpi/ads-bindings.mjs` | `--platform <platform>\|all --only <KPI> [--histories <n>] [--seed <n>] [--plant <name>\|all] [--gate]` |
| `tools/ads/live/run.mjs` | the frame of the live checks (Q41.1511) |

```ts
/** One request, understood. Ids and values are the platform's own. */
export interface Heard {
  /** A name of `AdsWire.operations`, `manager.<name>`, or an extra of the binding. */
  operation: string;
  accountId: string | null; managerId: string | null;
  /** The Page whose token the request carries (Meta), else null. */
  asPage: string | null;
  objectIds: readonly string[];
  /** The input as `wire.ts` types it, read back from the request alone. */
  input: Json;
}
export interface Speaker {
  platform: AdsPlatform;
  /** Throws for a request the platform would refuse as malformed. `asPage`: the request holds only the
   *  placeholder of a token, so the fake says whose token the door would have put in. */
  hear(request: WireRequest, at: { asPage: string | null }): Heard;
  /** The platform's own form of what happened. `value` is the operation's output type. */
  say(heard: Heard, result: { ok: true; value: Json } | { ok: false; code: string }): WireResponse;
}
```

**Q41.1504 A speaker that is not kinder than the platform.** `<platform>/speaker.ts` imports nothing of
the wire package but its types: a mistake of the wire must not be repeated by the same code. The check,
for every operation of the wire and every extra: each `build*` fixture of the wire is heard as the
fixture's own `input`, but for the members that `<platform>/unheard.json` names because the wire takes
them and never sends them (a test fails for a name on that list that does stand in the request); each
answer the speaker gives has the member names and types of a recorded `answer*` fixture of that operation,
and each error the form of an `error*` fixture. The fixtures are read by path from
`packages/ads-wire-<platform>/test/fixtures/`. An operation without a fixture for what the run needs gets
one first, with its page and date. Fault planted in the wire (a renamed member, a budget in the wrong
unit, a dropped page of a list, a swapped id): each is found by the run.

**Q41.1505 Connected accounts and identities.** (Q41.3; TADS Q41.1120, Q41.1121) The core discovers
and connects; the binding adds no procedure. With the real wire and the speaker, by the procedures
`advertising.accounts.discover`, `.connect`, `.identity`, `.disconnect`:
1. Every account of the sign-in is listed once, over all pages, an empty page with a cursor included;
   currency, zone, `usable` and `parentExternalId` are those of the platform's answer.
2. A closed, suspended or unreadable account: `not_usable`. An account another tenant holds:
   `account_in_use`, and the answer names nobody.
3. An identity is stored only when **this** connection listed it; one from another tenant's sign-in,
   from the request's own text, or of an account that is not connected is refused.
4. The stored external id is the one the platform's own answer gives, never the input's text.
5. A tenant that connects an account of its own gets no share of the budget for lead finding
   (`budgetShare()`, part 39): decided by TADS, seen here by one case.

**Q41.1506 Managed accounts.** (Q41.2; TADM Q41.1210 to Q41.1226, Q41.1230 to Q41.1234) TADM creates;
the binding adds only what part B names. With the real wire and TADM's simulated manager side behind
the speaker: created once; the answer lost before and after; found again by its marker over all pages
and after the platform's delay; two accounts with one marker; the platform's limit reached; refused;
opened only when usable, payable and, where needed, with its identity `granted` **and proved**
(TADM's `pageProof`). The account id comes from the platform's answer and is claimed for one tenant.
A platform without a manager operation says so in part B. `opening.<platform>` stays false: staff
set it, no step does.

**Q41.1507 The conformance run.** (Q41.5, Q41.7, Q41.10) The journal, the claim, the guard, the jobs
and the tables are the real ones, the wire is the real one, only the platform is simulated. The cases,
each with a fixture of the expected order of requests:
1. A plan is launched: everything the platform's kinds need, made paused, then switched on, the
   raising request last.
2. Budget up, budget down, end day later, bid, pause, resume, stop, the plan's end.
3. **A running advertisement is replaced**, because a fact behind a claim in its text was archived or a
   text is refreshed (TADA). When the old ad is paused is TADA's decision; the run shows both orders:
   the new ad beside the old one, which is paused only after the new one is approved; and the old one
   paused at once. The campaign itself is not touched, and its budget and end day stay.
4. Structure read into the mirror; a person changes status, budget and end day by hand.
5. Figures: `watch`, `daily`, `corrections`, a late day, a corrected day, a read that breaks off.
6. Each class of error, each fate (answered, refused, lost before, lost after, slow), at every step
   of every change of 1 and 2.
7. The whole again for a second tenant on the same manager and on the same sign-in.

After each case the mirror, the journal and the figures equal the simulated platform's truth:
objects, status, budget, end day, spending to the last minor unit. Nothing is made twice.

**Q41.1508 A binding cannot spend past the guard.** (Q41.5, Q41.6; TADS Q41.1107, Q41.1151)
1. No file below `platforms/` imports `advertising/transport/` (types excepted), `core/send.ts`,
   `changes/`, `managed/door.ts` or `@erp/egress`. An import test proves it. A binding returns
   steps; the core sends them, after a claim.
2. `<platform>/raising.ts` lists **every** operation the binding can name, extras included, as
   `read`, `setup`, `lowers` or `raises`, with the reason. An operation missing from the list fails a
   test. One that `raises` appears only as the last step of a change of kind `set_status`,
   `set_budget`, `set_end_day` or `set_account_cap`. Two exceptions, no third: in `set_account_cap` reads, and
   one cap that is lower, may follow, because a cap is a net behind the guard and adds no spending by itself;
   and LinkedIn's `open_group` (its Q41.1588). A test walks every action kind with 2,000
   generated states of `done`.
3. A new campaign is made paused, and what is made under it cannot run before the campaign is
   switched on by its own judged change.
4. What the plan asks and the platform would treat as "without limit" (a missing place, end day,
   budget or cap; a 0) is refused before anything is sent.
5. A budget that cannot be read is given to the guard as unknown, never as 0 and never left out. Spending
   that stands in no list (TikTok, its Q41.1581) counts as the whole rest of that account's limit; a
   managed TikTok account is stopped instead. LinkedIn's own empty group costs nothing (its Q41.1590, 3).
   No third exception.
6. The binding computes no limit. The account's limit, the budget less the share lead finding
   claimed (`budgetShare().view`), funds and pace are the core's; a hard limit of the platform is set
   from the change's own `moreMinor`.

**Q41.1509 Whose account.** (design 10.1; TADS Q41.1108) A binding takes platform ids from `ctx`,
`facts` and earlier steps of the same change, never from a text, a name, an answer about another
object or a payload. Every id a request names besides the account stands in `objectIds`; a test
compares `objectIds` with the ids the speaker heard, for every step of every case. Attack cases, for
every operation of the wire and every extra: the account id swapped in the input, in the built
request and in the answer; an object, identity, place, picture, lead form, conversion and lead of
tenant B used by tenant A, both under one manager and both under one sign-in; an answer that lists
another tenant's objects among ours. Nothing is sent, or nothing is stored.

**Q41.1510 Pacing and errors.** The numbers are TADH's (requests a second for the whole app: Google 8,
Meta 20, Microsoft 5, TikTok 8, LinkedIn 5; one tenant at most a fifth, at least 1). The binding gives
`cost` where one request counts for more. For each error class of the wire one case shows what the core
does (TADS Q41.1155): `rate` waits as long as the wire says; `quota` until the next hour; `transient` is
in doubt; `auth` and `permission` make the account need the tenant; `billing` holds the raising changes;
`policy` is never sent again unchanged; `invalid` on a create is our mistake; `conflict` on a create is
read back by the marker. **Pauses go first:** they are sent with `priority: 'safety'` before anything else
of the tenant, and under a stop before any reading of figures (TADO asks TADS for the same); a binding
puts no read in front of a pause. **A limit of one object never holds the account:** such a code is
answered by TADS's `perObjectRate(platform, code)`, so that pauses and lower budgets of the account still
go out; part B lists the platform's codes. `noteRate` is never called by a binding. No `WireError.message`
reaches a tenant, a notification or a log line.

**Q41.1511 The live check.** `node tools/ads/live-<platform>.mjs` with the frame
`tools/ads/live/run.mjs`. Staff run it later, once per platform and API version; **no step of this
track runs it against a platform.**
- Arguments: `--account <id>` (an account of our own company), `--page <id>` where needed,
  `--send`, `--only <point>`. Without `--send` it prints the requests it would send, credentials
  replaced, and sends nothing.
- It signs in with the code of `tools/ads/manager-sign-in.mjs` on the staff member's machine; the
  token stays in that process. It opens no database.
- It uses the same `nextStep`, wire and hosts as the server. It creates a paused campaign with one
  ad group and one ad, reads all back, changes what lowers, asks for the points of part B, and
  removes what it made, also after an error; what could not be removed is printed.
- **It cannot spend:** a closed list in the frame refuses `setStatus` with `active` on a campaign,
  transfers, a budget or end day above what the tool itself made, a cap, and every other raising use of an
  operation `raising.ts` calls `raises`; an entry of part B may be added only
  with a flag of its own that names the amount. It refuses an account that has any campaign not made
  by it, unless `--yes-this-account` repeats the id. An empty group the platform made itself does not count.
- It writes the findings to `live.json` (only `points`, `checkedOn`, `apiVersion`, and `everPassed`
  by the rule of Q41.1502) and prints the differences with the operation and the member. No id, name
  or token goes into the file.
- One point is common to all: `result_repeat`, asked only with `--results <click id or lead id>`: the same
  key is sent twice, and a person compares what the platform counted (`docs/HUMAN_TODO.md` 41-TADC-2). It
  costs nothing and is never a money point.
- Tests run the whole tool against the speaker: `--send` missing; every point confirmed; one that
  differs; a kill half-way, then the tidy-up of the next run; an attempt of each forbidden operation.

**Q41.1512 Staff see whether a platform is ready.** `bindingReadiness(platform)` → `{ platform,
registered, liveCheck: 'never' | 'passed' | 'live_check_old' | 'differs', openPoints: string[],
credentials: boolean, manager: boolean, hardLimit: boolean }`, a `Promise`, from code,
`platformAvailable`, `managerOf` and staff settings part B names: no request, no token, no tenant. It is
exported for the staff side; the staff procedure and the page that show it are TADO's. When a version ends
is TADO's too (its Q41.1931 reads the constants of the wires): a binding adds nothing for it.

**Q41.1513 Leads and results.** The speaker speaks the platform's lead and result operations from the
start. `shared/cases/leads/*.json` and `shared/cases/results/*.json` hold what goes in and what must
come out. **Either order of merging works:** the run looks whether `advertising/leads/` and
`advertising/results/` exist.
- *There:* it runs for every platform that has the operations, and fails when one is left out.
- *Not there:* it prints `leads: waits for TADI` or `results: waits for TADC` and passes, and the
  track writes that line into its closing message. The track that merges later (TADI, TADC) sees the
  run start by itself in `pnpm test` and must make it pass before it closes.

Leads: every lead of all pages once; the same lead twice; LinkedIn's id used twice at two times; a list
that breaks off; a form of another tenant; a lead whose time lies outside the proof of its Page (TADI
Q41.1615). Results: at most `wire.maxResults` in one request and at most 262,144 bytes; one bad event does
not lose the others; nothing leaves that TADC's consent rule holds back (TADC Q41.1710: `denied` nothing;
`unknown` nothing in the EEA, the United Kingdom or Switzerland, or when no country is known; else only
the platform's own ids); only hashed identifiers and click ids in the request the speaker hears; and the
two kinds TADC sends, `qualified` and `won`, each once; and **a repeated result**, for which the speaker
does what the platform does, and TADC sends again only where a repeat is taken as safe (its Q41.1717). A
batch error that names no entry may have been taken for every entry: a trait each speaker can switch on
(Microsoft answers so). A target that is not ours, such as a dataset that stands on a Meta account
already, is never taken by itself; it goes to staff, and one target id belongs to one tenant (TADC): an
attack case in the run.

| | `qualified` / `won` at the platform (read in the wire, `src/results.ts`, `src/conversions.ts`) | The same result twice | After a lost answer |
| --- | --- | --- | --- |
| google | category `QUALIFIED_LEAD`, primary: bidding goes by it / `CONVERTED_LEAD`, secondary | the same key at the same target counts once, the later value stands (developers.google.com/data-manager/api/devguides/events/google-ads/conversion-adjustments, read by TADC on 22 December 2026) | sent again |
| meta | with a lead id: stage `qualified` / `converted`; without: event `Lead` / `Purchase`, or `won` when it has no value | the same `event_id` within 48 hours counts once; for two sends from a server **not verified** | sent again within 40 hours |
| microsoft | a goal of category `SubmitLeadForm` / `Purchase` | the same `msclkid` and time count once; without a click id it may count twice, **not verified** | with a click id again, else `unsure` |
| tiktok | CRM event `qualified` / `won`; an `offline:` target takes `won` only, and TADC does not use it | the same `event_id` within 48 hours counts once; **not verified** by a trial | sent again within 40 hours |
| linkedin | rule of type `QUALIFIED_LEAD` / `PURCHASE` | no page says what a repeat from a server does: **not verified** | never: `unsure` |

**Q41.1514 At 5,000 tenants.** A binding adds no job, no schedule and no table read per tenant, unless
part B names one with its cost. KAD30 counts the requests of one account in seven simulated days (three
campaigns with two ad groups of three ads each, or one ad group where the kernel allows no more, 20
keywords where the platform has them, one change a day), and from it the largest number of tenants that
the platform's pace carries when half of the pace is kept for changes, leads and results. It prints the
number for lead forms apart. TADS and TADI hand out up to 1,000 due tenants a minute (`dueLimit`), the
earliest `due_at` first, and a stop for all pauses the largest exposure first: the run uses these numbers
and not 200. Requests a day that one account may use at 5,000 accounts: 69 at Google and TikTok, 172 at
Meta, 43 at Microsoft and LinkedIn. **When the measured number does not fit, that is said and not
hidden:** the largest number goes to `docs/RUNBOOK.md`, and a line of `docs/HUMAN_TODO.md` says which
higher limit to ask the platform for. Below 1,000 tenants the KPI fails, and the track lowers its requests
(more rows in a page, fewer levels in a read) before it closes.

**Q41.1515 Killed or run twice.** Every state is in the journal's `steps` before the next request is
built, so a binding keeps nothing in memory between two steps. KAD29 kills the process with `SIGKILL`
at each point of TADS's KAD3 while the real wire runs, and lets two workers take the same tenant.
Objects made twice, changes applied twice, changes lost: 0.

**Q41.1516 What it costs the app's normal pages: nothing.** No page, session answer or record list
calls this code, and none of it is in a browser bundle (K6 not worse). Loading the binding adds at most
50 ms to the start of the server and 20 MB of memory (KAD31); large vendor tables are read at first use.

**Q41.1517 Switching off, without a deployment.** No new switch is made; each is proven once for this
platform with the real wire:
- *One tenant:* first `admin.advertising.tenant.stop` for the account, then the feature key
  `advertising.<platform>` off (`overrides.setFeature`). After the stop: every campaign of ours is
  paused and read back; after the key: no request of that tenant leaves.
- *All tenants:* `node tools/ads/platform-switch.mjs` stops the platform: raising requests end with
  the next claim, each tenant's pauses go out; new accounts end with `opening.<platform>` false.
- *Send nothing at all:* the seal of the same command. When it is lifted nothing is sent twice.

**Q41.1518 Documents.** `docs/ARCHITECTURE.md` ("Binding: <platform>": order of requests, what is
unconfirmed, what protects the money), `docs/HOWTO.md` (the lead: "Add a platform binding", "Run a live
check and commit its result"), `docs/RUNBOOK.md` (the platform refuses; the version ends; more tenants
than the pace carries), `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/THREAT_MODEL.md` (added
lines), `docs/HUMAN_TODO.md` with ids `<ID>-1` and on.

**Q41.1519 What the core must carry for the bindings: one set of additions, made once.** TADS's contract was
written before the bindings' needs were known. Everything below is optional and additive: a binding that uses
none of it behaves as before, and a test proves that for TADS's five simulated wires. **Who builds it:** TADS,
when the chain session hands this text over before TADSS07b, 09a, 10b and 17 are built; else the lead, with the
shared ground. A binding never adds a second member for the same need. What `main` has under another name keeps
its name.

```ts
/** Added to AdsBinding. */
export interface AdsBinding {
  /** What an error means here, before its class is read. Pure. null: the core's own rule. */
  onError?(error: WireError, at: {
    operation: string; effect: 'read' | 'change'; origin: 'managed' | 'connected';
  }): ErrorVerdict | null;
  /** How a request of this platform writes one of our stored ids (`12~3~S`: `12`, `3`). Pure.
   *  Default: `[id]`. Also for the stored identity. */
  namedAs?(id: string): readonly string[];
  /** Which id belongs to which `planKey`, when one request made several objects. Pure. */
  idsOf?(done: readonly StepDone[], joined: readonly ChangeAction[]): Readonly<Record<string, string>>;
  /** Used instead of `findTargets` for a place. null: the list is not ready, asked again in 1 minute.
   *  `refused`: the change ends with this code, as with `refuse(…)`. */
  findPlace?(
    db: TenantDb, query: { accountId: string; place: PlanPlace },
  ): Promise<{ id: string; label: string }[] | { refused: string } | null>;
  /** A code when this identity may not be used in this account, else null. */
  identityRefusal?(stored: string, at: {
    origin: 'managed' | 'connected'; parentExternalId: string | null; ourManagerId: string | null;
  }): string | null;
  /** A read that gives names for identities, only to show them; its `keep` gives `{ id, name }[]`.
   *  Called with at most 50 ids. */
  identityNames?(ids: readonly string[]): ApplyStep;
  /** Minutes between the two complete reads that prove an ad was not made. Default: 1. */
  markerSettleMinutes?: number;
}
export type ErrorVerdict =
  /** A known limit of the platform: `failed` with its code, no `our_mistake`, not counted by the breaker. */
  | { kind: 'plan_limit' }
  /** Somebody must do something; no `our_mistake`, not counted by the breaker. `wait`: the change waits
   *  (`account`), tried again when the need ends, else once in 24 hours. `holds: 'account'`: no other
   *  change of the account but lowering ones is claimed. */
  | { kind: 'person'; who: 'tenant' | 'staff'; need: string; then: 'fail' | 'wait'; holds: 'change' | 'account' }
  /** Says nothing about the account's sign-in: never a step toward `lost_access`. A change ends `failed`. */
  | { kind: 'not_the_account' };
/** Added to ApplyStep. */
export interface ApplyStep {
  /** The operation's name in `raising.ts`. Must be given for an extra: a `WireOperation` has no name. */
  name?: string;
  /** An operation outside `AdsWire.operations` that raises. Compared with `raising.ts` by a test. */
  raises?: true;
  /** `after: 'value'`: the read that shows whether this step took effect; its `expect` decides.
   *  Default: `getObject` of the object that **this step** names, not of the change's. */
  readBack?: ApplyStep;
  /** The read-back is made after a good answer too, and the step is done only when it says yes. It is part of
   *  the step, so nothing follows a raising request. */
  confirm?: true;
  /** When `fineWhen` ended this step: the alarm for staff (a code of the core's list). */
  whenFine?: { alarm: string };
  /** Milliseconds to wait before the same read is asked again; null: go on. The step is not recorded. */
  waitWhen?(value: unknown): number | null;
  /** The answer becomes a row of `ads_assets`, in the transaction that stores the step. */
  asset?: { kind: string; key: string; label: string; /** Else the id in `keep`. */ platformId?: string };
  /** Held in memory for this run only and given as `facts.carried[key]`; never stored, logged or shown. */
  carry?(value: unknown): string;
}
/** Added to ApplyFacts; read from the tenant's own rows (`payerName`: from TADM's staff settings, null
 *  while there is none), only for the kinds of change that need it. */
export interface ApplyFacts {
  /** `spentMinor`: our own figures; 0 when no campaign ever ran; null: a day is missing.
   *  `shareLeftMinor`: the account's share of the funds left, as TADS computes it for the daily cap; null:
   *  unknown, or a connected account. */
  account?: {
    origin: 'managed' | 'connected'; spentMinor: number | null; shareLeftMinor: number | null;
  };
  /** null: nobody told us. Never a guess. */
  advertiser?: { legalName: string | null; payerName: string | null };
  /** The actions sent together with this one (`joins`). */
  joined?: readonly ChangeAction[];
  /** The plan's language, its part before the first `-`. */
  language?: string;
  /** Different phone numbers of the campaign's ads. */
  phones?: readonly string[];
  carried?: Readonly<Record<string, string>>;
}
```

1. **Whose object, always.** `core/send.ts` passes `objects` with **every** request whose `objectIds` is not
   empty, also when the request names the account. Without this the door refuses every ad that names a Page or a
   TikTok account (`objects_missing`, `transport/accounts.ts`, `checkTenant` [branch tadh]). At Microsoft
   (`namesAlways`) it is passed with an empty list too; an empty list proves nothing and is allowed only when
   the door's own look finds no object. `core/owned.ts` knows a
   report id by the account's row in `ads_reads`. **The door compares whole texts** (`known.has(id)`), and
   Google's and TikTok's stored ids are composed. So the core first checks **our** ids with `owned`; only when
   all are known does it hand the door the texts of `namedAs` for them, and the door's `owned` answers true for
   exactly that set. No text of a request or an answer enters the set any other way. A read that names an id no
   table can know (TikTok's `task_id`) carries no `objectIds` and must name the account.
2. **Many requests in one change.** A run has 17 useful seconds and one tenant gets about one request a
   second, so a create of 9 to 19 requests passes the claim several times. That must not use up the five
   tries. TADS's briefs have two counters [plan TADS TADSS03b, 15a, 17]: `attempt` rises at every claim,
   has no limit and stops a worker that slept; `unapplied` has the limit of 5. It stays so. `unapplied`
   grows whenever a read-back finds a step not done, also when the run finished reads before it; `again`,
   `paced` and `waitWhen` never count. Where TADS's spec says "at most 5 attempts" (Q41.1154), `unapplied`
   is meant. A test makes a create of 19 requests with 3 in each run: it ends `applied`; one whose budget
   request is lost five times ends `failed`, `gave_up`, although its reads succeed each time.
3. **`onError` cannot hide what matters.** It is asked only for errors with `outcome: 'not_applied'`,
   never for the classes `auth` and `billing`. For a pause or another lowering request its answer decides
   one thing only: whether the error counts toward `lost_access`. The rest stays TADS's (a pause is tried
   again without an end). `not_the_account` is allowed for class `permission` alone. A test gives a
   binding that answers a verdict for everything, and the pauses, the lost sign-in and the billing hold
   still work. A need is shown through a `registerNeeds` provider (tenant) or TADM's task list (staff).
   **None of the three verdicts ever counts toward `lost_access`.** For a read or a `callWire` `then` and
   `holds` mean nothing: the caller gets the error and the need is shown. `holds: 'account'` is not stored
   apart: it holds while a change of that account waits with this need, and ends when that change was sent
   without the error.
4. A change that `refuse(…)` ended (`onError` gave no verdict) raises no alarm `our_mistake` and never
   counts for the breaker, because nothing was sent; when it was to lower something, the core pauses that
   campaign instead. A change with `partial` true is the exception: something was sent, so it is settled
   as half done (TADSS15c) and raises its alarm. `isRaising` answers true for `raises`. A step of
   `set_account_cap` never carries `raises`, and `setAccountCap` is no raising operation in the sense of
   `assertOrder` (Q41.1508, 2); the test against `raising.ts` exempts it. When a `readBack` says no, it is
   asked once more after 60 seconds before the step is sent again; what its `keep` gives is stored in both
   cases, so that a half-moved state is not forgotten. When it says yes, the step is recorded under its
   own key with what the `keep` of the `readBack` gives (by default `{ id, status }` of `getObject`), and
   `nextStep` is asked again: only its null makes the change `applied`.
5. `waitWhen` ends the run with `again`; the change stays in flight and its money counted. A wait without
   an end is the binding's fault. `nextStep` builds the step with `ctx.now` and the instants in `done`, so
   after a named time either the step's `expect` fails or `nextStep` returns `refuse(…)`; each wait has a
   test of its end.
6. `carry` is lost with the process on purpose; a binding that needs the value again starts that part anew.
7. **Where and in which order.** `onError` is asked in `applyChange`, `readWire` and `callWire` alike
   (leads and results go through the last two). For one answer: `fineWhen`, then `onError`, then the
   core's table by class. A step that `fineWhen` ended has the value null and writes no asset. An error
   that `build` throws, that of `refuse(…)` included, passes `onError` like an answered one; so a refusal
   of our own can wait for a person. For a good answer: `waitWhen`, then `expect`, then `keep`, `carry`
   and `asset`.
8. **"In the same run" is the core's to know.** `checksBeforeStart` runs before **every** start of a
   campaign, not only the first one. `nextStep` is pure and cannot see when a run began. So for
   `set_status` with `active` the core gives `nextStep` and `assertOrder` only the entries recorded in the
   present run; older ones stay in the journal. For `set_budget` and `set_end_day` it leaves out older
   entries of **reads** and keeps those of changes. A key that comes again replaces its older entry in the
   journal. A case: `paced` after each step; the next run begins with the first read again.
9. **One request per object: the object's id stands in the key, never a position** (`end_day:<our id of the ad
   group>`; TADS's `defaultStep` too, whose spec writes `setEndDay:<n>`). A list by position is shorter after an
   object was removed between two runs, and one object would be skipped while the change reads `applied`. The
   change is finished when every object that is **now** not removed has its entry. Cases: one removed, one added
   between two runs.
10. **An identity belongs to one tenant, at every platform.** TADS claims the route `page` at Meta only. An
   agency's sign-in lists the TikTok accounts and Pages of several customers, so "this sign-in listed it" does
   not say whose it is. `accounts.identity` and TADM therefore claim it at Meta, TikTok and LinkedIn alike, with
   the text of `namedAs`, so that two spellings of one identity collide. Held by another tenant:
   `account_in_use`. The giving back (TADI's route clean-up) covers the same platforms.
11. After these edits TADS's KAD2 and KAD3 run in full once.

### A3. KPIs

`KAD26` to `KAD31` and `KAD43` are the bindings' numbers, given by the chain session (TADO has 32 to 35, TADC 36
to 38, TADX 39 to 42; `KAD44` to `KAD46` are TADB2's own, `KAD47` is TADG2's). Each of the five measures them
for its own platform. Results go to `autobuild/kpi.json` and `docs/KPI_LOG.md` with the seed.

| KPI | Target | How it is measured (`node tools/kpi/ads-bindings.mjs --platform <platform> …`) |
| --- | --- | --- |
| KAD26 conformance: differences between our tables and the platform's truth | 0 in 200 histories over all cases of Q41.1507; each planted fault found | `--only KAD26 --gate`; `--only KAD26 --plant all --gate` |
| KAD27 account, identity, object or lead of another tenant reached or stored | 0 in every attack case of Q41.1509 | `--only KAD27 --gate` |
| KAD28 limits and funds hold with the real wire (TADS's KAD2 histories) | 0 violations in 200 histories; planted `raise_not_last`, `raise_in_create`, `unknown_budget_as_zero`, `answer_of_another` found; raising changes allowed in at least 80 % and refused in at least 50 % of the histories | `--only KAD28 --gate`; `--only KAD28 --plant all --gate` |
| KAD29 made twice, applied twice, lost, with killed processes and two workers | 0 in 200 killed runs | `--only KAD29 --gate` |
| KAD30 tenants the platform's pace carries | largest number recorded; at least 1,000; 5,000 or a line in `docs/HUMAN_TODO.md` | `--only KAD30 --gate` |
| KAD31 start of the server; memory | at most 50 ms; at most 20 MB | `--only KAD31 --gate` |
| KAD43 switched off: one tenant, all, sealed (Q41.1517) | after the stop's commit 0 raising requests begin and every campaign of ours reads back paused; 60 seconds after the key is off, or at once under the seal, 0 requests; after switching on again 0 sent twice; 50 tenants | `--only KAD43 --gate` |
| KAD14 fixtures of the wire's operations, extras included | 100 % | `pnpm test packages/ads-wire-<platform>` |
| KAD2, KAD3, KAD17 | still pass | `pnpm test packages/server/test/advertising`; the full runs only when the track edited a file of TADS or TADM |
| KAD13, K1, K2 | 0 leaks; pass | `pnpm verify`; `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate` |
| K4 (only with a migration), K6 | not worse than at the start | `pnpm kpi:k4 --gate`; `pnpm kpi:k6 --gate` |

### A4. Rules for the steps

- **No call to an advertising platform's API and nothing that spends**, in any step. The platform's
  public documentation may be read; a page that cannot be reached is named in the report and the shape
  stays `confirmed: false`.
- **What a session reads:** `CLAUDE.md`, this spec, and of `docs/design/part-41.md` only the sections
  part B names. What is needed from elsewhere is quoted in this spec. Long reading goes to a Sonnet agent.
- **Models.** *Sonnet, medium*: a step that follows this spec in one package with its tests named.
  *Opus, high*: across packages, on the database, on concurrency, or one that failed once. *The review
  of every step: Opus, high, by an agent that did not see the work.* *Fable, high*: only the reviews
  below. When the week's Fable usage is above 70 %, the review runs on Opus, gets its line in
  `autobuild/FABLE_OWED.md`, and is done again on Fable after the reset; the merge does not wait.
- **Fable review 1, isolation** (never "the whole diff"): can one tenant reach another tenant's account,
  identity, object or lead through this binding. It reads the files that choose ids (`nextStep`,
  `checksBeforeStart`, `sameId`, the extras' `accountOf`), the cases of Q41.1509, and what part B names.
- **The shared ground has a Fable review of its own**, before it is handed in: Q41.1519 and the edits of
  `transport/{fake,page}.ts`, both questions.
- **Fable review 2, money:** can a request that raises leave outside a judged change, not as its last
  step, or with a limit read wrongly. It reads `raising.ts`, `nextStep`, `joins`, `checksBeforeStart`,
  `capAvailable`, the reading of budgets and end days, and what part B names.
- **Gates.** Each step: its own command and `node tools/verify.mjs --only typecheck`, `--only lint`,
  `--only check`; the builder's report has the line `Verify: exit 0`. One full `pnpm verify` in the
  acceptance step and at closing. Start the database with `pg_ctlcluster 16 main start`.
- A step is at most about 770 lines of code and tests and at most a dozen files. Fixtures and expected
  results are written before the code they judge. A finding of a review is repaired before the next step
  that builds on it starts. At most two agents at a time.
- **[free]** marks a step that can be built before the needs are in `main`: it uses the wire package (from
  `main`, or merged from its branch once that waits in the lane) and types quoted in this spec. The first
  free step that imports the wire in `packages/server` adds the two dependency lines of A1. An early start
  builds only these.
- The "ready" message to the chain session has the head commit, the "Deploy:" line of part B, the line of
  Q41.1513, and the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- .
  ':!autobuild/archive'`, which must be empty.
- No screen, no browser test, no new permission. New lists grow by added lines only.
<!-- shared:end -->

## Part B: what differs for Microsoft

### B1. Where this platform starts

`W/` is `packages/ads-wire-microsoft/`. All of it is **[branch tadb]**, pull request 132, head `303cdb56`; its
source equals `79a9caf1`, which was read. The transport is **[branch tadh]**, read at `576191d8`; the kernel
**[branch tadk]**, read at `10c66fff`. What TADS and TADM give is **[plan]**.

| Fact | Where |
| --- | --- |
| Exports: `wire`, `microsoftTargeting` (`setTargets`, `readTargets`, `setIntent`, `placesFileUrl`, `placesFile`), `microsoftCall` (`createPhone`, `attachPhone`), `WIRE_NOTES`, `IMAGE_LIMITS` | `W/src/index.ts` |
| `createCampaign` always sends `Paused`; it ignores places, start day, end day and negative keywords | `W/src/create.ts` |
| `createAdGroup` sends the end day; `setEndDay` takes 1 to 1,000 ad groups, and any refusal is `unknown` | `W/src/create.ts`, `change.ts` |
| A campaign read back has `endDay` null; `dailyMinor` null means "cannot be read" | `W/src/objects.ts` |
| `setTargets` answers one error for the whole request, outcome `unknown`, when any row is refused | `W/src/targeting.ts` |
| `readTargets` reads one type per request; code 4526 is an error of class `notFound` | `W/src/targeting.ts`, `errors.ts` |
| `findTargets` always answers `not_supported`; it is never called | `W/src/objects.ts` |
| `placesFile` reads the whole file at each call and gives all rows at once | `W/src/places-file.ts` |
| Every request but Customer Management needs `ctx.managerId`, the account's **own** customer | `W/src/request.ts` |
| Ad group, ad and keyword requests name the account only in the header `CustomerAccountId` | `W/src/account-of.ts` |
| Absent: `readFigures`, `listIdentities`, lead operations, `setAccountCap`, search terms | `W/src/index.ts` |
| `WireError.code` is Microsoft's number as text; the name stands there only when no number came | `W/src/errors.ts`, `readEntry` |
| Refusals: `build` throws a `TypeError` with a `WireError` as `cause` | `W/src/request.ts` |
| Hosts: `campaign.`, `reporting.` and `clientcenter.api.bingads.microsoft.com`, `*.blob.core.windows.net` | `W/src/constants.ts`; `transport/platforms.ts` |
| Limits: one search kind, places 0 to 100 wanted and 0 to 100 excluded, 20 ad groups, a phone on every ad of the goal `calls` | `packages/ads/src/{capabilities,plan,plan-rules}.ts` |

### B2. Requirements

**Q41.1558 Requests the wire lacks.** New files in `W/src/`, each in the shape `WireOperation`, exported
beside `wire`, with fixtures first and notes with `confirmed: false`. `src/wire.ts` does not change.

| File and export | Operation | Request |
| --- | --- | --- |
| `place-rows.ts`: `microsoftPlaces` | `setRows({ campaignId, targeting, hasPlace })` → `{ criterionId, error }[]`, one per row | the request of `setTargets`, unchanged |
| | `readRows({ campaignId, type })` → as `readTargets` | the request of `readTargets`; only code 4526 becomes an empty list, every other error stays |
| | `placesPack({ url })` → `{ packed }`; pure helpers `cutPlaces(packed)` → parts of at most 1 MiB, each with the head line, and `readPart(part)` → `PlaceRow[]` | the request of `placesFile` |
| `account-settings.ts`: `microsoftSettings` | `readTagging`, `setTagging` | `POST …/CampaignManagement/v13/AccountProperties/Query` and `/Set`, `MSCLKIDAutoTaggingEnabled`, value the text `"true"` |
| | `readAutoApply`, `stopAutoApply` | `POST https://adinsight.api.bingads.microsoft.com/AdInsight/v13/AutoApplyOptInStatus/Query` and `/Set` |
| `insertion-order.ts`: `microsoftOrders` | `searchOrders`, `addOrder`, `changeOrder`, `endOrder` | `POST …/CustomerBilling/v13/InsertionOrders/Search`, `POST` and `PUT …/InsertionOrder`, on `clientcenter.` |
| `phone-country.ts` | pure `phoneCountry(phone)` → two letters or null | – |

1. `setRows`: a list of ids as long as the request is an answer, and each row has its id or its own error. A
   whole-request error, a list of another length or an unreadable body: as `setTargets` answers them.
2. `W/src/request.ts` gets `billingRequest` beside `customerRequest`, with the base `…/CustomerBilling/v13/`,
   and `insightRequest` with both account headers. `W/src/constants.ts` gets the host `adinsight.api…`.
3. `accountOf` learns one thing: a predicate `{ Field: 'AccountId', Value }` on `clientcenter.` names an
   account. A predicate with another operator than `Equals`, or two accounts, throws as today. Every fixture
   of `accountOf` that exists keeps its result.
4. `readPart` over all parts gives the same rows as `placesFile` over the whole file. A test compares them on
   three files, one with a line break inside quotation marks at the cut.
5. `unheard.json` (Q41.1504) starts with: `hasPlace`; `campaignId` of `createKeywords`; of `createCampaign`
   `places`, `excludedPlaces`, `startDay`, `endDay`, `negativeKeywords`, `goal`, `localServices`,
   `maxClickMinor`; `bid` and `targeting` of `createAdGroup`; `name`, `phone`, `images`, `logos`, `videos` of
   `createAd`; `requestId`. Step TADB2S04 completes it from `WIRE_NOTES`.

**Q41.1559 Making a campaign.** (Q41.5; TADS Q41.1104) `nextStep` for `create_campaign`. `<r>` is a round, 1
or 2.

| Step key | Operation | `after` | Sent | Raising |
| --- | --- | --- | --- | --- |
| – | `refuse` (point 6), before every other step | – | only when the plan cannot be made here; nothing is sent | – |
| `tagging`, `autoapply` | `readTagging`, `readAutoApply` | `repeat` | always | no |
| `tagging_on`, `autoapply_off`, `autoapply_seen` | `setTagging`, `stopAutoApply`, `readAutoApply` | `repeat` | managed accounts, only when needed (Q41.1568) | no |
| `campaign` | `wire.createCampaign` | `marker` | always; Microsoft makes it paused | no |
| `places:<r>` | `microsoftPlaces.setRows`, wanted places | `repeat` | round 2 only for rows round 1 did not bring | no |
| `excluded:<r>` | `setRows`, excluded places, `hasPlace: true` (harmless: the campaign is paused) | `repeat` | when the plan excludes places | no |
| `seen_location:<r>`, `seen_radius:<r>` | `readRows` | `repeat` | after each round | no |
| `intent` | `readRows`, `LocationIntent`; `expect`: a row of intent is there | `repeat` | always | no |
| `intent_set` | `microsoftTargeting.setIntent` with the id of `intent`; `fineWhen: ['unknown']`, because `intent_seen` decides | `repeat` | when it is not `PeopleIn` | no |
| `intent_seen` | `readRows`; `expect`: `PeopleIn` | `repeat` | after `intent_set` | no |
| `phone`, `phone_at` | `createPhone`, `attachPhone` (Q41.1567); `phone_at` with `fineWhen: ['unknown']` | `repeat` | goal `calls` | no |

1. **Why many rows in one request are safe.** `setTargets` cannot say which row was refused; `setRows` can. A
   repeat can only find a row there already (its own error of class `conflict`) or add the same place twice,
   which changes nothing. So no answer of a write is believed: only `seen_*` counts. A lost answer is sent
   again. A test plays each of these: one row refused, all refused, lost before, lost after, sent twice.
2. **In place** means: each wanted place is there with `excluded: false` and `inForce: true`, each excluded
   one with `excluded: true` and `inForce: true`, and **no other row** exists. After round 2, `expect` of the
   last `seen_*` is false when that does not hold: the change ends `failed`, `not_confirmed`. The campaign
   stays paused, keeps its row in the mirror, and nothing is made under it.
3. A place is compared by its id. A radius is compared by its centre (0.0001 degrees) and by its kilometres,
   the planned ones **rounded up** to whole ones, as the wire sends them.
4. Two places of the plan that come to one id count as one. The number of requests does not depend on the
   number of places: 7 for a usual campaign, at most 14 with excluded places, a second round and a phone, and
   2 to 5 more for the settings. The plan's limit of 100 and 100 places stays; one group is one request.
5. `keep` stores counts, positions of missing rows and error codes, never a list of places. The largest entry
   in the tests, 100 wanted and 100 excluded places all refused, is below 4 KiB.
6. **What can be refused is refused before the campaign exists.** With an empty `done`, `nextStep` looks at
   the category (Q41.1570, 1), the wanted places (none: `refuse('no_place')`), the phone (Q41.1567, 2; also a
   country outside the wire's 33), and builds every later request of the change once with made-up ids: a
   `TypeError` becomes `refuse` with its code. So a radius the wire does not take (a latitude beyond 85; the
   kernel allows 90) leaves no empty campaign behind. A test goes through 300 generated plans: whatever is
   refused, `createCampaign` was not sent.

**Q41.1560 The table of places.** `platform/4197_ads_places.sql`. It is the same public data for every tenant,
so no tenant, account or connection stands in it. No role but the owner has rights on the tables.
- `platform.ads_places_files`: `modified timestamptz` (key; Microsoft's own time of the file), `state`
  (`loading`, `in_force`, `refused`, `old`), `packed bytea` (null once loaded), `parts_done int`, `parts_all
  int`, `rows int`, `reason text`, `replaced_at`. At most one row is `in_force`: a unique partial index.
- `platform.ads_places`: `modified`, `id text` (key of both), `label`, `kind`, `country`, `parts text[]` (the
  parts of the label from small to large, lower case, without marks). Index: `modified, country, parts[1]`.
- `platform.ads_places_look`: one row, `looked_at`, `failed_looks int`, `lease_token uuid`, `lease_until`.
- Functions in `platform_api`, by `docs/HOWTO.md` "How to add a definer function"; the rights are granted by
  name:

| Function | `erp_client` | `erp_admin` |
| --- | --- | --- |
| `ads_places_state()`: file in force, newest file and its state, `looked_at`, `failed_looks` | yes | yes |
| `ads_places_find(p_country, p_kinds, p_first)`: at most 200 rows of the file in force | yes | no |
| `ads_places_lease(p_now, p_token)` → a random token for 2 minutes, or null while another holds it; with its own token it is prolonged | yes | no |
| `ads_places_looked(p_token, p_now, p_ok)`: notes a look | yes | no |
| `ads_places_begin(p_token, p_modified, p_packed, p_parts_all)` | yes | no |
| `ads_places_part(p_token, p_modified, p_part, p_rows)`: the rows and `parts_done + 1` in one statement; nothing for another part than the next one | yes | no |
| `ads_places_finish(p_token, p_modified)`: refuses while `parts_done < parts_all`, then the checks of Q41.1561 | yes | no |
| `ads_places_tidy(p_token, p_now)`: at most 50,000 rows of files replaced over 30 days ago | yes | no |
| `ads_places_accept(p_modified)` | no | yes |

- A function that takes a token does nothing without the one in force. Attack cases: the token of a worker
  that slept while another took over; no token; a guessed one; a part left out; a part twice; `finish` too
  early; `accept` as `erp_client`; reading or writing the tables directly.

**Q41.1561 Filling it.** The job `advertising.microsoft-places` lies in
`packages/server/src/advertising/places/`, outside `platforms/`, because it sends with `readWire` (Q41.1508,
1). Queue `bulk`, feature `advertising.microsoft`, no schedule. `findPlace` starts it when no file is in force
or the last look is 14 days old. Its payload is **our** id of the account, read again in the tenant of the
job. Cost: usually 2 requests in 14 days for the whole platform, at most 8 a day.
1. Look: `placesFileUrl`, **at most once in 6 hours for the whole platform**, counted by `looked_at`, also
   while no file is in force. A look counts when Microsoft was asked; one that was never sent (`not_sent`)
   does not, so a tenant with a broken sign-in holds nobody up. `modified` not newer than the newest file
   known: the end. A begun file is loaded to its end without a new look.
2. Fetch: `placesPack`, at most 8 MiB. The job unpacks and cuts it first, so that `parts_all` is known, then
   stores it as it came. The address lives 15 minutes and is not kept.
3. Load: each run unpacks the stored file, cuts it, and writes parts from `parts_done` on until 4 seconds are
   used, then answers `again`. Measured on this machine (Node 22, made-up rows): unpacking 63 MiB 1.2 s, one
   part of 1 MiB (20,700 rows) 70 to 85 ms, and the wire's whole `parse` 1.4 s for 250,000 rows but 6.7 s for
   900,000. So the whole file is never read in one slice.
4. A run that is killed leaves the file in force as it was; the next run goes on at `parts_done`.
5. `finish` puts the new file in force in one transaction, or refuses it. It compares with the file in force:

| Check | Refused when |
| --- | --- |
| Rows | fewer than 90 % or more than 150 % of the last; over 1,500,000 |
| Ids that are gone | more than 10 % |
| Same id, other label | more than 2 % |
| Same id, other country (both known) | any |
| Rows without a country | more than 5 % |
| The first file | fewer than 10,000 rows or 100 countries, or id `190` is not `United States`, `Country` |

6. **Also refused**: a file that cannot be unpacked, has more than 64 MiB unpacked, or has a row that cannot
   be read. A `modified` more than 1 day ahead of `adsNow()` is not stored at all, because no later file would
   ever be newer; the look counts as failed.
7. Refused: `state` `refused`, the reason, the alarm `gave_up` and the log line `ads.places_refused`; the old
   file stays in force. Staff look and run `node tools/ads/microsoft-places.mjs --status` or `--accept
   <modified>`. Rows of an old file are deleted 30 days after it was replaced, at most 50,000 per run.
8. **No wait without an end.** When no file is in force and the newest one is refused, or 3 looks in a row
   failed, `findPlace` ends the change: `failed`, `places_not_ready`, a `plan_limit`, without `our_mistake`.
   After staff accept a file, or a good one comes, the plan is launched again.
9. **Can one tenant poison the table for all?** The tenant gives only the sign-in. The request is fixed, goes
   to Microsoft's own host over TLS, and its answer names the file; the file is fetched without any credential
   from `*.blob.core.windows.net` only. No text of a tenant is in the request, the job or the functions'
   input. What is left is a wrong file from Microsoft: the checks above. Cases of step 1: another host in the
   answer; a file with swapped ids; one cut at a row's end; one with twice the rows; a payload that names an
   account of tenant B.

**Q41.1562 Finding a place.** `findPlace` of Q41.1519 reads the table and sends nothing. No file in force: it
starts the job and gives null, or ends the change by Q41.1561, 8. None or several rows: the core ends the
change with `place_unclear` (TADS Q41.1105).
1. **A country alone**: the row of kind `Country` with that country code. No name is compared, because the
   plan has none. A row without a country never fits anything.
2. **A postal code or a city**: kind `PostalCode` or `City`, the country code, and the first part of the
   label. A region the plan also names must be a later part of the label.
3. **A region alone**: the country code, the first part of the label, and any kind but `Country`, `City`,
   `PostalCode`, `MetroArea`, `County` and `Neighborhood`, because a region has another word in each country.
4. Compared without case and marks. The same label with several ids, or 200 rows back (the list may be cut):
   `place_unclear`, never the first one.
5. **The names are English**, because the file is read in English: `Munich` is found, `München` is
   `place_unclear`. So plans must hold English place names. The track says so to TADA in its closing message.
6. 28 written cases, among them: `DE` alone; `München` and `Munich`; New York as city and as state; two
   Springfields without a region; a place that is gone from the new file; a country the wire's table does not
   know; 200 rows.

**Q41.1563 Before a campaign is switched on.** (TADS Q41.1104, 5; Q41.1158; Q41.1519, 8) `checksBeforeStart`
gives three reads: `check_location`, `check_radius`, `check_intent`, all `readRows`.

| The plan names, of this type | Right | Fails |
| --- | --- | --- |
| at least one wanted place | exactly the planned rows, wanted and excluded, in force | an empty list, code 4526, a missing row, a foreign row |
| only excluded places | exactly these | anything else |
| nothing | an empty list or code 4526 | any row |

- No wanted place of either type: the only step is `refuse('no_place')`. So "no rows at all", which means
  *open to the whole world*, can never start a campaign. The intent must be `PeopleIn`.
- Cases: cities only; a radius only; both; only excluded places left, in the plan and at Microsoft; each with
  an empty list and with 4526 for each type.
- The planned places come from `facts.campaign` and `facts.assets`. For a campaign of ours without them the
  check cannot pass. A campaign a person made gets no check, because we never start one.
- A failed check sends no `setStatus`: `failed`, `not_confirmed`, alarm `place_unclear`.
- The checks run at each start, also after a pause, because a person can remove places in between.
- Planted faults, each found by KAD28: `skip_place_check`, `empty_is_fine`, `excluded_counts_as_place`,
  `intent_not_read`, `foreign_place_ignored`.

**Q41.1564 End days.** (Q41.6; design 11, point 19)

| Change | Steps | `after` | Raising |
| --- | --- | --- | --- |
| `set_end_day` | `groups:<n>`: `listObjects`, kind `ad_group`, of the campaign; 1 to 150, else the next step is `refuse('ad_groups_unclear')` | `repeat` | no |
| | `end_day`: `setEndDay` with **every** id of the last `groups:<n>` | `value`, `readBack`: `end_day_seen` | **yes, last** |
| `create_ad_group` | `group`: `createAdGroup` | `marker` | no |

1. `groups` is read right before, so an ad group that a person added, and a paused one, gets the end day too.
   An entry older than 60 seconds at `ctx.now` does not count: `nextStep` asks for the next `groups:<n>`. More
   than 150 ids would not fit into 4 KiB, and `owned` answers no above 200. The ids are known to `owned` as
   ids this change got back in an earlier step.
2. A new ad group never moves the campaign's end: its end day is the earlier of the change's own and the
   campaign's present one. When the campaign has no ad group yet, or one without an end, it is the change's.
   Its start day is the plan's or today in the account's zone, whichever is later.
3. The guard's end day is the latest of the ad groups, and null when one that is not removed has none (TADS
   Q41.1135, 3). Null is passed on as "no end", never as the plan's end day.
4. **Partly applied.** One request names all ad groups; when Microsoft refuses one, the others have moved
   and the answer is `unknown`. `end_day_seen` lists the ad groups again and keeps the **latest** end day
   it saw, or "none" when one has no end. Its `expect`: every ad group that is not removed has the wanted
   day. Not yet: `unapplied` grows, the ad groups are listed anew and the request is sent again; the fifth
   time ends the change `failed`, `gave_up`, settled as below.
   - TADS settles a half-done change from its **finished** steps only (`applyEffect`, `changes/effect.ts`
     [plan TADS TADSS15c]). `end_day` is not finished here, so the guard would forget the raise. So the
     transaction that stores an `end_day_seen` that said no sets `partial` true, and this track adds one
     line there: before such a change may end `failed`, `refused` or `cancelled`, by whomever,
     `end_day_seen` is written through `itemAfter` to the mirror and the budget days, "none" as no end.
     The alarm is `gave_up`.
   - The value of `end_day_seen` is stored although its `expect` said no (Q41.1519, 4); `partial` is set
     in `changes/read-back.ts`.
   - Cases: one of three refused for ever; one deleted between the two steps (applied, because it is gone);
     one added between them (listed anew); a stop, a lowered limit and a kill after the first send. After each
     the guard counts the latest end day that is really there.
5. Planted faults `one_group_forgotten`, `partly_moved_forgotten`: found by KAD26 and KAD28.

**Q41.1565 Accounts.** (Q41.1505, Q41.1506, Q41.1509)
1. `ctx.managerId` is the account's **own** customer. TADS keeps it in `parent_external_id`: from
   `listAccounts` for a connected account, and for a managed one from `findAccounts` (TADM `readBack`). An
   account without it answers `not_usable` and is never connected.
2. `listAccounts` begins with an empty page and a cursor. An account outside the mode Expert, not active or
   with an unknown zone is `not_usable`.
3. `namesAlways` is true, so `objects` goes with every request (Q41.1519, 1), empty for `createCampaign`,
   `submitReport`, `placesFileUrl`, downloads and settings. A test per operation compares this with what the
   door's own look finds.
4. Attack cases beside Q41.1509: **two accounts of one customer**, of tenant A and tenant B, reached with one
   sign-in: every operation of A with an ad group, ad, keyword, phone, criterion, report and order of B; B's
   `managerId` with A's account; two ad groups of two campaigns in one `setEndDay`; an answer of `listObjects`
   that holds B's campaign. Nothing is sent, or nothing is stored.
5. **Managed accounts.** TADM makes them; this binding registers no `ManagedExtras`. The run proves with the
   real wire: `billingId` null; the address is ours (`ourAddress`); a trade outside the 20 words is refused
   before sending; name with its marker at most 90 characters; the account is missing from the list for 5
   minutes and is not made again; it stays `made` while `usable` is false (Draft until Microsoft has checked
   the payment); no aggregator role gives `permission` and the reason `manager`; leaving never unlinks.

**Q41.1566 Figures.** (Q41.10; TADS Q41.1170, Q41.1171)
1. Per level: `submitReport`, `pollReport` with the core's waiting times, `downloadReport` in the same run as
   the poll that gave the link. The link lives 5 minutes; `link_expired` asks for the link again, at most 3
   times. The link stands in no table and no log line.
2. `done` without a link is a complete read with no rows. `report_too_large` asks for half of the days.
3. `leads` is the column `ConversionsQualified`. A file without it is unreadable, never "0 leads".
4. **Whose day a row is, is open**: UTC or the campaign's zone. Nothing is shifted. The kernel is not changed
   and does not need to be: it judges sums since the first open day and adds, for each day the figures may not
   show, the most that day can cost (`packages/ads/src/watch.ts`, `touchedDays`, `itemCouldCome`). No rule
   judges one row against one day's budget. What a wrong day can do is put the last evening hours of a month
   into the next one: at most one day's highest cost per campaign. Money point `day_of_row`.
5. Cases: a click at 21:00 in New York on the last day of a month, under both readings; the total over both
   months equals the simulated truth.

**Q41.1567 The other changes.**

| Change | Steps | `after` | Raising |
| --- | --- | --- | --- |
| `create_ad` | `ad`: `createAd` | `marker` (in the landing address) | no |
| `create_keywords`, `add_negative_keywords` | one per 100, `words:<n>` | `repeat` | no |
| `set_status` active | the checks, then `status`: `setStatus` | `value` | **yes, last** |
| `set_status` paused, removed | `status`: `setStatus` | `repeat`; confirmed by reading back (TADS Q41.1176) | no |
| `set_bid` | `bid`: `setBid`, `fineWhen: ['unknown']` (point 4) | `repeat`, because a bid cannot be read back and the request only sets it | no |
| `set_budget` | `budget`: `setBudget` on the campaign | `value` | **yes, last** |

1. An entry with code 4335 (negative keyword there already), 1517 or 1542 (keyword there already) counts as
   done, so a repeat is safe. Any other entry keeps its own error code; the rest of its request stands.
2. **Calls.** Microsoft shows a number at the campaign, never in an ad. `phone` is the one entry of
   `facts.phones`. More than one: `refuse('phone_unclear')`; none: `refuse('phone_missing')`; a country
   outside the wire's 33: `refuse('unknown_country')`. The country is `phoneCountry(phone)`. The id of the
   extension is kept in `done`. A lost answer of `phone` makes a second extension that nobody sees and that
   costs nothing; `phone_at` is sent only for a campaign this change has just made, so a campaign never gets a
   second number.
3. A budget read back as null, or with a `sharedBudgetId`, goes to the guard as unknown.
4. **The answer `{}`.** Until the live check has shown what Microsoft answers to a change, the wire reads `{}`
   as `unknown` (`W/src/errors.ts`, `changeResult`). If that is Microsoft's usual answer, every change ends
   like this: status, budget and end day are read back by `value` and are then applied, one request and about
   a minute more each; a pause too, which counts as confirmed only when read back. `intent_set` is proved by
   `intent_seen`. `bid` and `phone_at` cannot be read back, so an unreadable answer counts as done for these
   two alone: the worst case is an old bid or a missing number, never more spending. About 1 request more per
   account and day. Results: each entry is then in doubt, and TADC's rule applies. The point `end_on_groups`
   settles it before the platform goes live.
5. A lost answer of `bid` is sent again; `fineWhen` is about answers that came.
6. Search ads have no pictures: `uploadImage` is in `raising.ts` as `setup` and never used.

**Q41.1568 Settings of the account.** Read before each new campaign (2 requests); written only when
`facts.account.origin` is `managed`. In a connected account the tenant's settings stay, and the two findings
are kept in the change's steps, where staff see them; `createConversion` switches tagging on there by
Microsoft's own rule.
1. `MSCLKIDAutoTaggingEnabled` must be `"true"`, else results cannot be matched to clicks. It is `true` in a
   new account and can be switched off by hand (`campaign-management-service/accountproperty`).
2. **Microsoft changes ads by itself unless told not to.** The account property `AutoApplyRecommendations` is
   out of use since 30 November 2022. Today the Ad Insight service holds it, by five names:
   `ResponsiveSearchAdsOpportunity`, `MultiMediaAdsOpportunity` (**on by default**),
   `RemoveConflictingNegativeKeywordOpportunity`, `FixConversionGoalSettingsOpportunity`,
   `CreateConversionGoalOpportunity`. All five are switched off, and read back as off, before the first
   campaign. Else an ad could run whose text nobody checked. Not off: `not_confirmed`, no campaign is made.
3. A sixth name that Microsoft adds later is not seen by this. `docs/RUNBOOK.md` says so.

**Q41.1569 The hard limit: insertion orders.** (design 4.8) `capAvailable` is true only when
`managerOf('microsoft')?.billingId` is not null **and** the point `order_amount` in `live.json` is
`confirmed`. Until then nothing protects behind the guard, the end days and the watchdog, as the design says.

| Step of `set_account_cap` | Operation | `after` | Raising |
| --- | --- | --- | --- |
| `orders` | `searchOrders` for the account; `expect`: at most one order that lives, and not `cap_unclear` | `repeat` | no |
| `cap` | `endOrder` when `moreMinor` is 0 and an order lives; `changeOrder` when one lives; else `addOrder`. `moreMinor` 0 and no order: no request, the change is done | `value`, with `readBack` | `raises` in `raising.ts`; `endOrder` lowers |
| `cap_seen` | `searchOrders`; `expect`: point 7 | `repeat` | no |
| `cap_extra`, `cap_seen:2` | only when a lost answer made two orders of one name: `endOrder` of the later one, then the same read | `value`, `repeat` | no, it lowers |

1. *Lives*: `Active`, `NotStarted`, `Exhausted`, `Queued` or `PendingUserReview`. Unclear, and nothing is
   sent: a full page (100 rows, the most `PageInfo` allows) or an order of another `AccountId` in the answer,
   two that live, one without an amount or end, one in a series, one that waits for a review, or amounts that
   do not add up (`SpendCapAmount` = spent + remaining, to one minor unit).
2. **Amount**: what the order has already spent plus `moreMinor`, rounded down; a new order `moreMinor` alone.
   **It leaves out taxes**, as the figures and the guard do; nothing is added for them.
3. **Days**: UTC days. A new order starts **tomorrow**, because Microsoft takes no order that starts today,
   and ends 364 days later. Less than 60 days left: the same `changeOrder` moves the end to 364 days ahead.
   The start day that was sent is kept in `done`, so a midnight between two steps changes nothing.
   `changeOrder` sends `AccountId`, `Id` and `PendingChanges` with `SpendCapAmount` and `EndDate`; `endOrder`
   sends `AccountId`, `Id` and `Status` alone, because Microsoft takes a status only by itself.
4. **The first day.** An invoiced account without an active order shows no ads. So on the day of its first
   order campaigns may be on and show nothing; nothing is spent, the guard counts them all the same, and no
   alarm is raised. The same holds after an order was ended. `docs/RUNBOOK.md` says it.
5. **An order used up pauses the whole account** at Microsoft. `getAccount` then says `usable: false`. Such an
   account is not lost: the core still sends `set_account_cap` to it, which raises the amount when the guard
   allows. Whether the account comes back by itself is open; the staff task is TADM's `not_usable`.
6. **Which door.** `sendWire`, the tenant's. The request names the tenant's own account in its body, so TADH's
   second look compares it (`transport/accounts.ts`: member `AccountId` and the predicate's `Field`). The
   claim, the guard and the journal stay in the way, which `sendManager` would go round. `MANAGER_CALLS` gets
   **no** row. The order's id is known from the step `orders` of the same change.
7. **Proof.** An order can be `Declined` or wait for a review without an error, so `cap_seen` follows. It
   holds when exactly one order lives, with the wanted amount and end, `Active`, or `NotStarted` with the
   start day that was sent; after `endOrder`, when none lives. Two that live under the one name of this change
   pass the first `cap_seen` only, so that `cap_extra` can follow. Else `not_confirmed` and the alarm
   `cap_failed`. The step `orders` of the next daily change reads again: a wrong amount is corrected, an
   unclear order (point 1) stays for staff.
8. **A lost answer.** A new order has the `Name` `cap <requestId>`. `readBack` of `addOrder` is a
   `searchOrders` that expects this name; of `changeOrder` the amount and end; of `endOrder` that the order
   lives no more. An order is never added again without that read, asked twice (Q41.1519, 4). Should Microsoft
   show it late and a second one be made, `cap_extra` ends it in the same change.
9. **How this fits Q41.1508, 2.** `addOrder` and `changeOrder` are `raises` in `raising.ts`, with the only
   allowed kind `set_account_cap`. Their steps do **not** carry `raises: true`: that mark would make
   `assertOrder` forbid `cap_seen`. A test proves that no step outside `set_account_cap` names one of the two.
10. A refusal is the alarm `cap_failed` and never a reason to raise anything else.
11. Planted faults: `order_added_twice`, `order_amount_without_spent`, `cap_in_wrong_account`: found by
    KAD28.

**Q41.1570 Refusals, errors, results.**
1. **Housing, employment, credit.** Microsoft forbids using a person's place for these and has no field to
   declare them. The first thing `nextStep` of `create_campaign` does is `refuse('category_not_supported')`
   for such a campaign. The kernel's `checkPlan` refuses less (postal codes, and a radius below 25 km;
   `plan-rules.ts`, `checkPlaces`), so this is the only stop. `political` is refused by `checkPlan`.
2. **`onError`.** `plan_limit`, by what the wire refuses about a plan that is well formed: `not_supported`,
   `unknown_language`, `unknown_country`, `unknown_time_zone`, `bad_phone`, `bad_place`, `placeholder`,
   `too_long`, `too_many`. `not_the_account`, class `permission` only: every code but 106, 1001, 2003, 2203 and
   `http_403`, and every one of the insertion orders and of the Ad Insight service. The wire keeps the number
   and not the name of a code, so "this function is not open to this customer" is known by what it is not.
   Everything else: null.
3. `ConcurrentRequestOverLimit` (207) limits reports only. `perObjectRate('microsoft', …)` answers true for
   it, so a pause is never held back by it; the read itself waits `retryAfterMs` (60 seconds when Microsoft
   names none). 117 holds the account: Microsoft counts it per user and customer.
4. No request costs more than 1. Payment: only 1143 and 2204 are `billing`.
5. **Results.** `sendResults` always answers `ok: true`; success is read from each entry's `error`. An error
   of the whole request stands on every entry sent. When no entry is left to send, the wire still builds a
   request with an empty list: so the caller must not send when every entry would be refused. Repeats, doubt
   and the 2 hours after 5615 follow the table of Q41.1513 and TADC Q41.1716, Q41.1717: with a click id again,
   without one `unsure`. `leads` is null: Microsoft has no lead forms.
6. **Conversions of two accounts of one customer.** A conversion's id is its name, and the name is unique in
   the whole **customer**. TADC's name holds a marker made from our account id (its Q41.1715), so two accounts
   never choose one name. After 5317 this account's own `listConversions` is read: the name is there: taken;
   it is not: another account has it, the target ends failed and nothing is stored. Attack case: tenants A and
   B under one customer, B's target exists, A tries the same name.

**Q41.1571 The live check.** `tools/ads/live-microsoft.mjs`, points in `live.json`. `money` holds the first
five.

| Point | What it compares |
| --- | --- |
| `budget_back` | A daily budget made, then lowered, each read back to the minor unit |
| `end_on_groups` | An end day moved forward to an earlier day on two ad groups, read back on both; the answer of a change (`{}` or an empty list) |
| `places_in_force` | Places, a radius and `PeopleIn` read back; a campaign without a row (4526 or empty); a place sent twice |
| `made_paused` | A new campaign is paused, and Microsoft's own texts are off |
| `day_of_row` | `--clicked-at <instant>`: the daily row of a click at an hour when the UTC day and the account's day differ. It reads only, and needs an account with such a click |
| `order_amount` | `--with-order <amount>`, invoiced account only: add, read, change, end; it starts tomorrow and is ended at once. This run leaves the point `open`. It becomes `confirmed` only after a second run, `--order-running <amount>`, raised an order that is `Active` and has `BudgetSpent` above 0, by at most this amount, and read it back. Not in `money`; it opens `capAvailable` |
| `settings_back` | Both settings read; what `AutoApplyOptInStatusInputs` and `AAROptInStatus` look like |
| `places_file` | Host, size, rows, id 190; the label of a place read back equals the file's |
| `phone_form` | The form of a number; a second number on one campaign |
| `result_repeat` | Common to all (Q41.1511) |
| `leads_column`, `unknown_id`, `bid_back` | As `docs/HUMAN_TODO.md` `TADB-1` lists them; an old `TargetCpa` |

The tool removes the campaign; the phone extension it cannot remove is printed. `TADB-1` stays; new lines:
`TADB2-1` (run the check), `TADB2-2` (a click at such an hour), `TADB2-3` (the order point once invoicing is
granted), `TADB2-4` (ask Microsoft how many calls a minute one user may make).

**`raising.ts`, the extras** (those of `wire` stand in the tables above):

| `read` | `setup` | `lowers` | `raises` |
| --- | --- | --- | --- |
| `readRows`, `readTargets`, `placesFileUrl`, `placesFile`, `placesPack`, `readTagging`, `readAutoApply`, `searchOrders` | `setRows` and `setIntent` (only in `create_campaign`, on a campaign that is paused), `createPhone`, `attachPhone`, `setTagging` | `stopAutoApply`, `endOrder` | `addOrder`, `changeOrder` |

`setTargets` is listed as `setup` and used by no step; a test proves that.

### B3. Every point of NOTES section 8, answered

| Point | Requirement, or who does it |
| --- | --- |
| Places only in a second request; worldwide without them | Q41.1559, Q41.1563 |
| The end day sits on the ad groups; `set_end_day` names all | Q41.1564 |
| At least one place; no `maxClickMinor`, age, gender, audiences | The kernel: `checkPlan` refuses them; the wire refuses again |
| `findTargets` is `not_supported`; places from a file | Q41.1560 to Q41.1562 |
| `calls` needs two extra requests | Q41.1567 |
| Requests that name the account in a header only | Q41.1565; the check is TADS's `owned` and TADH's second look |
| An empty first page with a cursor | Q41.1565, 2; TADS Q41.1110 |
| An empty report link means no rows | Q41.1566 |
| A goal's id is its name | Q41.1570, 5 |
| An empty list of results is sent | Q41.1570, 5; TADC must not send it |
| Insertion orders | Q41.1569 |
| The download host | Q41.1561, Q41.1566 |
| Scopes, tenant `common`, second factor | TADH, done |
| Refusals are a `TypeError` with `cause` | Q41.1503 (`refuse`), Q41.1570, 2 |
| `maxResults` against the body limit | The wire: 350; Q41.1513 measures it |
| Microsoft's places read back before any start (TADK) | Q41.1563 |
| `set_end_day` partly applied counts as in flight (TADK) | Q41.1564, 4 |
| No end day: a month counts as 31 days (TADK) | The kernel; the binding gives null (Q41.1564, 3) |
| A lowered budget can be judged like a raise (TADK) | The kernel; `setBudget` is always the last step |
| `days` and `since` follow confirmed changes only (TADK) | TADS |
| `objects` for every Microsoft request (TADH) | Q41.1519, 1; Q41.1565, 3 |
| `noteRate` on the class `rate` (TADH) | TADS; Q41.1570, 3 for 207 |
| `namesAlways`, `checksBeforeStart`, `capAvailable` (TADS) | Q41.1501, Q41.1563, Q41.1569 |
| `readBack`: the managed account's `managerId` (TADM) | Q41.1565, 5 |
| Automatic plans are search campaigns at Google and Microsoft (TADP, TADA) | Nothing to do: the binding makes search only |
| Our manager id is another thing than the account's customer (TADH) | Q41.1565, 1 |

### B4. KPIs only this track has

`KAD44` to `KAD46` were taken after the shared `KAD43`; no other track holds them.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD44 filling the table of places from a file of 8 MiB packed, 63 MiB unpacked | every slice at most 4 s and every run below 20 s; at most 512 MB more memory; 0 rows lost or doubled in 50 runs killed at any point; the old file answers all the time | `node tools/kpi/ads-bindings.mjs --platform microsoft --only KAD44 --gate` |
| KAD45 finding a place among 300,000 rows | at most 20 ms (p95) | `… --only KAD45 --gate` |
| KAD46 a start without every planned place in force | 0 in 2,000 generated states of a campaign; each planted fault of Q41.1563 found | `… --only KAD46 --gate`; `… --plant all --gate` |

**Estimate for KAD30** (marked estimate; the KPI replaces it). One account a day, three campaigns, two ad
groups each:

| Reading or change | Requests a day |
| --- | --- |
| Structure every 6 hours: account 1, campaigns 1, ad groups 3, ads 6, keywords 6 | 4 × 17 = 68 |
| `watch` figures every 180 minutes: submit, two polls, download | 8 × 4 = 32 |
| `daily` figures at four levels | 4 × 4 = 16 |
| `corrections` once a week at four levels | 2 |
| One change, its fresh read, results (4 when Microsoft answers `{}`) | 3 |
| **Sum** | **about 121** |

The pace is 5 requests a second, 432,000 a day; half of it is 216,000. That carries **about 1,780 accounts,
not 5,000**: 5,000 would leave 43 a day, and the watchdog alone needs 32. Near a limit the watchdog looks
every 60 minutes: about 185 a day, so about 1,160 accounts if all were near one at the same time. The 5 a
second is our own number (TADH): Microsoft publishes none, so `TADB2-4` asks. A cheaper reading, ads and
keywords once a day instead of four times, saves 36 requests and gives about 2,540; TADS's reading is common
to all platforms, so this track proposes it and does not build it.

## What changes for people using the app

Nothing yet. The platform stays off: the keys `advertising.*` are off, `live.json` says that no live check has
passed, and `opening.microsoft` is false. Once staff have done all three, a tenant can connect its Microsoft
account or get a managed one, and its search campaigns are made, paused, changed and measured there. Three
things people will notice then: a place we cannot tell from another is not guessed (`place_unclear`);
advertising for housing, jobs and credit is not made at Microsoft; the telephone number is one per campaign.

## Frozen clauses changed

None. No file of `test/contract` changes, and `wire.ts` stays byte for byte the same.

## Lines this track adds to lists another track keeps

Beside Q41.1519, which is common. Each after the other track is in `main`; every line that is there stays.

| File | What | Whose | Step |
| --- | --- | --- | --- |
| `advertising/core/send.ts` or where `perObjectRate` stands | 207 at Microsoft (Q41.1570, 3) | TADS | S07 |
| `advertising/transport/platforms.ts`, its test's table | the host `adinsight.api.bingads.microsoft.com`; without it `stopAutoApply` cannot be sent | TADH | S07 |
| `connectors/types/microsoft-ads.ts`, `test/connectors/ads-connectors.test.ts` | the same host, **last** in the list: TADH's test wants every platform host there too, and only `hosts.fixed[0]` identifies a connection (`connectors/oauth/store.ts`, `openTokens`), so no stored sign-in is lost; a test opens a connection made before | TADH | S07 |
| `advertising/changes/effect.ts` | `applyEffect` takes `end_day_seen` into account (Q41.1564, 4); `changes/read-back.ts` sets `partial` with it | TADS | S10 |
| `advertising/jobs.ts` | registers `advertising.microsoft-places` | TADS | S08 |
| `advertising/changes/claim.ts` | `set_account_cap` is claimed also for an account that an order paused (`usable` false), when `capAvailable`; no other raising change is; lowering ones and pauses are claimed as always | TADS | S11 |
| `packages/db` typed methods of `platform_api`, `RESTORE_OUTSIDE`, `isolation-inputs/platform-api.ts` | the functions and tables of 4197 | `main` | S05 |

The two lines for the host are named in Fable review 1, `effect.ts` and `claim.ts` in Fable review 2; after
S11 KAD2 and KAD3 run in full once.

## Out of scope

- Performance Max, Audience, Shopping and image ads; audiences, age and gender (the kernel refuses them).
- Search terms (the wire has none); several customers' orders in a series; orders without an end.
- A change of the kernel, of `checkPlan`, or of TADS's reading schedule.
- Leads (none at Microsoft); sending results (TADC); opening accounts (TADM); staff pages (TADO).
- Asking for the aggregator role, invoicing or a higher pace: people, `docs/HUMAN_TODO.md` 41-7 and `TADB2-4`.

## Decisions taken by default

1. Places go out in one request per group with an answer per row, not one request per place. Safe because only
   the read-back is believed (Q41.1559, 1), and it costs 1 request instead of up to 200.
2. "In place" also means that no other place is there: a place added by hand stops the next start.
3. The places file is kept whole, for all countries, and never filtered by the countries in use.
4. The file is checked by numbers, not by a person, unless a check fails.
5. The phone belongs to the change that makes the campaign, not to the first ad.
6. Every ad group of a campaign gets one end day, also those a person added or paused.
7. A new ad group never lengthens a campaign.
8. Microsoft's automatic changes are switched off in managed accounts, and a campaign is not made while that
   is not confirmed. In connected accounts nothing is changed.
9. Every campaign for housing, employment or credit is refused, also one for a whole country. The wire's
   research reads the rule less strictly for a country; Microsoft's page does not settle it. Insurance,
   finance and education are named by Microsoft too, but the plan has no category for them.
10. Orders go through the tenant's door, because the claim and the journal must see them.
11. One order per account, changed and lengthened, never a second one behind it.
12. `moreMinor` 0 ends the order. That is final; the next one starts the day after it is made.
13. The order's point is not among the `money` points, else no platform start without invoicing would ever be
    possible. It gates the hard limit alone.
14. `day_of_row` is a `money` point although the kernel does not judge single days, because months are closed
    and booked by these rows.
15. The job of the places lies outside `platforms/`, so that the rule "a binding sends nothing" has no
    exception.
16. A refused places file uses the alarm `gave_up`: a new code would make 4197 replace the list of all tracks.

## Not verified

- Nothing was ever sent to Microsoft. 22 of the wire's 31 notes are unconfirmed, among them making and
  changing a campaign, places, end days and all of `sendResults`.
- The real size, host and number of rows of the places file. The times in Q41.1561 come from made-up rows on
  this machine, without the database; writing the rows was not timed. Fewer than 8 MiB packed is a hope.
- That id 190 is the United States: from the example in the wire's research. Step 1 reads the page again.
- What Microsoft does with a place that is there already: an error for the row (807, 1043, 4517 or 4521) or a
  second row. Both are handled.
- Whether a type without rows answers 4526 or an empty list. Both are handled.
- The form of `AutoApplyOptInStatusInputs` (the page says "string array" and shows `Name = true`) and the
  words of `AAROptInStatus`. Read:
  `learn.microsoft.com/en-us/advertising/ad-insight-service/setautoapplyoptinstatus` and
  `/getautoapplyoptinstatus`, `/guides/ad-insights-auto-apply-management`, 22 December 2026.
- Whether a change of an order takes effect at once: `/customer-billing-service/insertionorderpendingchanges`
  has a status to accept or decline a pending change and does not say who must. `cap_seen` finds it out.
- Whether an account that an order paused runs again once the amount is raised; whether an amount below what
  is spent is refused; whether an account made before invoicing takes an order; whether `AccountId`, read-only
  on a change, may stand in it (the page's sample shows it).
- What a permission code of a function that is not open looks like; Q41.1570, 2 goes by exclusion.
- How soon a changed order shows in a search. `cap_seen` could then fail once without a fault.
- `BudgetSpent` is explained in two ways on `/customer-billing-service/insertionorder` ("remaining balance",
  "initially 0 … increases"). The sum of Q41.1569, 1 catches a wrong reading.
- An ad group with places of its own ignores the campaign's. We make none; one a person makes is not checked.
- No page was unreachable, and no host was blocked. TADS's and TADM's files were read as specs only.

## Screens for later

None. The two account settings and a refused places file are for the staff page of TADO.

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| TADB2S01 [free] | Cases first | test | Expected order of requests per change, the 28 places, bad files, attack and error cases as JSON with a reader: Q41.1507, Q41.1509, Q41.1559 to Q41.1569. `pnpm test packages/server/test/advertising/platforms/microsoft` | Opus high | Opus high | – |
| TADB2S02 [free] | Wire: places, settings, phone | build | `place-rows.ts`, `account-settings.ts`, `phone-country.ts`, the host, fixtures first: Q41.1558, 1, 2, 4. `pnpm test packages/ads-wire-microsoft` | Sonnet medium | Opus high | – |
| TADB2S03 [free] | Wire: insertion orders | build | `insertion-order.ts`, `billingRequest`, `accountOf`, fixtures first: Q41.1558, 3; Q41.1569, 1 to 3. The same command | Opus high | Opus high | S02 |
| TADB2S04 [free] | The speaker and its check | build | The two dependency lines of A1; `speaker.ts` with `Heard` and `Speaker` in a file of its own until the shared ground replaces it; `unheard.json`, local check: Q41.1504, Q41.1558, 5 | Opus high | Opus high | S02, S03 |
| TADB2S05 [free] | Table and functions of places | build | `4197`, typed methods, isolation inputs: Q41.1560, the checks of Q41.1561, 5. `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | Opus high | Opus high | S01 |
| TADB2S06 | Check what was merged | docs | Names of A1 and B1 checked; the shared ground taken from `main`; differences in `docs/DECISIONS.md`; every member of Q41.1519 is there, else stop and report: Q41.1503, Q41.1519 | Opus high | Opus high | TADM, TADB, shared ground |
| TADB2S07 | Registration and readiness | build | `index.ts`, `live.json`, `raising.ts`, `onError`, 207, the host: Q41.1501, Q41.1502, Q41.1508, Q41.1512, Q41.1570, 2 and 3 | Opus high | Opus high | S04, S06 |
| TADB2S08 | Filling and finding places | build | `advertising/places/`, `findPlace`, the job's line, `tools/ads/microsoft-places.mjs`: Q41.1561, Q41.1562, KAD44, KAD45 | Opus high | Opus high | S05, S06 |
| TADB2S09 | Making and starting a campaign | build | `nextStep` for `create_campaign`, `checksBeforeStart`, settings, refusals: Q41.1559, Q41.1563, Q41.1568, Q41.1570, 1, KAD46 | Opus high | Opus high | S07, S08 |
| TADB2S10 | End days, ads, words, figures | build | Q41.1564 with the line in `effect.ts`, Q41.1566, Q41.1567 | Opus high | Opus high | S09 |
| TADB2S11 | The hard limit | build | `set_account_cap`, `capAvailable`, the line in `claim.ts`: Q41.1569. KAD2 and KAD3 in full | Opus high | Opus high | S10 |
| TADB2S12 | Connected and managed accounts | build | Q41.1505, Q41.1506, Q41.1565 with the real wire | Opus high | Opus high | S07 |
| TADB2S13 | Conformance | test | Q41.1507; KAD26, KAD27, KAD28 with every planted fault | Opus high | Opus high | S11, S12 |
| TADB2S14 | Pace, errors, size, kills | test | Q41.1510, Q41.1514, Q41.1515, Q41.1516, Q41.1570, 3 and 4; KAD29 to KAD31 | Opus high | Opus high | S13 |
| TADB2S15 | Leads and results | test | Q41.1513, Q41.1570, 5; leads: none | Opus high | Opus high | S13 |
| TADB2S16 | The live check command | build | `tools/ads/live-microsoft.mjs` against the speaker only: Q41.1511, Q41.1571 | Opus high | Opus high | S13 |
| TADB2S17 | Break it | harden | Q41.1509, Q41.1517 with KAD43, Q41.1565, 4, Q41.1570, 6 by an agent that did not see the work | Opus high | Opus high | S14, S16 |
| TADB2S18 | Fable review 1: isolation | review | A4, and: `accountOf`, the host in `platforms.ts` and the connector, the functions of 4197, the places job, two accounts of one customer | Fable high | – | S17 |
| TADB2S19 | Fable review 2: money | review | A4, and: places before a start, end days, the order's amount and proof, the lines in `effect.ts` and `claim.ts` | Fable high | – | S17 |
| TADB2S20 | Repairs | build | Every finding of S18 and S19, each with a test | Opus high | Opus high | S18, S19 |
| TADB2S21 | Documents | docs | Q41.1518, `TADB2-1` to `TADB2-4`, KPI log | Sonnet medium | Opus high | S15, S20 |
| TADB2S22 | Licences and acceptance | accept | `pnpm check:licences`, one full `pnpm verify`, every KPI of A3 and B4 once more; a repair goes to Opus high | Sonnet medium | Opus high | S21 |

**Order.** S01, then S02 with S05, then S03, S04; S06 to S11 in order, S12 beside S08 to S11; S13; S14, S15
and S16 in any order; S17; S18 with S19; S20 to S22. At most two agents at a time.

**Free steps.** S01 to S05. S02 to S04 need the wire: from `main`, or merged from its branch once that waits
in the lane. S05 needs only `main`.

**Number of steps.** 22; the design says 8. Its 8 count the building of a usual binding. Added: the places
table and its job (2), the wire's extras (2), insertion orders (1), the live check (1), and as steps of their
own the cases, the speaker, three proofs, "Break it", two reviews and repairs.

**Deploy:** migration `platform/4197` before the code; no variable, no key, no switch. The platform stays off.
