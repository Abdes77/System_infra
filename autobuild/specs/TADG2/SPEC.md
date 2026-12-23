# Spec of track TADG2: Google Ads binding

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Of
`docs/design/part-41.md` the session reads only sections 3.1, 4.8, 5 (row and outline of the bindings)
and 11 (points 13, 19, 20, 21). Where the design and this spec differ, **this spec wins**.
Step ids: `TADG2S01` to `TADG2S26`. Migration: `tenant/4195_ads_business_profiles.sql`, no other.
Branch: `claude/final-build-tadg2`. Needs: TADM in `main` (with it TADS, TADH and TADK) and the wire
TADG (pull request 124). TADI and TADC are needed by one step only (leads and results), TADA by one
step only (the profile in the planner's brief); each works in either order of merging. The chain rules
are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md`
wins over both.

This track makes the server's advertising core able to use Google Ads: it says which requests a
change needs and in which order, reads what must be right before money can flow, and proves the
whole against a simulated Google that is spoken to in Google's real form. It adds the account limit
and the link to our payments account, both useful only once Google has granted us monthly invoicing.
It also reads the tenant's free Google Business Profile, as input for the planner, through a sign-in
of its own. It calls no platform in any step, spends nothing, switches nothing on and builds no
screen. Part A is the same in all five bindings; part B holds what is Google's.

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

## Part B: what differs for Google

### B1. Where this platform starts

`@erp/ads-wire-google` [branch tadg], package `packages/ads-wire-google`. Nothing was ever sent to Google: every
entry of `WIRE_NOTES` has `confirmed: false`.

| Fact | Where |
| --- | --- |
| `wire`: `v26` (sunset `2027-11-01`), hosts `googleads.googleapis.com`, `datamanager.googleapis.com`, `mediaBy` `bytes`, `maxResults` 450 | `src/index.ts` |
| Extras `googleAds`: `createAssetGroup`, `linkCampaignAssets`, `accountCapFor(ids)`, `readAccountBudget`. `CreateAssetGroupInput` and `LinkCampaignAssetsInput` are not exported | `src/index.ts`, `src/create/`, `src/cap.ts` |
| A campaign's id is `<campaign>~<budget>~<S\|P\|D\|O>`. Only the number before the first `~` stays. There is no `sameId` in the package | `src/ids.ts` |
| Asset group `g<n>`, its ad `g<n>~ad`: one object at Google with one status | `src/ids.ts`, `src/change.ts` |
| A refusal is answered after one harmless read, class `invalid`, outcome `not_applied` | `src/refuse.ts`, `src/operation.ts` |
| An input that breaks the contract throws `TypeError` **without** a `cause`; the core reads that as our mistake | `src/operation.ts` |
| `createCampaign` makes the campaign paused, with a budget of its own. `createAdGroup` and `createAd` refuse in Performance Max (`asset_group_needs_ad`); `linkCampaignAssets` **throws** for a search campaign | `src/create/` |
| `setBudget` sends two operations: the amount, and the campaign tied to that budget again (open point OP3) | `src/change.ts` |
| `setAccountCap` always refuses (`needs_account_budget`). `readAccountBudget` finds only an approved budget. It answers null while the first one waits, and then nobody has a billing setup's id | `src/cap.ts` |
| `getAccount` always gives `payable` and `cap` null. `manager.closeAccount` refuses; `manager.createAccount` sent twice makes two accounts | `src/accounts.ts`, `src/manager.ts` |

At the door [branch tadh] `transport/accounts.ts` reads the ids of a finished request itself. A managed Google
account's own calls pass the tenant's door with our manager's token.

### B2. Requirements

Paths without a folder are below `packages/server/src/advertising/platforms/google/`.

Of Q41.1519 this binding uses `onError`, `namedAs`, `idsOf`, `joined`, `name`, `waitWhen`, `readBack`,
`confirm` and `whenFine`, and adds no member.

**Q41.1530 Order of requests, ids.** (Q41.5, Q41.7) `next-step.ts` handles the kinds marked "own"; for every
other kind it returns what `defaultStep` returns. Every key is unique in its change.

| Change | Step keys, in order | Operation | `after` | Raising? |
| --- | --- | --- | --- | --- |
| `create_campaign` | those of `defaultStep`: places, then create | `findTargets`, `createCampaign` | `repeat`, `marker` | no, made paused |
| `create_ad_group` (search, Demand Gen) | `defaultStep` | `createAdGroup` | `marker` | no |
| `create_ad_group` + `create_ad` (Performance Max), own | `upload:<n>` …, `create_group`, then the links | `uploadImage`, `googleAds.createAssetGroup`, Q41.1532 | `repeat`, `marker`, Q41.1532 | no |
| `create_ad` (search, Demand Gen), own | `upload:<n>` …, `create`, then on search the links: `link_form`, `read_calls`, `link_phone` | `uploadImage`, `createAd`, Q41.1532 | `repeat`, `marker`; `repeat`, `repeat`, `value` | no |
| `create_ad` alone (Performance Max), own | none sent | – | – | refused, Q41.1531 |
| `create_keywords`, `add_negative_keywords` | `defaultStep`, parts of 100 | as named | as `defaultStep` | no |
| `create_lead_form` | TADI's step | `createLeadForm` | as TADI | no |
| `set_status` `active` on a campaign | `check_start`, `set_status` | `getObject`, `setStatus` | `repeat`, `value` | **yes, last** |
| `set_status` otherwise | `set_status` | `setStatus` | `active`: `value`; `paused`, `removed`: `repeat`, confirmed by reading back (TADS Q41.1176) | `active`: yes; else lowers |
| `set_budget`, own | `read_budget`, `set_budget` | `getObject`, `setBudget` | `repeat`, `value` | **yes, last** |
| `set_end_day` | `set_end_day`, one request, `adGroupIds: []` | `setEndDay` | `value` | **yes, last** |
| `set_bid` | `defaultStep` | `setBid` | `value` | no |
| `set_account_cap`, own | `read_cap`, `wait_cap`, `read_billing`, `read_proposal`, `propose_cap` | Q41.1535 | `repeat`, `propose_cap` `value` | **yes, last** (no mark, Q41.1519 point 4) |

- `sameId(a, b)`: when both have the campaign form, equal numbers before the first `~`; else equal text.
  `12~3~S` and `12~4~S` are one campaign; `12~3` (an ad) and `12~4` are two.
- `raising.ts` lists all operations of part A's rule. The extras: `createAssetGroup`, `linkCampaignAssets` (not
  used), `linkForm`, `linkPhone`, `linkBilling` `setup`; `readCallLinks`, `readAccountBudget`, `readBilling`,
  `readCapProposal` `read`; `accountCapFor` `raises`. `linkBilling` is `setup` because nothing can be spent on
  invoicing before an account budget is approved (Q41.1536). A test proves that `nextStep` never returns it.
- **Ids at the door.** `objectIds` holds our ids, which `owned` checks. The door compares its `objects.ids` as
  whole text with the numbers it reads in the request, `customers/<n>/campaigns/12` as `12` (`readResource`,
  `checkTenant` in `transport/accounts.ts` [branch tadh]). So `namedAs` (Q41.1519) gives the numbers inside our
  ids: `12~3~S` as `12`, `3`; `g7` and `g7~ad` as `7`; `22~44` as `22`, `44`. The expected list stands in each
  case of TADG2S01; a test runs the door's own look over every request of every case.

**Q41.1531 Performance Max: group and ad are one.** (NOTES, TADG and TADK)
1. `joins(first, next)` is true only when `first` is `create_ad_group`, `next` is `create_ad`, `next.parentKey`
   equals `first.planKey`, and `next.ad.longHeadlines` is not empty. An action does not name the campaign's
   kind. `checkPlan` asks for 1 to 5 long headlines in Performance Max and allows none in the other two kinds
   (`packages/ads/src/plan-rules.ts`, `checkTexts` [branch tadk]), so the mark is exact. A test runs it over
   every ad of 2,000 generated valid plans and compares with the kind.
2. `nextStep` reads the ad from `facts.joined`. If the campaign is Performance Max and it finds no ad, it throws
   before anything is sent. `create_group` sends group and ad with both markers, `ad.leadFormId` and `ad.phone`
   null, both `active`; the campaign above is paused. `keep` stores `{ id }`, the group's, which is also what a
   read-back by marker gives; `idsOf` gives `g<n>` to the group's `planKey` and `g<n>~ad` to the ad's. All or
   nothing: Google never makes half of it.
3. An answer that is lost: `findByMarker` for the ad **group**'s marker. Both changes get their state from this
   one outcome.
4. The links of Q41.1532 follow. The lead form is linked with every group. The phone number is one per campaign:
   linked only when the campaign has none.
5. **A second ad in a group that exists is refused before anything is sent**: `failed`, code
   `asset_group_needs_new_group`, class `invalid`, no alarm. Not chosen: making a new asset group for the lone
   ad. Its group would stand in no plan, and pausing the plan's group would leave it running.
6. **Replacing a running ad (case 3 of Q41.1507)** is therefore a new ad group **key** in the plan, with its ad.
   "New beside old": version n + 1 holds both groups; version n + 2 leaves the old one out after the new ad is
   `approved`. "Old one paused at once": version n + 1 leaves it out. The old group is paused with `setStatus`
   on `g<n>`; its ad has the group's status, so the mirror shows both paused after one request. TADA writes
   these versions; the run plays both orders by saving the plans itself.

**Q41.1532 Pictures and links of an ad.**
1. Pictures are uploaded one per step, known ones are taken from `facts.assets`. Refused before the upload, code
   `image_too_large`: more than `IMAGE_LIMITS.maxBytes`, and a Demand Gen logo of more than 150,000 bytes
   (Google's page says 150 KB; the wire does not check it).
2. **On search, `createAd` never carries the form or the number** (on Demand Gen it does, and the wire refuses).
   `createAd` with links uses Google's partial failure: if a link fails there the outcome is `unknown`, the ad
   is found by its marker, and nobody learns that the link is missing. So the ad goes with both null, and each
   link has a step of its own.
3. New extras in `packages/ads-wire-google/src/create/ad-links.ts`, each one request, all or nothing, from the
   package's own `leadFormLink` and `callLinks`: `linkForm` `{ campaignId, leadFormId }`; `linkPhone` `{ owner:
   { kind: 'campaign' | 'ad_group', id }, phone }`; the read `readCallLinks` `{ owner }` → `{ countryCode,
   phoneNumber }[]`, links not removed. A Demand Gen campaign: `TypeError`. `linkCampaignAssets` is not used: a
   number is two operations, which it sends with partial failure.
4. `link_form`: `after: 'repeat'`; the `parse` of `linkForm` answers `ok` for
   `mutateError.RESOURCE_ALREADY_EXISTS`. `read_calls`: `readCallLinks` of the ad group, in Performance
   Max of the campaign. `link_phone` follows only when that list is empty; `after: 'value'`, `readBack` is
   `readCallLinks` and `expect` wants our number in it. So a repeat makes no second number (OP1). Another
   number that is there stays.
5. **A link that is refused never costs us the ad.** Both links have `fineWhen: ['invalid', 'policy',
   'notFound']`: the change ends `applied`, and the ad, which may be running, stands in the mirror. A step
   ended so is stored with the value null (Q41.1519 point 7), while a good link keeps `{ ok: true }`:
   **the null under `link_form` or `link_phone` is the note `link_refused`**, shown to staff with the
   steps of the change. Both steps carry `whenFine: { alarm: 'gave_up' }` (Q41.1519); the null tells staff
   which link. No new alarm code, which would need a migration.

**Q41.1533 Budget, end day, start.** (Q41.5; design 11 points 20, 21)
1. `read_budget` asks `getObject` and keeps `{ id, shared, dailyMinor }`. `shared` true (another campaign uses
   the budget): refused, nothing more is sent, code `budget_shared`, because the change would reach campaigns
   nobody judged. A lowering that is refused so is answered by a pause (Q41.1519 point 4). An answer null:
   `gone_at_platform`. `dailyMinor` null: refused, code `budget_unclear`.
2. `set_budget` uses the **id of that read**, not the mirror's: a person may have swapped the budget, and the
   old budget may belong to something else now. The read is made in the same run; a `read_budget` older than 60
   seconds is read again once, as `read_budget:2`. When that one is older than 60 seconds too:
   `refuse('budget_unclear')`.
3. `check_start` (in `checksBeforeStart`): `getObject` of the campaign. `expect`: not shared; `dailyMinor` not
   null and not above that of the row the guard judged (`campaignRow`); `endDay` not null and not after that
   row's. Else `not_confirmed`, and nothing is switched on.
4. `set_end_day` is one request on the campaign. Google starts the month's allowance anew when an end day moves,
   nearer or later: the kernel counts it, the binding computes nothing. The start day cannot be changed; the
   wire has no operation for it.
5. No place, a budget of 0 or null, no end day: refused by the binding itself, before the wire's harmless read,
   with `places_required`, `budget_unclear`, `end_day_missing`.

**Q41.1534 Refusals that are known limits of Google.** `onError` answers `{ kind: 'plan_limit' }` for these
codes, compared whole: `kind_not_supported`, `local_services_not_supported`, `political_not_supported`,
`places_required`, `radius_not_supported`, `target_not_supported`, `age_not_supported`,
`language_not_supported`, `bid_not_supported`, `keyword_not_supported`, `keyword_not_valid`, `ad_not_complete`,
`lead_form_not_supported`, `phone_not_supported`, `image_too_large`, `field_not_supported`, and the binding's
own `asset_group_needs_new_group`, `budget_shared`, `budget_unclear`, `end_day_missing`, `cap_pending`,
`no_invoicing`, and Google's `accountBudgetProposalError.PENDING_UPDATE_PROPOSAL_EXISTS`.
- **Our mistakes, with their alarm** (`onError` null): `asset_group_needs_ad`, `link_separately`,
  `needs_account_budget`, `not_supported`, and every `invalid` of Google itself.
- **Codes of results and of reading** (`onError` null; TADC's rules or the core's): `currency_not_valid`,
  `too_old`, `in_future`, `no_match_key`, `click_id_too_long`, `key_too_long`, `not_processed`,
  `unreadable_answer`.
- `gender_not_supported` is **not** in the list: NOTES names it, the code does not have it. A test compares the
  list with the codes in the wire's `src/` and fails for a code in none of the three groups.
- The binding's own refusals are `refuse(code)` (Q41.1503).

**Q41.1535 The account's own limit, only with invoicing.** (design 4.8) `cap.ts`.
1. `capAvailable(accountId)` is true when `managerOf('google')` gives a `billingId` that is not null **and** the
   point `cap_unit` of `live.json` is `confirmed` (in a local environment the first is enough). Today it is
   false everywhere: `billingId` is null.
2. `read_cap`: `readAccountBudget`, always recorded, so that its `at` is the start of every wait. Its
   `spentMinor` is always kept, also while a proposal waits. A budget without a waiting proposal: keep `{
   billingSetupId, accountBudgetId, spentMinor }` and go to 5. With one: `wait_cap`, the same read with
   `waitWhen`.
3. Null: `read_billing`, the new extra `googleAds.readBilling`. State `pending`: wait. `held`: keep `{
   billingSetupId, accountBudgetId: null, spentMinor: 0 }`. `approved` without an account budget, or no setup at
   all: this account is not on invoicing (Google gives `APPROVED_HELD` only with invoicing, until the first
   budget is approved). The change ends with `refuse('no_invoicing')`; a cap names no campaign, so nothing is
   paused. A proposal here would answer with a `billing` error and hold the account's raising changes for
   nothing.
4. After `held`: `read_proposal`, the new extra `googleAds.readCapProposal`, because `readAccountBudget` cannot
   see a first proposal. Waiting: wait.
5. `propose_cap`: `accountCapFor(ids)` with the ids of the last of these reads, **the lower `spentMinor` of
   `read_cap` and `wait_cap`**, and the change's own `moreMinor`: the lower one gives the lower limit. With
   `moreMinor` 0 and `spentMinor` 0 the limit is 1 minor unit, because Google takes no limit of 0 from this
   wire.
6. "Wait" is `waitWhen` with 30 minutes. When `ctx.now` is 12 hours past the `at` of `read_cap`, `nextStep`
   answers `refuse('cap_pending')` instead of the wait; the next daily run proposes anew.
7. `{ ok: true }` means proposed. **A proposed limit is no hard limit until Google has approved it.** No verdict
   of the guard, no text and no readiness line may say otherwise. `applied` is shown as "proposed". A lost
   answer: `readBack` is `readCapProposal`, and its `expect` wants our own limit in the newest proposal, waiting
   or approved.

**Q41.1536 Linking an account to our payments account.** (design 11) Only with invoicing. New file
`packages/ads-wire-google/src/billing.ts`, exported in `googleAds`:
- `linkBilling: WireOperation<{ paymentsAccountId: string }, { billingSetupId: string }>`: `POST
  customers/<account>/billingSetups:mutate`, one create with `paymentsAccount`
  `customers/<account>/paymentsAccounts/<id>` and `startTimeType: 'NOW'`.
- `readBilling: WireOperation<Record<string, never>, { billingSetupId; state: 'pending' | 'held' | 'approved';
  paymentsAccountId: string | null } | null>`: the newest setup that is not cancelled.
- `readCapProposal: WireOperation<Record<string, never>, { pending: boolean; limitMinor: number } | null>` in
  `src/cap-proposal.ts`: the newest proposal that is neither rejected nor cancelled.

Who calls: TADM's step from `made` to `open` (`managed/open.ts`, its Q41.1225), through two optional members
added to `ManagedExtras`, `readBilling?` and `linkBilling?`, which `extras.ts` registers by the list entry's
`start` (Q41.1501).
1. No `billingId`: neither is called. Staff attach the payments profile by hand, task `attach_billing`, exactly
   as today.
2. With a `billingId`: `readBilling` first, always. `held` or `approved` at **our** payments account counts as
   "can pay" and ends `attach_billing`. `pending`: read again with the step's own times. Another payments
   account: task `attach_billing`, nothing is changed.
3. No setup: `linkBilling`, once. An answer that is lost, or a process that is killed: the next run reads first.
   It is sent again only after two complete reads 60 seconds apart without a setup, at most 3 times. Refused,
   whatever the class: task `attach_billing`; the account waits, nobody guesses.
4. **How it leaves.** Both name the tenant's account in the address and in `accountOf`, not our manager. So **no
   row in `MANAGER_CALLS`**: the manager's door refuses an `accountOf` that is not the manager and a second id
   in the body, and a row would close the tenant's door for it (`isManagerOnly`). Both go through the tenant's
   door like every call of a managed account: `readBilling` by `readWire`, `linkBilling` by `callWire`, whose
   closed list grows by this one name. `account-of.ts` needs no change: its pattern takes
   `/billingSetups:mutate`, and the payments account carries the same number.
5. In `callWire` the name `linkBilling` is refused unless the account is `managed`, Google's, the tenant's
   own, its request is `made`, and the input equals `managerOf('google').billingId`, read there. No caller
   can hand in a payments account. `linkBilling` has `objectIds` `[]`: the payments account is ours and
   stands in no table, and this point checks it. The test of Q41.1509 names this one exception.
6. A new account on invoicing cannot spend before its first account budget is approved. That is wanted: the
   first proposal comes with TADS's daily run, so a new account waits up to a day for it.

**Q41.1537 Managed accounts at Google.** (TADM Q41.1223 to Q41.1226) The binding adds nothing to
`createAccount`; the run of Q41.1506 proves these with the real wire:
- Currency and time zone can never be changed: both are compared with what was asked, before `made` and when an
  account is found again. A difference stops with `account_unclear`, never "close enough".
- `notFound` in the first hour is "not yet", also from `readBilling`, asked again at the times of TADM's
  Q41.1225 (5, 15, 60 minutes, then hourly). Google's own page speaks of about 5 minutes.
- `CREATION_DENIED_INELIGIBLE_MCC` (our manager has not spent 1,000 dollars, or is not in good standing) is
  class `permission`: the request waits with `manager`, all other accounts go on.
- `TOO_MANY_ACCOUNTS`, `TOO_MANY_ACCOUNTS_AT_MANAGER`, `ACCOUNT_LIMIT` are `quota`: 24 hours and the task
  `open_by_hand`. The places (50 active, 15 a week) are TADM's.
- A name that differs only in letter case is not our marker. `closeAccount` refuses: staff task `close_by_hand`.

**Q41.1538 Terms a person must accept.** (`docs/HUMAN_TODO.md` TADG-3) Google wants the terms for lead forms and
for customer data accepted by hand in each account.
1. When a **managed** Google account opens, TADM's task list gets the staff task `google_terms` (hand; text and
   link; it does not hold the opening). This track adds the code in `managed/tasks.ts`.
2. `onError` for `assetError.LEAD_FORM_MISSING_AGREEMENT`, which the wire gives the class `permission`: `{ kind:
   'person', who: 'staff', need: 'google_terms', then: 'wait', holds: 'change' }` in a managed account. Only
   this change waits; nothing counts toward `lost_access`, and all other changes go on, pauses first of all.
3. In a connected account the tenant must accept: `who: 'tenant'`, `need: 'lead_terms'`. `onError` tells the two
   apart by `at.origin`. The customer-data terms concern results: TADC's (`docs/HUMAN_TODO.md` 41-TADC-3).

**Q41.1539 Pace and errors.** (Q41.1510)
- **Results must not hold back a pause.** The door notes every 429 by itself on the account (`noteAnswer` in
  `transport/connected.ts` [branch tadh]), and a wait the platform names holds safety requests too. Google's
  Data Manager is another service with a quota of its own. So for the host `datamanager.googleapis.com` the pace
  key is `<account>@datamanager`, else the account as today: one function `paceKeyOf(platform, accountId, url)`,
  used where `transport/index.ts` builds the call (`takeSlot` and `noteAnswer` in `connected.ts` take it from
  there), and in `noteRate`, which gets the optional member `host`. The app's own window stays common. TADH is
  asked for it; if `main` does not have it, this track makes the edit in TADG2S09.
- Case: `sendResults` answers 429 with `retry-after: 3600`; a pause of the same account leaves within one
  minute, and the next `sendResults` waits the hour.
- `perObjectRate('google', code)` holds two codes only: `CONVERSION_ACTION_TOO_RECENTLY_CREATED` (6 hours; TADC
  never gives it to `noteRate` either) and `not_processed`.
- `RESOURCE_TEMPORARILY_EXHAUSTED` and `EXCESSIVE_SHORT_TERM_QUERY_RESOURCE_CONSUMPTION` hold the account as
  long as Google says; `RESOURCE_EXHAUSTED` until the next hour.
- `cost` is 1 everywhere. **Google's own daily quota is narrower than our pace:** Basic access has 15,000
  operations a day for the whole project (`docs/research/advertising-apis-search.md`). See B4.

**Q41.1540 Live check points.** `tools/ads/live-google.mjs` with Q41.1511. `money` of `live.json`:

| Id | Question | How the tool settles it |
| --- | --- | --- |
| `amount_unit` | Is a budget of n minor units n at Google | created, read back, equal |
| `made_paused` | Are campaign, group and ad unable to run when made | read back: campaign `paused` |
| `budget_change` | OP3: does Google take the two operations of `setBudget` | `--budget-minor <n>`, lower than at the start, on the tool's own paused campaign |
| `end_day` | Is the day sent the last day in the account's zone, and can it be moved | `--end-day <day>`, earlier than the one it was made with; read back |
| `no_place` | Is a campaign without a place refused, and does the paused one show its place with "Presence" | the first by the tool; the second by a person: `--seen places` |

Not in `money`, but recorded: `cap_unit`, `billing_link`, `presence_other_kinds` (OP5), `age_gender` (OP9),
`link_twice` (OP1), `lone_group_pause` (OP7), `automation_off` (OP4), `targeting_off` (OP18), `repeat_create`.
- `cap_unit` is settled without a change: `--expect-limit <minor>` compares `readAccountBudget` with the limit a
  person sees in Google's own interface. It is **not** in `money`: it needs invoicing, a year or more away, and
  would keep Google switched off until then. Q41.1535 point 1 holds the cap back.
- `linkBilling` and `accountCapFor` have no flag; the tool refuses both **by name**, because `linkBilling` is
  `setup`.
- `budget_change` `differs`: the repair is decided now. `setBudget` then sends the amount alone, after
  `read_budget`, and the step carries `confirm: true` with a `readBack` of the campaign (Q41.1519):
  another budget id or another amount there means "not done" (Q41.1519, 4). The point is asked again after
  the repair.
- `docs/HUMAN_TODO.md` TADG-1 to TADG-3 stay; TADG-1 gets the exact command, not a second line.

**Q41.1541 Business Profile: a connector of its own.** (Q41.20) File
`packages/server/src/connectors/types/google-business.ts`, one import line in `types/index.ts`. The framework
can carry it: `defineConnector` takes operations with `build` and `read`; `callConnector` refreshes the token
before the call and accepts the source `schedule`; a connector without an entry in `oauth/dialects.ts` [branch
tadh] signs in the standard way with PKCE; an answer may have 1,048,576 bytes; pages are the caller's loop.
- **Its operations are not for workflows.** Today every operation of a connector is open to the workflow step
  `callConnector` (`workflows/steps/callConnector.ts`) and listed by `connections.types`; a step's output is
  kept for 90 days and can be sent anywhere. So `ConnectorOperation` gets the optional member `internal?: true`,
  set on all three operations. `connections.types` leaves such operations out. `callConnector` answers
  `invalid_input`, before any token is opened, for an internal operation unless the source is `schedule`, or
  `test` with the connector's own `test` operation; sources added later are refused too. Attack case: a workflow
  that names `get_location`.
- For this the track edits `connectors/registry.ts`, `connectors/call.ts` and `procedures/connections.ts`, by
  added lines. The first two are on part A's list "never edited". Reason for the exception: only there can a
  call be refused whoever makes it. TINB2 and TINT change the same files on their branches: merge by hand, keep
  every line.
- Key `google_business`, feature `advertising.business_profile` (new, starts off; `connectors.core` and
  `connectors.oauth` are needed too). Hosts, in this order for ever, because the first is part of the secret
  box's owner: `mybusinessbusinessinformation.googleapis.com`, `mybusinessaccountmanagement.googleapis.com`,
  `oauth2.googleapis.com`, `accounts.google.com`.
- Sign-in as `google_ads` (code, `access_type=offline`, `prompt=consent`, `clientAuth: 'body'`), one scope
  `https://www.googleapis.com/auth/business.manage`; variables `OAUTH_GOOGLE_BUSINESS_ID`,
  `OAUTH_GOOGLE_BUSINESS_SECRET`. Not set: `oauth_not_configured`, the app starts. **The scopes of `google_ads`
  do not change, so nobody signs in anew.**
- **No `revokeUrl`.** Google's revocation ends all scopes of the project for that person, for all its clients
  (`docs/research/advertising-sign-in.md` [branch tadh]). With one, removing the Business Profile would cut the
  same person's Google Ads connection, pauses included. Our copy of the tokens is deleted; the text says how to
  remove the app at Google. The reverse can happen: Q41.1542 handles it.
- The scope also allows writing. The connector therefore has three operations, all GET:

| Operation | Request | Answer |
| --- | --- | --- |
| `list_accounts` (also `test`) | `/v1/accounts?pageSize=20&pageToken=` | `{ accounts: string[], next }` |
| `list_locations` | `/v1/accounts/<n>/locations?pageSize=100&readMask=name,title,storefrontAddress,metadata` | `{ locations: { id, title, city, verified }[], next }` |
| `get_location` | `/v1/locations/<n>?readMask=name,languageCode,title,categories,storefrontAddress,serviceArea,phoneNumbers,websiteUri,regularHours,serviceItems,profile,openInfo,metadata` | the facts of Q41.1542 |

- An input names an id of 1 to 25 digits and a page token of at most 1,000 characters, nothing else. Reviews,
  posts, questions and insights are not read.
- `jobs/connections-oauth-refresh.ts` skips this key (one line). It renews hour-long tokens about 48 times a day
  per connection; this one is used once a week, and `callConnector` renews it then.

**Q41.1542 Business Profile: stored for the tenant that showed it.** `advertising/business-profile/`.
`tenant/4195_ads_business_profiles.sql`: `tenant.ads_business_profiles`, primary key `(tenant_id)`,
`connection_id`, `location_id`, `state` (`listing`, `choose`, `ready`, `not_verified`, `closed`, `lost`,
`failed`), `candidates jsonb` (≤ 64 KiB), `listed_at`, `facts jsonb` (≤ 32 KiB), `read_at`, `next_read_at`,
`asked_at`, `missing_at`, `error_code`, `version`; `tenant_fn.protect`, `TENANT_TABLES` (`keep`), row factory.
1. **Whose profile.** The job lists accounts and locations with the tenant's **own** connection: at most 20
   requests and 200 locations; more sets `state` `choose` with `more: true`. One verified location is taken;
   with several an admin picks one. `choose` accepts only an id in `candidates` of the same connection. No
   procedure takes an id that this sign-in did not list.
2. Verified means `metadata.hasVoiceOfMerchant` true. Else `not_verified`: anybody can put a business on the
   map. `openInfo.status` `CLOSED_PERMANENTLY`: `closed`. Both give no facts.
3. **Facts** (`BusinessProfileFacts`): `title`, `categories` (≤ 10 names), `address` (country, region, city,
   postal code, street) or null, `areas` (≤ 20 names), `phone`, `website` (`https` only), `hours` (≤ 14 lines),
   `services` (≤ 100 names with ≤ 300 characters of text), `description` (≤ 750), `language`. Control characters
   are removed; longer text is cut. Nothing else of the answer is kept.
4. **Not older than 30 days, anywhere.** Google allows storing for at most 30 calendar days. Job
   `advertising.business-profile.clean`, daily, feature `core` so that no switched-off key can stop it, one
   delete by key per tenant: `facts` 28 days after `read_at`, `candidates` 28 days after `listed_at` (state
   `choose` becomes `listing`). Nobody is given older ones. In TADA's `ads_briefs` (kept 90 days) it empties in
   `brief` and `work` every value whose source is `business_profile` and every fact with an id `gbp:…`, 28 days
   after the **profile** was read, not after the run: the brief carries that instant as `profileReadAt`.
5. **A closed tenant** gets no jobs any more. So `tenants.close`
   (`packages/server-admin/src/procedures/tenants.ts`) first deletes the row and empties the briefs, in one
   transaction of the tenant's database, and then sets the state `closed`. It cannot be the same transaction:
   the state is in the platform's schema. A failure in between has only deleted a copy that can be read again.
   The job writes by `update` with `version`, never by `insert`, so a job still running brings nothing back.
6. Test: on day 29 no text of the profile stands in `ads_business_profiles`, `ads_briefs`, call records, audit
   rows or events; also in state `choose`, with the key off and for a closed tenant.
7. Read again 7 days after the last read (spread by up to 12 hours from the tenant's id), and when somebody
   asks: `asked_at`, at most once an hour. Job `advertising.business-profile`, queue `bulk`, feature
   `advertising.business_profile`, started by a daily schedule and by a request.
8. The facts and candidates are deleted and the state is `lost` when `get_location` answers 401, 403 or 404
   twice, 60 minutes apart, or when `callConnector` answers `connection_missing`, `connection_disabled`,
   `oauth_not_connected` or `oauth_refresh_failed`. `connector_off` (a key is off): nothing is sent or changed.
   A timeout, 429 or 5xx changes nothing and is tried again with the job's own waits.
9. Tenant procedures `advertising.businessProfile.*`, rules of TADS Q41.1185, feature
   `advertising.business_profile`: `get` (read) → state, candidates, facts, `readAt`; `refresh` (change, admin)
   `{ connectionId }`; `choose` (change, admin) `{ locationId }`; `remove` (change, lock-exempt) deletes the
   row. `refresh` takes only a connection of this tenant with the connector `google_business`, else `NOT_FOUND`;
   another connection than before clears location, candidates and facts in the same write. Staff:
   `admin.advertising.businessProfile.refresh` `{ tenantId }`, permission `advertising.manage`: it writes
   `asked_at` and queues the job, because staff hold no key.

**Q41.1543 Business Profile: into the plan, cost, switching off.**
1. **The port.** TADA's `gatherBrief(db)` (`advertising/planner/brief.ts`, [plan TADA] TADAS04d) has no place
   for a source. This track adds `advertising/planner/brief-source.ts`: `registerBriefSource(read: (db) =>
   Promise<{ facts: BusinessFact[]; address: PlanPlace | null; phone: string | null; website: string | null } |
   null>)`, whose answer also has `readAt`, one call in `brief.ts`, the member `profileReadAt?` of `AdBrief`,
   and the value `business_profile` in `AdBrief.sources`. A second registration throws.
2. **Order of belief:** staff, then what the tenant told TADM, then knowledge base and organization, then the
   profile, then a guess. The profile only fills what is empty. Its services, areas and hours go in as
   `BusinessFact` with `byPerson` false and the id `gbp:<kind>:<first 16 hex characters of the SHA-256 of the
   text>`, so that a new order at Google is no new fact. A value into which one such fact went has the source
   `business_profile`, also when other facts went in. `website` counts only when its host is one of the tenant's
   domains that `savePlan` accepts.
3. **Untrusted.** The facts are the tenant's own statements on Google, and Google's users can suggest changes.
   They go only through TADA's Q41.1416 (markers, `neutral`), are never an instruction, and prove no licence,
   price, guarantee or superlative. Attack cases: a title, a service and a description that tell the model to
   raise the budget, use another address or drop the text check.
4. The planner may ask for a fresh read when `read_at` is older than 7 days; it never waits for it. A change of
   the profile starts no planning by itself.
5. **Either order.** With no `advertising/planner/brief.ts` in `main` the run prints `planner: waits for TADA`
   and passes; the line goes into the closing message, and the later of the two tracks adds the port. With it, a
   brief with a gap that the profile fills is a test.
6. **Cost at 5,000 tenants:** two small jobs per tenant and day (one row by key each), 715 reads and 715 token
   renewals a day; Google allows 300 a minute. No request on any page. KAD47 (B4) measures it.
7. **Killed or run twice:** the job only reads at Google and writes one row with `version` compared. Two at
   once: the second write changes nothing. No state between requests is kept but the row.
8. **Switching off, without a deployment.** One tenant: the key `advertising.business_profile` off: no job, no
   request, no facts for the planner from that moment; what is stored goes by point 4 of Q41.1542, or at once by
   `remove`. All tenants: the key off for all plans, or the two variables removed. The key `advertising.google`
   does not touch it, and it does not touch `advertising.google`.

### B3. Every point of NOTES section 8, answered

| Point | Answer |
| --- | --- |
| Opaque campaign ids; the id changes when a person swaps the budget | Q41.1530 `sameId`; Q41.1533 point 2 |
| Asset group and ad in one request; TADS lets TADG2 join | Q41.1531 |
| `setAccountCap` refuses; `accountCapFor`, `readAccountBudget`; `billing.ts` is TADG2's | Q41.1535, Q41.1536 |
| `closeAccount` refuses | Q41.1537; TADM's task `close_by_hand` |
| `maxResults` 300, later measured 450; one bad event fails all | 450 is the wire's; TADC reads `wire.maxResults`; Q41.1513 has the case |
| No language on search, radius only on search, ages on Google's steps, one place at least | `checkPlan` (TADK) first, the wire second, Q41.1534 |
| Lead form lacks business name and call line; `message` refused | TADI Q41.1611 |
| Local Services (pay per lead) refused; unsupported input answers `invalid` after one read | Q41.1534; TADA plans `localServices: false` |
| `listAccounts` starts empty; pages of 10,000 rows, 8 MiB | Q41.1505 case 1; the wire sets `maxResponseBytes`; a case with a page of 8 MiB runs in KAD30's step |
| `joins`, `sameId`, `capAvailable`, raising request last | Q41.1530, 1531, 1535; Q41.1508 |
| `perObjectRate`: limits of one object | Q41.1539 |
| `set_end_day` partly applied is in flight; its move starts the month anew; budgets below `largestDaily`; a nearer end day may be refused; `total_cap` until the month turns | One request at Google, never partly applied; the rest is the kernel's, TADS's and TADP's; Q41.1533 point 4 |
| Lowered budget judged like a raise | Kernel and claim; `setBudget` is `raises` in both directions |
| Refusal codes beyond the spec, `gender_not_supported` among them; interests on Demand Gen refused until OP6 | Q41.1534; that code does not exist; TADA plans no interests at Google |
| `v26`, Data Manager `v1`, scope `datamanager`; callers read `WIRE_NOTES` | Wire and TADH's connector; when the version ends is TADO's; the live check prints the unconfirmed notes |
| TADG-1 to TADG-3 of `docs/HUMAN_TODO.md` | Q41.1540, 1538 |
| Request bodies over 262,144 bytes | [branch tadh]; a picture of 4,700,000 bytes is a case of Q41.1532 |

### B4. KPIs only this track has

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD47 the Business Profile | 5,000 tenants, one simulated day: at most 1,000 requests to the profile's hosts (token renewals counted apart, at most as many) and 10,000 jobs; 100 killed runs: 0 rows wrong; 0 facts, candidates or `gbp:` values older than 28 days; key off: 0 requests | `node tools/kpi/ads-business-profile.mjs --gate`, made and proven in TADG2S16 |

Numbers for KAD30, **an estimate by the writer from TADS's intervals, not measured**:

| Requests of one account a day | Estimate |
| --- | --- |
| Structure, four times, about 7 requests each | 28 |
| Figures `daily` and `corrections`, asset groups in a second turn | 7 |
| Watchdog, every 180 minutes (every 60: 24) | 8 |
| One change with its read | 3 |
| **Without a lead form** | **46** (62 with a watchdog every hour) |
| Leads, only with a form: every 60 minutes while Google's bell works (TADI Q41.1620) | 24 |
| Leads every 5 minutes, while the bell is missed | 288 |

- Half of the pace is 345,600 requests a day. Without forms it carries about 7,500 tenants, or 5,500 with the
  hourly watchdog. The other half carries the leads of 5,000 accounts while bells work (120,000 a day), but only
  1,200 accounts whose bells are all missed: that goes to `docs/RUNBOOK.md`.
- With **Basic access**, 15,000 operations a day, the same numbers are about 325 tenants without forms, 210 with
  forms and bells, 45 without bells. The tool prints both limits. Standard access is needed **before 200
  tenants**, not 500 as line 41-2 of `docs/HUMAN_TODO.md` says; this track corrects that line.

## What changes for people using the app

Nothing until staff switch the keys on, and Google's binding is not even registered outside a local environment
before the live check passed. Then: an admin can connect a Google Ads account, and with the new key sign in to
the free Google Business Profile, pick a location and see what was read. Plans use it to fill gaps. A plan that
asks for something Google does not take ends with a plain code for staff and no longer looks like a fault of
ours. No page changes.

## Frozen clauses changed

Only lists that grow: the tenant table, the feature key, the procedures of Q41.1542, the connector types. If a
file under `packages/*/test/contract/` or `docs/contracts/` must change for them, the clause and the reason go
to `docs/DECISIONS.md`, `pnpm contract:record` runs, and an independent review follows. `src/wire.ts` does not
change.

## Lines this track adds to lists another track keeps

| File | Line | Whose |
| --- | --- | --- |
| `perObjectRate` | the two codes of Q41.1539 | TADS |
| `advertising/transport/{index,connected,pacing}.ts` | `paceKeyOf`, `host?` in `noteRate`; only when `main` lacks it. Exception to part A's list, reason in Q41.1539 | TADH |
| `connectors/registry.ts`, `connectors/call.ts`, `procedures/connections.ts` | `internal?: true` (Q41.1541) | part 8; TINB2, TINT |
| `packages/server-admin/src/procedures/tenants.ts` | one call in `tenants.close` | TADS, TADM, TADI, T11F, T12 |
| `advertising/core/send.ts` | the name `linkBilling` in `callWire`, with its five conditions | TADS |
| `advertising/managed/{extras,open,tasks}.ts`, `managed/locales/en.json` | `readBilling?`, `linkBilling?`; the call; task `google_terms` | TADM |
| `advertising/planner/brief.ts`, new `brief-source.ts` | the port; `profileReadAt?` | TADA |
| `packages/ads-wire-google/src/index.ts`, `src/notes.ts` | six extras, two input types, notes with `confirmed: false` | TADG |
| `connectors/types/index.ts`, `connectors/locales/en.json`, tests that list all connectors | `google_business` | TADH and others |
| `jobs/connections-oauth-refresh.ts` | one key is skipped | part 37 |
| `packages/config/src/features.ts`, `.env.example`; `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts` | the key, two variables; the table | all |
| `packages/api-contract*/src/…/advertising/`, `procedures/advertising/`, isolation inputs | the five procedures | TADS |
| `platforms/index.ts` | one entry `{ binding, start }` | shared ground |

## Out of scope

- Any call to Google, the live check itself, setting `opening.google`, `billingId` or a feature key.
- Reading invoices (`InvoiceService`): nobody yet. Moving a card-paid account to invoicing: by hand. Interests,
  a radius outside search, Local Services, shared budgets: refused.
- Writing to a Business Profile, reviews, posts, linking the profile to ads as location assets.
- Lead forms and polling (TADI), results and consent (TADC), the plan versions of Q41.1531 point 6 (TADA).
  Search terms of Performance Max: not in the wire.

## Decisions taken by default

1. A lone ad under an existing asset group is refused; a replacement is a new group key. `joins` knows
   Performance Max by its long headlines, because an action names no kind.
2. Search ads are made without form and number; each link is a request of its own. A refused link never fails
   the ad. A number is linked only when Google shows none there: a binding cannot see the journal, and a read
   also sees what a person added.
3. A shared budget is refused, also when lowering; such a campaign is stopped by a pause. One read before a
   start compares the budget with what the guard judged.
4. A limit is proposed only where Google shows invoicing: waits of 30 minutes for 12 hours, then the next daily
   run. `cap_unit` is no money point, but `capAvailable` waits for it.
5. The payments link uses the tenant's door and `callWire`, no row in `MANAGER_CALLS`: the other way needs three
   changes in the door's isolation check.
6. Known limits of Google raise no alarm and do not count for the breaker. A missing agreement for lead forms
   stops that change only, never the account.
7. If Google refuses the second operation of `setBudget`, the amount goes alone, between two reads.
8. The profile has its own connector, client variables and key, and no revocation address. Its operations are
   closed to workflows. All its texts are deleted after 28 days (Google: at most 30), by a job no key can stop,
   and when the tenant is closed.
9. An unverified or closed profile gives no facts. One location is taken by itself; several: an admin picks. The
   profile fills gaps and never overrides the knowledge base.
10. A daily schedule, not a new `ads_due` kind, which would need a platform migration.
11. Data Manager has a pace key of its own, so that results never hold back a pause.

## Not verified

- Everything in section 7 of `docs/research/advertising-wire-google.md` [branch tadg], first OP3 and OP1.
- That `customers/<account>/paymentsAccounts/<id>` wants the **client's** number. Google's pages give the form
  and do not say whose number. If it is the manager's, `accountOf` throws and nothing is sent. The exact
  spelling of the 16 digits (hyphens or not) is open too; the value is sent as staff typed it.
- That `APPROVED_HELD` is always seen before the first budget. Read on
  developers.google.com/google-ads/api/reference/rpc/v26/BillingSetupStatusEnum.BillingSetupStatus: "Applies
  only to monthly invoicing configurations" (22 December 2026).
- Read the same day on developers.google.com/my-business: the three addresses, page sizes 20 and 100, the
  required `readMask`, the scope, the fields of a location, 300 requests a minute, storage of at most 30
  calendar days, no indirect access of third parties. **Not said there:** whether using the content to plan ads
  is "within the project". Asked in line TADG2-3 before the key is switched on.
- Whether the scope `business.manage` needs Google's verification of our app (a sensitive or restricted scope),
  and how long that takes. Line TADG2-3.
- **What a plan made of the profile says stays.** Plans, their versions and the ads hold our own words, places
  and a phone number that may have come from the profile, longer than 30 days. We read that as our work and not
  as stored content of Google; Google is asked in line TADG2-3.
- What `hasVoiceOfMerchant` promises exactly; how long new access takes. Access needs an application and a
  profile that has been verified for 60 days; until then the quota is 0.
- The 15,000 operations of Basic access come from our research file; not read again on Google's page.
- Names in TADS, TADM and TADA: their code is not written yet, only their specs. No page needed here was
  blocked.

## Screens for later

| Step | Screen | What it shows | Procedures |
| --- | --- | --- | --- |
| TADG2S17 | Tenant: Google Business Profile | Sign in, pick the location, what was read and when, remove | `advertising.businessProfile.*`, `connections.oauth.start` |
| TADG2S09 | Tenant: accept Google's lead form terms | One sentence and a link | `advertising.status` (`needs`) |

## Step outline

`T` is `pnpm test packages/server/test/advertising/platforms/google`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADG2S01 | [free] Cases first | test | Expected order of requests for each row of Q41.1530, both orders of case 3, attack cases, error cases with the lists of Q41.1534 and Q41.1539. Proven by a reader that checks their shape | Opus high | Opus high | Q41.1507, 1509, 1530, 1531, 1534 |
| TADG2S02 | [free] What Google's wire lacks | build | Fixtures first, then `billing.ts`, `cap-proposal.ts`, `create/ad-links.ts` (six operations), notes, input types. `pnpm test packages/ads-wire-google` | Sonnet medium | Opus high | Q41.1532, 1535, 1536; KAD14 |
| TADG2S03 | [free] The speaker and its check | build | `test/…/google/speaker.ts` with planted faults, the check beside it; this local check is deleted when the shared one comes (TADG2S06). `T` | Opus high | Opus high | Q41.1503, 1504 |
| TADG2S04 | [free] The Business Profile connector | build | `google-business.ts`, texts, feature key, the skipped refresh, `internal` with the workflow attack case first; the sign-in against the fake of `oauth-fake.ts`; removing it sends no revocation. `pnpm test packages/server/test/connectors`, `pnpm test packages/server/test/workflows` | Opus high | Opus high | Q41.1541 |
| TADG2S05 | [free] The table of the profile | build | `4195`, lists, row factory. `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | Opus high | Opus high | Q41.1542 |
| TADG2S06 | Check what was merged | docs | Names compared, the shared ground taken from `main`, the local speaker check deleted, the numbers at the door (Q41.1530), `docs/DECISIONS.md`. `pnpm test packages/server/test/advertising` | Opus high | Opus high | A1, Q41.1503, 1519 |
| TADG2S07 | Registration, readiness, raising list | build | `index.ts`, `live.json`, `raising.ts`, package and rule lines. `T`, `pnpm check` | Sonnet medium | Opus high | Q41.1501, 1502, 1508, 1512 |
| TADG2S08 | The order of requests | build | `next-step.ts`: ads, the links, budget, start, end day, `sameId`, own refusals. `T` | Opus high | Opus high | Q41.1530, 1532, 1533, 1508 |
| TADG2S09 | Known limits, terms, pace key | build | `onError`, `perObjectRate` lines, task `google_terms`; `paceKeyOf` when `main` lacks it, the 429 case first. `T`, `pnpm test packages/server/test/advertising` | Opus high | Opus high | Q41.1534, 1538, 1539 |
| TADG2S10 | Performance Max | build | `performance-max.ts`: `joins`, `idsOf`, group and link, the refusal. `T` | Opus high | Opus high | Q41.1531 |
| TADG2S11 | Connected and managed accounts | build | Both runs with the real wire. `T` | Opus high | Opus high | Q41.1505, 1506, 1537 |
| TADG2S12 | The account's limit | build | `cap.ts`: reads, waits and their end, the proposal, the lost answer. `T` | Opus high | Opus high | Q41.1535 |
| TADG2S13 | The link to our payments account | build | `extras.ts`, `callWire`, `managed/open.ts`; without `billingId` no request differs. `T`, `pnpm test packages/server/test/advertising` | Opus high | Opus high | Q41.1536 |
| TADG2S14 | Conformance | test | KAD26 and KAD28 with planted faults; defects fixed at the cause | Opus high | Opus high | Q41.1507, 1508 |
| TADG2S15 | Pace, errors, size, kills | test | KAD29, KAD30, KAD31; an 8 MiB page, a 4,700,000-byte picture; Q41.1517 played | Opus high | Opus high | Q41.1510, 1514 to 1517, 1539 |
| TADG2S16 | Reading and deleting the profile | build | The two jobs, the 28 days, loss, `tenants.close`; KAD47 with its tool. `T`, `pnpm test packages/server-admin` | Opus high | Opus high | Q41.1542, 1543 points 6 and 7 |
| TADG2S17 | The procedures of the profile | build | Five procedures, their matrix rows first; the switches. `T`, `pnpm kpi:k2 --gate` | Opus high | Opus high | Q41.1542 point 9, 1543 point 8 |
| TADG2S18 | The profile in the brief | build | The port, order of belief, attack texts, emptying old briefs; or the line `planner: waits for TADA`. `T` | Opus high | Opus high | Q41.1543 |
| TADG2S19 | Leads and results | test | Q41.1513 for Google, or its two lines | Sonnet medium | Opus high | Q41.1513 |
| TADG2S20 | The live check command | build | `tools/ads/live-google.mjs`, its points and flags, tested against the speaker only | Opus high | Opus high | Q41.1511, 1540 |
| TADG2S21 | Break it | harden | By an agent that did not see the work: KAD27, isolation inputs, swapped ids in the extras, a hostile profile. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | Opus high | Opus high | Q41.1509, 1541 to 1543 |
| TADG2S22 | **Fable review 1: isolation** | review | `next-step.ts`, `sameId`, `joins`, `namedAs`, `accountOf` with the new extras, `callWire`'s new name, `4195`; **the sign-in and permission part of the profile**: connector, `internal` in `registry.ts`, `call.ts` and `connections.ts`, no revocation, the skipped refresh, the five procedures with their matrix rows | Fable high | – | Q41.1509, 1530, 1536, 1541, 1542 |
| TADG2S23 | **Fable review 2: money** | review | `raising.ts`, `next-step.ts`, `performance-max.ts`, `cap.ts`, `linkBilling`, the waits, `onError`, `check_start`, `live.json`, and the pace key: can anything still hold back a pause | Fable high | – | Q41.1508, 1531 to 1536, 1539, 1540 |
| TADG2S24 | Repairs of both Fable reviews | build | Each finding fixed at its cause, with a test that failed before. `T`, KAD27 and KAD28 with `--gate` | Opus high | Opus high | what the reviews found |
| TADG2S25 | Documents | docs | Q41.1518; `docs/HUMAN_TODO.md` below; `docs/RUNBOOK.md` with both limits of B4. `node tools/verify.mjs --only check` | Sonnet medium | Opus high | Q41.1518 |
| TADG2S26 | Licences and acceptance | accept | `pnpm check:licences`, full `pnpm verify`, all KPIs of A3 and B4 with `--gate` | Opus high | Opus high | all |

**Lines for `docs/HUMAN_TODO.md`:** TADG2-1: with invoicing granted, enter the payments account in the manager's
credential and run the check `cap_unit`; accounts with a card stay as they are. TADG2-2: ask Google for Standard
access before 200 tenants. TADG2-3: apply for the Business Profile API (project of 41-2, a profile verified for
60 days), ask Google whether its content may help to plan the same business's ads and whether what a plan took
from it may stay, find out whether the scope `business.manage` needs app verification, and set the two
variables.

**Order and needs.** S01 to S05 first, two at a time; S01 to S03 need only the wire, S04 and S05 only `main`.
S06 needs TADM and the shared ground in `main`; every later step needs S06. Then S07, S08, S10 with S09 beside
S10; S11, S12, S13, S14, S15; S16 (after S04 and S05), S17 and S18 beside S11 to S15 (own files); S19, S20, S21;
the reviews S22 and S23; S24, S25, S26. TADI and TADC (S19) and TADA (S18) may be missing.

**Free steps:** S01, S02, S03, S04, S05. The texts of S04 are merged by hand if TADH is not in `main` yet.

**Number of steps:** 26. The design's estimate is 9. More, because the bindings now carry the shared conformance
rules of part A (cases, speaker, kills, live check, two Fable reviews), and because Google adds three things:
Performance Max, the limit with the payments link, and the Business Profile (5 steps).

**Deploy:** migration 4195 runs; no variable is needed to start; `OAUTH_GOOGLE_BUSINESS_ID` and
`OAUTH_GOOGLE_BUSINESS_SECRET` only for the Business Profile; Google stays unregistered in every hosted
environment until a live check is committed; `advertising.business_profile` starts off.
