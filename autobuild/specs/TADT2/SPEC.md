# Spec of track TADT2: the TikTok binding

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Of
`docs/design/part-41.md` the session reads sections 3.1, 4.8, 10.1 and 11 (points 13 and 17, and "Notes for
tracks"). Where the design and this spec differ, **this spec wins**. Step ids: `TADT2S01` to `TADT2S22`.
Migration: `tenant/4198`. Branch: `claude/final-build-tadt2`. Needs: TADM (with it TADS, TADK and TADH) in
`main` (the TikTok wire is there since `3d3529be`); the shared ground of the bindings; TADI and TADC only for
step TADT2S15. The chain rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`;
`autobuild/COORDINATION.md` wins over both.

This track connects the finished TikTok wire to the server's core. It adds the two requests TikTok needs for a
button on an ad, says in which order requests go, and closes the gaps that would stop every TikTok ad today. It
registers the requests that move money between our Business Center and a customer's account; the rules of that
money stay TADM's. It proves all of it with the real wire against a simulated TikTok. It builds the command
with which staff check TikTok later. It calls no platform, spends nothing, moves no money and builds no screen.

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

## Part B: what differs for TikTok

`W` is `packages/ads-wire-tiktok/src`, `core/`, `limits/`, `changes/`, `managed/` are below
`packages/server/src/advertising/`. TikTok's pages are named by their number:
`https://business-api.tiktok.com/portal/docs?id=<number>`. "BC" is TikTok's Business Center.

### B1. Where this platform starts

The wire was read in `main` (`3d3529be`), the door at `claude/final-build-tadh` [branch tadh].

- `W/index.ts` exports `wire`, `WIRE_NOTES` and types, nothing else. `apiVersion` `v1.3`, no end date, one
  host, `mediaBy: 'url'`, `maxResults` 650. TADM adds `managedExtras` in `W/transactions.ts` [plan TADM
  TADMS07].
- Absent: keywords, search terms, `setAccountCap`, `createLeadForm`, `subscribeLeads`, `getLead`, the three
  report operations, `manager.requestIdentity`, `.identityState`, `.closeAccount`. An action that needs one
  ends `failed`, `not_supported`, and nothing is sent.
- A refusal is a `TypeError` whose `cause` is a `WireError`, `invalid`, `not_applied` (`W/refuse.ts`). Creating
  a campaign or an ad group carries a `request_id` made from ours; **`createAd` has none** (`W/create-ad.ts`).
- `createAd` sends `call_to_action_list`. For a linked TikTok account TikTok's pages ask for
  `ad_configuration.call_to_action_id` instead (1843317390059522, 1847302878676994, 1843324592169986).
- `W/errors.ts` gives every error of class `rate` `retryAfterMs` 300,000, 40100 and 40016 among them.
- **The door refuses every TikTok ad as it stands** (`objects_missing`), and `listIdentities` for our BC:
  `transport/accounts.ts` [branch tadh] calls `identity_id` and `identity_authorized_bc_id` identities.
  Q41.1519 point 1 brings the first through, Q41.1579 the second.

### B2. Requirements

**Q41.1572 The button: three operations in the wire.** (Q41.2) `W/wire.ts` does not change. New file
`W/call-to-action.ts`, exported from `W/index.ts` as the frozen object `tiktokAds`:

```ts
export interface CallToAction { assetIds: string[]; text: string }
export const tiktokAds: {
  recommendCallToAction: WireOperation<{ goal: WireGoal; language: string }, CallToAction[]>;
  createCallToAction: WireOperation<{ entries: CallToAction[] }, { id: string }>;
  createAdWithCallToAction: WireOperation<CreateAdInput & { callToActionId: string }, { id: string }>;
};
```

1. `recommendCallToAction`, effect `read`: `GET /creative/cta/recommend/` (1739362202742785) with
   `advertiser_id`, `new_version` `true`, `objective_type`, `promotion_type`, `language`. `leads`:
   `LEAD_GENERATION` and `LEAD_GENERATION`; `visits` and `sales`: `WEB_CONVERSIONS` and `WEBSITE`; `calls`:
   refused, `not_supported`. `language` is two small letters. It is always sent, because TikTok takes `en` when
   it is missing.
2. It reads `data.recommend_assets[]`: `asset_ids` (texts of digits, at least one), `asset_content` (1 to 100
   characters). At most the first 20 entries. No entry, or one that cannot be read: `answer_incomplete`.
3. `createCallToAction`, effect `change`: `POST /creative/portfolio/create/` (1739091950439426) with
   `advertiser_id`, `creative_portfolio_type` `'CTA'` and `portfolio_content: [{ asset_content, asset_ids }]`,
   one object per entry, ids as text. It reads `data.creative_portfolio_id` (digits). 1 to 20 entries, else
   `too_many` or `text_not_supported`.
4. `createAdWithCallToAction` shares the code of `createAd`: `bodyOf` and the reading of the answer in
   `W/create-ad.ts` take the button as an argument, once. It sends `ad_configuration.call_to_action_id` and
   **no** `call_to_action_list`. A linked identity only: `CUSTOMIZED_USER` is refused, `identity_shape`. An
   answer that states another `call_to_action_id` is `answer_differs`. The input's `callToAction` is not sent:
   TikTok chooses among the words of the portfolio.
5. The requests of `createAd` do not change by a byte. The binding never names it (Q41.1576).
6. Fixtures first: `build`, `answer` and `error` for each of the three, `source.confirmed: false`; notes under
   `tiktokAds.<name>`. `accountOf` answers the advertiser for all three; the tests that swap ids run for them
   too. `unheard.json` (Q41.1504) names what the wire takes and does not send, among it `callToAction` of the
   third and `businessName`.

**Q41.1573 The portfolio is kept.** One belongs to one account, one goal and one language ("can only be used in
the advertiser accounts that they were created for", 1739091950439426).
1. `tenant/4198_ads_asset_call_to_action.sql`: the check on `tenant.ads_assets.kind` gets `call_to_action`. The
   file is written from the newest list in `main` and keeps every kind that is there. States are unchanged. No
   row is changed, no table is made. A test inserts each kind and one unknown.
2. `assetKey('call_to_action', { group, language })`, `group` `leads` or `website` (`visits` and `sales` share
   one).
3. Used for 30 days, then made anew; how long it lives is not published. A create of an ad that ends `invalid`
   or `notFound` forgets the row it used, so the next try makes another (this track's line in `core/assets.ts`,
   where places are forgotten [plan TADS TADSS09b]).
4. A lost answer of the create: `after: 'repeat'`. Another portfolio is harmless: it costs nothing and shows
   nothing.
5. The language is `facts.language` (Q41.1519), in small letters. Without it: the first of the campaign's
   languages, else `en`.

**Q41.1574 The order of requests.** `platforms/tiktok/steps.ts`, `nextStep`, pure. A kind that is not in the
table goes to `defaultStep`.

| Change | Step key | Operation | `after` | Raises? |
| --- | --- | --- | --- | --- |
| `create_campaign` | as `defaultStep` | `findTargets` per missing place or interest | `repeat` | no |
| | as `defaultStep` | `createCampaign`, `paused` | `marker` | no |
| `create_ad_group` | as `defaultStep` | `findTargets`, then `createAdGroup` | `repeat`, `marker` | no |
| `create_ad` | `upload_video:<n>_t<k>` | `uploadVideo`, one per missing video | `repeat` | no |
| | `upload_image:<n>_t<k>` | `uploadImage`, one per missing cover | `repeat` | no |
| | `video_state:<n>` | `videoState` with `waitWhen`, until `ready` | `repeat` | no |
| | `words` | `tiktokAds.recommendCallToAction`, only without a kept portfolio | `repeat` | no |
| | `portfolio` | `tiktokAds.createCallToAction`, only after `words` | `repeat` | no |
| | `ad` | `tiktokAds.createAdWithCallToAction`, `cost` 2 | `marker` | no |
| `set_status` `active` of a campaign, every start | `check_campaign`, `check_ad_group:<our id>` | `getObject` (Q41.1576) | `repeat` | no |
| | `status` | `setStatus` | `value` | **yes**, last |
| `set_status` `paused`, `removed` | `status` | `setStatus`, one step and no read before it | `repeat` | no |
| `set_budget` | `budget` | `setBudget`, kind `campaign` | `value` | up: **yes**, last |
| `set_end_day` | `end_day:<our id of the ad group>` | `setEndDay`, exactly one ad group each | `value` | later: **yes** |
| `set_bid` | `bid` | `setBid`, kind `ad_group` | `repeat` | no |
| `set_account_cap`, `create_keywords`, `add_negative_keywords`, `create_lead_form` | – | `refuse('not_supported')` | – | – |

1. Where the merged `defaultStep` uses other keys, its keys win; `test/fixtures/tiktok/order/*.json` are
   corrected once, in the step that checks what was merged.
2. `keep` of `words` holds TikTok's button words and their ids (at most 20 entries, under 4 KiB), nothing of a
   person. All other steps keep ids and states.
3. `upload_image` and `portfolio` have an `asset` (kind `image`, `call_to_action`). A video gets its row at the
   step `video_state`, with `platformId`, because that step ends only when it is ready: no other ad meets an
   unfinished one.
4. **A lost answer of `ad`.** Only the marker tells. How long TikTok's lists lag is not known. So "not found"
   needs two complete reads 15 minutes apart: `markerSettleMinutes: 15`. Campaigns and ad groups have their
   `request_id` as a second protection.
5. An ad made twice costs no more: the budget is the campaign's. TADS removes a second one that its read-back
   sees. One that shows up later is noticed by the structure read: another id under the marker of an `applied`
   create gives the alarm `created_twice` (this track's edit in `sync/structure.ts`) and removes nothing,
   because a person's copy of an ad has our marker too. The test has it appear 20 minutes late.

**Q41.1575 Videos and pictures.** (Q41.2)
1. **Every ad needs a video and a cover.** A plan without one is stopped by `checkPlan` (`media_missing`;
   `packages/ads/src/capabilities.ts`, `minVideos` 1, `minImages` 1 [branch tadk]), and TADA then does not
   choose TikTok (Q41.1417). A plan that comes round this gets `refuse('video_missing')` or
   `refuse('cover_missing')`.
2. TikTok fetches by link and wants each file name once per account (40911). The name is `erp-` + the first 24
   hex digits of SHA-256 over `requestId`, file id, ratio and `k` + the ending of its type; no name of the
   tenant's.
3. `k` is 1, 2, 3. The steps with `k` 1 and 2 have `fineWhen: ['conflict']`: a 40911 counts as done, its
   `StepDone` has the value null, and `nextStep` sends the next name. That is what happens after a lost answer,
   whose id cannot be had again. The third conflict ends the change `failed`.
4. `videoState` `running` may last for ever (`W/media.ts`). `waitWhen` answers by the age of the upload (its
   `StepDone.at` against `ctx.now`): 15 seconds in the first minute, 60 in the first ten, then 120. From 2
   hours on the step has no `waitWhen`. Its `expect` is `state === 'ready'` always, so `failed`, and `running`
   after 2 hours, end the change `failed`, `not_confirmed`. A test waits 60 times and then goes on: waiting is
   no attempt.
5. A link lives one hour (TADS Q41.1105); each upload step takes a fresh one.

**Q41.1576 What raises, and what must be true before a start.** (Q41.5, Q41.6)
1. `raising.ts`: `raises`: `setStatus` active, `setBudget`, `setEndDay`, **`manager.moveBalance`** (its own
   judge is TADM's claim, never a change of the journal). `lowers`: `setStatus` paused and removed. `setup`:
   the three creates, `createAdWithCallToAction`, `createCallToAction`, `uploadImage`, `uploadVideo`, `setBid`,
   `createConversion`, `sendResults`, `manager.createAccount`, `closeAccount`. The rest is `read`,
   `listTransfers`, `transferRoom`, `listTrades` and `recommendCallToAction` among them.
2. `createAd` is on the list as `setup`, and a test fails when a step names it.
3. `checksBeforeStart`: `getObject` of the campaign: `status` `paused`, `dailyMinor` not null and not
   above the mirror's; then `getObject` of each ad group that is not removed: `endDay` not null and not
   later than the mirror's. One that differs ends the change `failed`, `not_confirmed`, and a structure
   read is made due. **At TikTok only, in the same transaction, the campaign gets a safety change
   `paused`**, whatever the mirror says (this track's edit in `changes/record.ts`): it was meant to be
   paused, and at TikTok it may be running.
4. **A budget that TikTok could raise by itself is unknown.** When the answer lacks
   `budget_auto_adjust_strategy`, the wire gives `dailyMinor: null` (`W/objects.ts`). The guard then refuses
   every raise in that account (`unknown_budget`), and the check of point 3 fails. Nothing guesses the missing
   word. If TikTok never sends it, no campaign starts at TikTok until a later step finds another proof: said
   here, and the first money point.
5. The hard limit is the account's balance, kept by TADM. `capAvailable` is not defined, so `set_account_cap`
   is never proposed. An account with a payment portfolio, shared or not, has no such limit: `readBalance`
   answers class `billing` (`payment_portfolio`, `shared_portfolio`), TADM sends no deposit and opens the task
   `portfolio`. **That is not enough: the account can spend the portfolio's money without any deposit of
   ours.** So this track adds in `managed/open.ts` and `managed/deposit-job.ts`: `readBalance` is asked before
   `open` and daily, also while `deposits.on` is false; with a portfolio the account is not opened; one that is
   open gets `stopAdvertising` at its level, so its campaigns are paused and its raising changes wait
   (`account`) while the task is open. A reading without a portfolio ends task and stop. Cases: before opening;
   with running campaigns; with `deposits.on` false; an unclear reading, which ends nothing.

Money points of `live.json`:

| Id | Confirmed when |
| --- | --- |
| `budget_known` | `getObject` **and** `listObjects` both give `dailyMinor` equal to the amount sent (so the strategy is stated as `UNSET` in both) |
| `budget_set` | a **lowered** budget (the only `setBudget` the tool may send) reads back as the same amount in the account's currency, to the minor unit |
| `made_paused` | campaign, ad group and ad read back with the status that was asked for |
| `end_day_kept` | the ad group reads back `SCHEDULE_START_END` with the end day sent, in the account's zone |
| `stop_kept` | a stop of the ad group and of the ad is named in the answer and reads back as `paused`; `paused` sent to the campaign, which is paused already, is named in `campaign_list` |

**Q41.1577 Changes that are not what they seem.**
1. `setBudget` is read back always (`value`), also after a good answer. On an ad group it never succeeds in the
   wire; the binding never asks for it, because our budget stands on the campaign.
2. A `200` with `error_list` is an error. A stop whose answer is `unknown` is sent again, every minute, and
   never counted as done before it reads back `paused`.
3. `setEndDay` has one ad group in each request. Our campaigns have one ad group (`maxAdGroups` 1), a person
   may have added more; all that are not removed get the day. Some done and some not: in flight.
4. **`setBid` changes the bid of every ad group of the campaign.** So it is sent once, to the ad group with the
   lowest id. The wire reads no bid, so nothing can be compared: a good answer states the amount, a lost one is
   sent again, which only sets the same amount. The guard uses no bid. Two bid changes of one campaign: the
   later wins.
5. **A create that TikTok answered with something else than asked** (`answer_differs`) is `unknown`, and TADS
   would find it by its marker and call it `applied`. It may differ in what matters: an ad's identity or
   address, which the wire's object does not show, or **a campaign's status: TikTok made it running**
   (`operation_status`, `W/create-campaign.ts`). Therefore, as this track's edit in `changes/read-back.ts`: a
   campaign, ad group or ad whose create ended so, and every campaign found by its marker that does not read
   `paused`, becomes `applied`, `noted.differs` true, **and gets a safety change `paused` in the same
   transaction**, alarm `our_mistake`. Nothing is made under a campaign (reason `parent`) until that change is
   applied and the campaign reads back `paused`; until then it counts as active for the guard.
6. Cases: a campaign that comes back `ENABLE`, with a good answer lost and with a different one; its pause lost
   twice; an ad group and an ad waiting under it meanwhile. An answer that TikTok merely writes differently
   would pause good ads too: the live point `ad_echo` looks for that. KAD2 and KAD3 run in full afterwards.

**Q41.1578 Under which TikTok account.** (Q41.3; design 3.1) An ad runs only under a linked TikTok account.
1. Managed account: `BC_AUTH_TT:<id>:<our BC>` and nothing else. Connected account: `TT_USER:<id>`, or
   `BC_AUTH_TT:<id>:<bc>` where `bc` is the account's own `parentExternalId`.
2. Refused with `identity_not_supported`, stored nowhere: `CUSTOMIZED_USER`; another BC; `TT_USER` in a managed
   account; in a connected account any `BC_AUTH_TT` of **our** BC, because its list names every tenant's TikTok
   account. `accounts.discover` shows none of them.
3. `namedAs` gives the bare id, `identityRefusal` the code. The route `page` is claimed with the bare id
   (Q41.1519 point 10), because an agency's sign-in lists the TikTok accounts of several customers: who holds
   it first keeps it, the other gets `account_in_use`, and staff settle a wrong claim (TADM Q41.1230).
4. **No machine chooses one in a managed account.** `listIdentities` there shows all TikTok accounts linked to
   our BC. Staff name it (`identities.enter`), the route must be free, `page_check` proves it for 180 days
   (TADM Q41.1233, Q41.1234). The binding adds nothing. Without a proof the account is not opened and no ad is
   made.
5. **The design's `W/identity.ts` is not built.** It would make an identity from a name and a picture. TikTok's
   page on creating identities says that such identities no longer work with TikTok itself as the placement,
   for old accounts too, and our ads run only there (`docs/research/advertising-wire-tiktok.md`, "createAd"
   [main]). The live point `custom_identity` asks once; `differs` there would bring the file back as work of
   its own.
6. Attack cases: A's sign-in lists B's TikTok account of the same agency, held by B and held by nobody; one id
   once as `TT_USER` and once as `BC_AUTH_TT`, by two tenants; `TT_USER` entered for a managed account; B's
   TikTok account in the list of A's managed account, entered by staff for A while B holds the route; A's id
   with another BC; a stored text with a part too many; an identity of A's sign-in sent for B; an account whose
   proof ended while a create waits; an answer that names another identity than sent (Q41.1577, 5).

**Q41.1579 The door lets the right ad through and stops the wrong one.** (design 10.1) That `objects` goes with
the request and that the bare id is known, is Q41.1519 point 1. This track changes two words of `tiktok` in
`transport/accounts.ts` and proves the whole. Fable review 1 reads both.
1. `identity_authorized_bc_id` moves from `identity` to `manager`. It must then equal the account row's
   `parentExternalId`, and `listIdentities` of our BC passes.
2. `call_to_action_id` is added as `object`: a portfolio of another account is refused by us, not only by
   TikTok. TADH's tests of the table get a sample and its swapped form for both words.
3. `objectIds` of `ad`: the ad group, each video, each cover, the lead form, the stored identity
   (`namedAs` gives the bare id), the portfolio. A test runs TADH's `checkAccount` over every request of
   every case, with and without each id. Another tenant's id: `other_object`, `other_manager` or
   `wrong_account`, and nothing is sent.
4. **A lead file is asked for by a `task_id`**, an object in TADH's list that no table of ours knows, and the
   waiting request names form and task together (`W/leads.ts`). So `listLeads` has `objectIds` `[]` on every
   page. In its place the reader asks `owned` for the form's id before each request and sends nothing on a no:
   an edit in TADI's `packages/server/src/advertising/leads/read.ts`, made in TADT2S15, or by TADI when it
   merges later.

**Q41.1580 TikTok's approval, account by account.** Managing "Upgraded Smart+" campaigns needs TikTok's
approval **for each advertising account**; reading and reports need none (1853452461203458). Without it a
change answers 40118, class `permission`. TADS would call that a lost sign-in after two times, and start again.
1. `onError` answers
   `{ kind: 'person', who: 'staff', need: 'platform_approval', then: 'wait', holds: 'account' }` for code
   `40118` of `createCampaign`, `createAdGroup`, `createAdWithCallToAction`, `setStatus`, `setBudget`,
   `setEndDay` and `setBid` only, the Smart+ paths; null for everything else. So the change waits, the account
   stays `active`, only lowering changes are claimed there, and it is tried again when the task ends, else once
   in 24 hours. Reads and figures go on.
2. In TADM's task list the need is the task `smart_plus` (subject: our account id; one task, `count` rises).
   TADM makes it for managed accounts only; this track adds connected ones in `managed/tasks.ts`.
3. Managed accounts have the task before `open` (TADM Q41.1203), so a customer waits there and pays nothing. A
   connected account learns it at the first campaign.
4. **A withdrawn approval may stop our pauses as well**, because they use the same paths. For a pause the
   verdict decides one thing only: it does not count toward `lost_access`. Case: a pause answers 40118 ten
   times: the account stays `active`, the pause is tried again every minute, alarm `pause_failed` after the
   third. The end days still end the ads, and in a managed account the balance does. `docs/RUNBOOK.md` says how
   staff stop the campaign in TikTok's own pages.

**Q41.1581 Spending that TikTok does not list.** Promote campaigns, TopView, Branded Mission and GMV Max do not
stand in the lists; some appear only in the account's own spending, and GMV Max nowhere.
1. TADS reads level `account` beside `campaign` at TikTok and gives the guard the difference as one figure row
   `account:<our id>`, which the kernel counts as a paused item [plan TADS TADSS13, TADSS22b]. So it counts
   against the month. This track proves it with the real wire and adds what is missing:
2. *It may still be running, in a connected account.* While the difference is above 0 on one of the last 3 days
   (today included), the account has the need `unseen_spending`, a text that says what to look for ("a promoted
   post"). Then:
   - **Its own raising changes wait** (`waiting`, reason `account`; `changes/claim.ts`, before the guard
     is asked). Running ads, pauses and lower budgets go on; a campaign whose end day cannot move ends
     there. The need ends by itself after 3 days without a difference, and what waits is judged anew. A
     change the guard judges as raising although its row does not say so (a cut can raise) goes to
     `waiting` (`account`) too, never to `refused`; `afterRefusal` is not called.
   - **For everybody else the account counts as if it spent its whole limit.** In every input for a
     judgement (claim, preview, end days) the item `account:<our id>` is `active`, `ours: false`,
     `dailyMinor: null`, and `lifetimeLeftMinor` = the account's limit less the higher of `minor` and
     `nextMinor` that `worstCase` gives without the item (its figure rows stay in), never below 0. An item
     with a lifetime budget is no unknown budget, so no other account's raise is refused for it.
   - **For the watchdog** the item has `dailyMinor` = the highest difference of one of these 3 days in place of
     a lifetime budget, and the account is looked at at least every 60 minutes. The reserve is not used there:
     it would look like money about to be spent and pause our ads.

   Why not `dailyMinor: null` alone: the guard then refuses raises in **all** accounts of the tenant
   (`raisingReasons` asks every account's `missing`, `packages/ads/src/guard.ts` [branch tadk]), `refused` is
   final, and `watchSpend` looks at all of them every 15 minutes. **What holds:** every other account stays
   within its own limit, and the limits together never pass the budget (TADS Q41.1131), so no raise of ours can
   break the total (worked out from the kernel's code, not run: KAD28 has such histories). **What does not:**
   the tenant's own hand may spend past TikTok's share. No guard can stop that; the watchdog sees it at the
   next figures and pauses ours by `limit` or `total`. The estimate is used nowhere else.
3. *Managed account:* nobody but us may spend there. From the first difference on, raises wait as above; no
   item is added, because TADM already counts all money put in (`registerHeldFunds`). A difference of at least
   one whole unit of the currency on one day, in two reads at least 60 minutes apart: `changed_outside`, the
   account is paused, alarm; staff end it.
4. The difference is taken between rows of one reading, `account` asked first, and is never below 0. The wire
   rounds each row up, so rounding alone never makes one.
5. This track's edits are in `limits/guard-input.ts`, `changes/claim.ts`, `watch/job.ts` and `sync/figures.ts`.
   Cases: a boosted post in one of three accounts, the other two raise and pass; a difference that ends; the
   account's limit used up; a month's turn; never a pause of ours by the reserve. KAD2 runs in full afterwards.
   What GMV Max spends is seen by nobody here; `docs/THREAT_MODEL.md` and the RUNBOOK say so.

**Q41.1582 The money at TikTok, with the real requests.** (design 4.8; TADM Q41.1206, Q41.1210 to Q41.1212,
Q41.1240 to Q41.1244)
1. `platforms/tiktok/start.ts` exports `startTiktok(): void`, the `start` of the list entry (Q41.1501). It
   calls `registerManagedExtras` of `managed/extras.ts` with the wire's `managedExtras` and does nothing else.
2. **A second lock on transfers.** `start.ts` has the constant `transfersPassed`, false in this track. While it
   is false, `startTiktok` leaves `targetOf` out outside a local environment; TADM's door then refuses
   `moveBalance` and `closeAccount` with `not_available`, whatever staff set in `deposits.on`. A commit after
   the live transfer sets it to true; only a commit whose `live.json` has `transfer_in` and `transfer_back`
   both `confirmed` may do that; a test refuses true while one of them is `open`. It is never set back, also
   when a later check says `differs`, because money must always be able to come back; `bindingReadiness` then
   shows `differs`.
3. With the speaker, through TADM's `askManager` and its deposit job, never past them:
   - in: `/bc/transfer/` `RECHARGE`; back: `REFUND`; balance, room and list show both sides of each;
   - `accountOf` answers the BC, `targetOf` the customer's account; equal to the row, or nothing leaves;
   - the answer lost before and after TikTok did it: **sent once**, found by `listTransfers`, never repeated,
     also when 30 minutes have not passed and TikTok would have known the `request_id`;
   - 40050 and 40202 are doubt; a refusal with a certain answer moves nothing; a list that is late by 5 days;
   - less than the smallest amount; more than the largest back; inside the 3 hours; tax taken from the balance;
     an account with a portfolio; a second entry of the same transfer from the BC's side; an account of tenant
     B in the input, in the built request and in the answer.
4. The six fixed timelines and 200 histories of TADM's KAD22 run with the real wire (B4). Its limits hold
   unchanged: transfers made twice 0; more sent than was paid in 0; money that no row, `left_minor` or task
   shows 0.
5. Managed creation: `trade` is TikTok's industry number from `tiktokTrades`; no number, no request. A new
   account is `usable: false` until TikTok approved it. France, Brazil, Mexico, China and Hong Kong are refused
   by the wire: the request ends `not_possible`. The account's currency is the BC's.

**Q41.1583 The live check.** `tools/ads/live-tiktok.mjs`, in the frame of Q41.1511. Besides `--account`:
`--page` (the identity's text), `--video-url`, `--cover-url` (https), `--form` (optional).

| Point | What is asked | Money |
| --- | --- | --- |
| the five of Q41.1576 | as said there | yes |
| `approval` | whether 40118 comes for this account | no |
| `button_portfolio` | an ad with `call_to_action_id` is made; the answer states the id | no |
| `button_list` | whether `createAd` with the plain list works too, and what the list holds in the answer | no |
| `custom_identity` | whether a `CUSTOMIZED_USER` is taken for the TikTok placement | no |
| `ad_echo` | identity, video, address and form come back as sent; no enhancement is on | no |
| `list_lag` | seconds until the campaign, the ad group and the ad stand in the lists; looks for 20 minutes | no |
| `repeat_id` | the same `request_id` twice for a paused campaign: 40050, and only one campaign | no |
| `video_name` | the same file name twice: 40911 | no |
| `figures_account` | the account's sum against its campaigns; needs an account that has spent before | no |
| `lead_hook` | header, escaping, one address for several accounts (needs a subscription; stays `open`) | no |
| `transfer_in`, `transfer_back` | below | opens the lock of Q41.1582 |

1. `button_list` and `custom_identity` are the only places that build `createAd`; the tool may, the binding may
   not. If `button_list` is `confirmed`, nothing changes by itself: the portfolio stays the way.
2. **The transfer.** `--transfer <amount>` with `--send`, an amount in the account's currency, is the only live
   command that moves money. Staff run it, never a step. It needs our BC's sign-in, and:
   - reads `readBalance` and `transferRoom`; refuses with a portfolio, when TikTok names no smallest amount
     (`smallest_unknown`), below it, and **above two times the smallest amount**;
   - checks that `targetOf` of the built request is `--account`, and that our BC holds that account;
   - refuses when the account's name ends with a marker of our form (12 characters of `a-z2-7` in brackets), as
     customers' accounts have, and when the list of the last 35 days shows money in that has not come back, or
     cannot be read to its end;
   - **writes a file before it sends**, outside the repository, mode 0600, its path printed:
     `{ account, amount, direction, request_id, sentAt }`. If it cannot be written, nothing is sent. While it
     is open every command with `--send` refuses, for any account, and only the looking one runs. It closes
     when the transfer is found, or by `--settle` with the amount typed;
   - has the amount typed again, sends once, never again, and looks at list and balance every 15 seconds for 10
     minutes. Nothing found: it prints the command that only looks and ends with exit 2;
   - prints what arrived, what the BC paid with tax, and: "`<amount>` must come back; not before
     `<time + 3 hours>`, and only if nothing was spent", with the second command.
3. `--transfer-back <amount> --send`: the same checks but that of money still out, which it needs; not above
   TikTok's largest amount back; sends once; looks in the same way. `transfer_back` is `confirmed` only when
   both balances show it and the full amount is there.
4. Both refuse to run with each other or with any other point. Tests run them against the speaker: each
   refusal, a lost answer in both directions (one request each), a kill before and after the send, each command
   while the file is open, a file that cannot be written, `--settle` with another amount, a customer's account,
   money in that is still out.

**Q41.1584 Leads, results, and no notification yet.**
1. **Forms are made by hand** in TikTok's editor (`docs/HUMAN_TODO.md` TADT-4). Goal `leads` without a form:
   the plan does not choose TikTok (TADA Q41.1418); in the binding `refuse('lead_form_missing')`.
2. Leads are polled every 10 minutes. A read of a form is at least 9 requests: three regions, each asked,
   waited for (the same cursor back: 5 seconds or more) and fetched. After an error it starts again at
   `cursor: null` with the same `from`; the next `from` is never later than the start of the last read. That is
   TADI's code; the run proves it.
3. The speaker keeps a file 10 minutes, gives one region empty, writes an `ad_id` that is a creative's (no
   match with our ads, and that is right), and quotes in answers.
4. **TikTok's notification is not built, and `leadHook` is not registered.** TADI asks for a confirmation; it
   cannot be given today. All of this would have to be true first:

| What | Who |
| --- | --- |
| `lead_hook` settled: `X-Open-Signature` (1806817494948930) or `Tiktok-Signature` (1759978341579777), over which bytes | live check, staff |
| One address may serve several advertising accounts | the same |
| A way to send our app's secret and the account's token **inside a body**: `POST /subscription/subscribe/` wants both, and the door refuses a credential there | TADH, a change of its own with a Fable review |
| An operation for subscribing and unsubscribing, with the pages for the second | TADT2's successor or TADI |
| The open route takes TikTok; the poll stays as the net | TADI |

   It is needed from the number of forms in Q41.1585 on; the RUNBOOK names that number.
5. Results follow TADC (its Q41.1710, Q41.1717): `crm:<id>` targets only, never `offline:`; without TikTok's
   lead id a result is `skipped`, `no_id`; older than 27 days `too_old`; at most 650 in one request and 262,144
   bytes. A bad event is answered by itself, 20001 leaves each in doubt, and a lost one is sent again only
   within 40 hours.

**Q41.1585 Pacing, errors, readiness.**
1. `cost` 2 for `ad` (8 requests a second for the app, so 4 new ads). TADH's numbers are not changed.
2. A test holds that 40100 and 40016 carry `retryAfterMs` 300,000 and reach `noteRate` as such. NOTES says the
   wire lacks it; the code is newer. TikTok's limit is the whole app's, but **`noteRate` holds this one account
   only**; the others go on at TADH's 8 a second, below TikTok's 10, and each that meets the limit is held by
   itself. A pause of the held account waits up to 5 minutes; the kernel counts 60 until a pause works.
3. `perObjectRate('tiktok', …)`: no code. TikTok names no limit of one object. 40502 (too many campaigns or
   ads) is `quota` and follows TADS's rule for it.
4. `manager` is true when `managerOf('tiktok')` has an id; `hardLimit` when, besides, `transfersPassed` is
   true.

### B3. Every point of NOTES section 8, answered

| Point | Requirement, or who does it |
| --- | --- |
| TADT: a linked TikTok account; test a custom identity first | Q41.1578; no step may call TikTok, so the test is the point `custom_identity` |
| TADT: approval for Smart+; per account | Q41.1580; TADM `smart_plus`; `HUMAN_TODO` TADT-1 |
| TADT: `visits` and `sales` both aim at page views; video and cover; no radius | TADK `checkPlan`, TADA; Q41.1575 |
| TADT: account list through BCs, `advertiser_ids` of the sign-in | Q41.1505 with `signedInAccounts`; one case with an account outside every BC |
| TADT: cursor stages, the same cursor means wait | Q41.1507, Q41.1584; core `sync/pages.ts` |
| TADT: the transaction list before a transfer | TADM TADMS07; Q41.1582 |
| TADT: no repeat key for an account or an ad | TADM Q41.1223; Q41.1574, 4 |
| TADT: `accountOf` of a transfer is the BC | Q41.1582, 3; TADM Q41.1211 |
| TADT: `trade` is a number; one ad group per `setEndDay` | Q41.1582, 5; Q41.1577, 3 |
| TADT: refusal as `TypeError`; 40016 is `rate`; `error_list` | Q41.1585; Q41.1577, 2 |
| TADT: consent `unknown` sends only the lead id | TADC |
| TADT: `tools/ads/live-tiktok.mjs` | Q41.1583 |
| TADL: check `maxResults` against the body limit | done by TADT: 650 (`W/results.ts`); Q41.1584, 5 |
| TADG: the TikTok wire throws a refusal | TADS `core/outcome.ts`; one case |
| TADH: an ad costs 2; `code` beside `auth_code`; at most 60 account ids; `sendManager` only from `managed/` | Q41.1585; TADH; Q41.1508 |
| TADK: an end day is one change over all ad groups; the week starts anew at a budget change | Q41.1577, 3; KAD28 |
| TADS: `nextStep` and the other members | Q41.1519, Q41.1574 to Q41.1580 |
| TADT (1): `call_to_action_id`; propose a contract change if needed | Q41.1572: no contract change, own operations |
| TADT (3): any payment portfolio | Q41.1576, 5 |
| TADT: `budget_auto_adjust_strategy` may be missing | Q41.1576, 4; money point `budget_known` |
| TADT: Promote and TopView in no list; Branded Mission, GMV Max | Q41.1581 |
| TADT: read back `setBudget`; send an unknown stop again | Q41.1577, 1 and 2 |
| TADT (4): `from` and restart of `listLeads` | TADI Q41.1621; Q41.1584, 2 |
| TADH: 40100 names no wait | answered by the code; Q41.1585, 2 |
| TADI: about 400 forms every 15 minutes; confirm the notification | Q41.1584, 4; Q41.1585; B4 |
| TADM: register `ManagedExtras`; live check of the smallest transfer | Q41.1582, Q41.1583 |
| TADM: Page proof of 180 days by staff; put in, not balance; never resend; `money_left` | Q41.1578, 4; TADM, proven again in Q41.1582, 4 |
| TADA: automatic plans at Google and Microsoft only at first; TADW: English and Spanish only | nothing to do; Q41.1573, 5 |

### B4. KPIs only this track has

No new number. **KAD22 with the real wire**:
`node tools/kpi/ads-bindings.mjs --platform tiktok --only KAD22 --gate`, 200 histories and the six timelines;
then `--plant all` with `resend_lost`, `trust_balance`, `silence_is_proof` and `target_not_checked`. Target: 0
in every count of TADM Q41.1282, and each planted fault found.

For KAD26 the plants of the wire also hold: the plain button list in place of the id; an `error_list` read as
success; the missing strategy read as `UNSET`; one lead region left out.

**KAD30, an estimate and no measurement.** One account, three campaigns, nine ads, one change a day:

| Work | Requests a day |
| --- | ---: |
| Structure every 6 hours: the account, then two stages for each of three kinds: 7 | 28 |
| Watchdog every 180 minutes: `account` and `campaign`: 2 | 16 |
| Daily figures at four levels; weekly corrections | 4.6 |
| One raising change: a fresh structure, figures, the change, the read-back | 10 |
| Managed only: balance, room, list, identities | 8 |
| **Together, connected / managed** | **59 / 67** |

- Half of the pace is 345,600 requests a day: about **5,900 connected or 5,200 managed** accounts when all are
  calm.
- An account near its limit is watched every 60 minutes (99 a day) or 15 minutes (243). With 10 % and 2 % of
  the managed accounts there, the mean is 73, and the number falls to about **4,700**: below 5,000. All at 15
  minutes: about 1,400. So the track expects the line in `docs/HUMAN_TODO.md` (TADT2-4).
- A launch costs about 75 once. An account with unlisted spending is watched like one near its limit, every 60
  minutes.
- **Leads eat the other half.** One form every 10 minutes is 1,296 requests a day: about **266 forms** for all
  tenants together, 400 at every 15 minutes, 1,000 at about every 38 minutes, 5,000 at about every 3 hours.
  TADI's job stretches the interval and raises its alarm. This half is also the changes' and results', so the
  real number is lower. For more than some 250 tenants with a TikTok form, the notification or a higher pace is
  needed.

## What changes for people using the app

Nothing: `everPassed` is false, so outside a local environment the binding is not registered, and the feature
key `advertising.tiktok` is off. Later a tenant may read one new text: something else is running in the TikTok
account. Staff see readiness, and the task `smart_plus` for connected accounts too.

## Frozen clauses changed

None in `test/contract` or `docs/contracts`. `W/wire.ts` stays the contract file byte for byte. `ads_assets`
gets one more allowed word. TADH's list of member names changes by two words; it is no frozen contract, but it
is reviewed like one (Q41.1579). The members of Q41.1519 belong to TADS or the lead.

## Lines this track adds to lists another track keeps

| File | Line | Whose |
| --- | --- | --- |
| `advertising/transport/accounts.ts` | two words of `tiktok` and their samples (Q41.1579) | TADH |
| `advertising/changes/read-back.ts`, `changes/record.ts` | the pause after `answer_differs` and after a failed check (Q41.1577, 5; Q41.1576, 3) | TADS |
| `advertising/limits/guard-input.ts`, `sync/figures.ts`, `changes/claim.ts`, `watch/job.ts` | unlisted spending (Q41.1581) | TADS |
| `advertising/leads/read.ts` | `objectIds` `[]` and the question to `owned` for TikTok (Q41.1579, 4) | TADI |
| `advertising/sync/structure.ts` | the alarm for a second ad that shows up late (Q41.1574, 5) | TADS |
| `advertising/core/assets.ts` | a portfolio is forgotten (Q41.1573, 3) | TADS |
| `advertising/managed/tasks.ts`; `managed/open.ts`, `managed/deposit-job.ts` | `smart_plus` for a connected account; a portfolio closes the account (Q41.1576, 5) | TADM |
| `platforms/index.ts`; `tools/kpi/ads-bindings.mjs` | `{ binding, start }`; `KAD22`, only for `tiktok` | the lead |
| `packages/i18n/locales/en.json` | one text | shared |
| `W/{index,notes,create-ad}.ts`, `packages/ads-wire-tiktok/test/{members,imports,conformance}.test.ts` | the three operations | TADT |

## Out of scope

- Any call to TikTok, any transfer, any approval: staff, with the commands of this track.
- Lead notifications, forms made by us, forms in a BC's library, reading leads per ad.
- `W/identity.ts`; Organization Accounts made by API for customers (1855027199571138, on request only).
- How much money goes in and when, tasks, closing: TADM. When an old ad is paused: TADA.
- Manual campaigns (TikTok ends their creation on 31 December 2026), other placements, real sales as a goal.
- Pausing Promote, TopView or GMV Max of a tenant: we can see them at most, never stop them.

## Decisions taken by default

1. The button goes by portfolio for every goal, with all recommended words (at most 20), unchecked by our text
   rules.
2. One portfolio per account, goal group and language, for 30 days; forgotten when an ad with it is refused.
3. "Not found" for an ad needs 15 minutes. A video may take 2 hours. Three file names per upload.
4. A campaign, ad group or ad that came out different is paused at once, on the word `answer_differs` alone.
5. Only linked TikTok accounts; `W/identity.ts` is not built; our BC's identities never in a connected account.
6. An account with a portfolio is stopped until the portfolio is gone, even with `deposits.on` false.
7. 40118 on a change is a missing approval and never a lost sign-in; tried once a day.
8. Unlisted spending of the last 3 days holds raises in that connected account only; for the others it counts
   as its whole limit. A tenant that boosts a post there cannot start new ads there meanwhile.
9. The same in a managed account pauses it from one whole currency unit on.
10. Transfers have a lock in code besides TADM's switch; closing an account by API waits with it.
11. The transfer points are not in `money`: connected accounts need no transfer and shall not wait for one.
12. The live transfer is at most twice the smallest amount; a repeat is not tried live, because it could pay
    twice.
13. The notification for leads is not built.
14. `setBid` is one request and not read back. `moveBalance` counts as `raises`, so the live check refuses it
    without its flag.

## Not verified

- Nothing was ever sent to TikTok. Its pages were read on 22 December 2026 through
  `https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<number>`; no host was blocked.
- 1739362202742785 and 1739091950439426, read in full, name no rate limit, no largest number of entries, no
  lifetime and no example of a `CTA` body: the nesting comes from the table of members alone. `LEAD_GENERATION`
  as `promotion_type` there has no example either.
- Whether TikTok refuses or ignores the plain list, and whether it still takes a custom identity.
- Whether `budget_auto_adjust_strategy` comes back at all. If not, nothing starts at TikTok.
- How late the lists are; how long a video takes; whether 40118 also stops a pause; whether the account's
  figures hold Promote; the smallest transfer, the form of its two sides, its codes.
- TADS and TADM were read as specs and step briefs, not as code: names may differ. The requests in B4 are
  worked out from those texts, not measured.

## Screens for later

| Step | Screen | What it shows | Procedures |
| --- | --- | --- | --- |
| TADT2S10 | Tenant: We need something (TADS's) | "Something else is running in your TikTok account" | `advertising.status` |

## Step outline

`T` is `pnpm test packages/server/test/advertising/platforms/tiktok`; `B` is
`node tools/kpi/ads-bindings.mjs --platform tiktok`. Build and review efforts as in A4.

| Step | Title | Kind | Produces, proven by | Build | Review | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| TADT2S01 | [free] Cases first | test | `order/*.json` for each row of Q41.1574; attack cases of Q41.1509, 1578, 1579, 1582; error cases of Q41.1510, 1575, 1577, 1580; their reader. Proven by `T` | Opus high | Opus high | wire |
| TADT2S02 | [free] The button in the wire | build | `W/call-to-action.ts`, the shared body in `W/create-ad.ts`, fixtures first, notes (Q41.1572). Proven by `pnpm test packages/ads-wire-tiktok` | Sonnet medium | Opus high | wire |
| TADT2S03 | [free] The speaker: accounts, objects, media, figures | build | The two dependency lines of A1 (first step that imports the wire in `packages/server`); `speaker.ts` with its local check against the fixtures (Q41.1504). Proven by `T` | Opus high | Opus high | 02 |
| TADT2S04 | [free] The speaker: manager, leads, results | build | `speaker-manager.ts`, `speaker-leads.ts`: two sides of a transfer, CSV files, regions. TADM's four extras only if TADMS07 is in `main`, else in step 12. Proven by `T` | Opus high | Opus high | 03 |
| TADT2S05 | Check what was merged, take the shared ground | docs | Names and behaviours of A1, B1 and Q41.1519 against `main`, one line each in `docs/DECISIONS.md`; the local speaker check replaced (Q41.1503). Proven by `T`, `--only check` | Opus high | Opus high | TADM, shared ground |
| TADT2S06 | The door's two words, the kept portfolio | build | Q41.1579; `4198`, the line in `core/assets.ts` (Q41.1573). Proven by `T`, `pnpm test packages/server/test/advertising`, `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | Opus high | Opus high | 05 |
| TADT2S07 | Registration, live.json, raising, readiness | build | `index.ts`, `start.ts`, `live.json`, `raising.ts` (Q41.1501, 1502, 1508, 1512, 1576, 1582 points 1 and 2). Proven by `T`, `pnpm check` | Sonnet medium | Opus high | 05 |
| TADT2S08 | The order of requests | build | `steps.ts`: `nextStep`, `checksBeforeStart`, names, waits, 15 minutes (Q41.1574 to 1576). Proven by `T` | Opus high | Opus high | 06, 07 |
| TADT2S09 | Approval, and creates that came out different | build | `onError`, the task, the pause after `answer_differs` and a failed check, the late alarm (Q41.1574, 1576 point 3, 1577, 1580). Proven by `T`, `pnpm test packages/server/test/advertising`, `node tools/kpi/ads-server.mjs` with `--only KAD2 --gate` and `--only KAD3 --gate` | Opus high | Opus high | 08 |
| TADT2S10 | Spending that is in no list | build | Q41.1581 in TADS's four files. Proven by `T`, `node tools/kpi/ads-server.mjs` with `--only KAD2 --gate` and `--only KAD3 --gate` | Opus high | Opus high | 05 |
| TADT2S11 | Accounts and identities | build | Q41.1505, 1506, 1578 with the real wire. Proven by `T`, `pnpm kpi:k1 --gate` | Opus high | Opus high | 06, 09 |
| TADT2S12 | The money at TikTok with the real wire | test | Q41.1582, the portfolio (Q41.1576, 5), KAD22 in the tool. Proven by `T`, `B --only KAD22 --gate`, `--plant all --gate` | Opus high | Opus high | 04, 09 |
| TADT2S13 | Conformance run | test | Q41.1507 to 1509, 1577: KAD26, KAD27, KAD28 with plants. Proven by `B` with each and `--gate` | Opus high | Opus high | 08 to 11 |
| TADT2S14 | Pace, errors, size, kills, switching off | test | Q41.1510, 1514 to 1517, 1585: KAD29 to KAD43. Proven by `B` with each and `--gate` | Opus high | Opus high | 13 |
| TADT2S15 | Leads and results | test | Q41.1513, 1584, the edit in TADI's `leads/read.ts` (Q41.1579, 4), or the line "waits for". Proven by `T`, `pnpm test packages/server/test/advertising/leads` | Opus high | Opus high | 13; TADI, TADC or none |
| TADT2S16 | The live check | build | `tools/ads/live-tiktok.mjs`, points, tidying up (Q41.1511, 1583). Proven by its tests against the speaker | Opus high | Opus high | 08 |
| TADT2S17 | The live check of a transfer | build | `--transfer`, `--transfer-back` (Q41.1583, 2 to 4). Proven by its tests against the speaker | Opus high | Opus high | 12, 16 |
| TADT2S18 | Break it | harden | An agent that did not see the work: Q41.1508, 1509, own cases, leaks. Proven by `T`, `B --only KAD27 --gate`, `pnpm kpi:k1 --gate` | Opus high | Opus high | 09 to 17 |
| TADT2S19 | **Fable review 1: isolation** | review | `steps.ts`, `accountOf` of the three operations, `transport/accounts.ts`, `core/assets.ts`, `leads/read.ts`, `identityRefusal` and `namedAs`, the target of a transfer; then repairs. Proven by `T`, `pnpm kpi:k1 --gate` | – | **Fable high** | 18 |
| TADT2S20 | **Fable review 2: money** | review | `raising.ts`, `steps.ts`, the reading of budgets, `limits/guard-input.ts` with the claim of Q41.1581 point 2, `sync/figures.ts`, `changes/{claim,read-back,record}.ts`, `managed/open.ts`, `start.ts`, step 12 and the transfer command with its file; then repairs. Proven by `T`, KAD2, KAD22, KAD28 with `--gate` | – | **Fable high** | 19 |
| TADT2S21 | Documents | docs | Q41.1518, `UI_DEFERRED.md`, the lines below. Proven by `--only check` | Sonnet medium | Opus high | 20 |
| TADT2S22 | Licences and acceptance | accept | `pnpm check:licences`; `pnpm accept:run --only verify,check:selftest --strict`; one full `pnpm verify`; K1, K2, K4, K6 against the start; KAD2, KAD3, KAD17 in full, because files of TADS and TADM were edited | Opus high | Opus high | 21 |

**Order.** 01 to 12 in order of number, and so the rest. Only 10 may run beside 07 or 08, and 12 beside 11.
Steps that edit files of TADS (06, 09, 10) never run at the same time.

**Free steps.** 01, 02, 03 and 04 (without TADM's four extras).

**Number of steps.** 22; the design said 8. More, because each step ends below 770 lines; the button, the
approval, the unlisted spending and the money with the real wire were not known then; and two Fable reviews
stand alone. If this track is ever the lead, the shared ground adds two.

**Lines of `docs/HUMAN_TODO.md`** (TADT-1 to TADT-5 exist and are named, not repeated):
- **TADT2-1** Staff: after TADT-1 to TADT-3, run the live check with an account of our own, a linked TikTok
  account, a short video and its cover; hand in `live.json` as a commit. It spends nothing.
- **TADT2-2** Staff: before `deposits.on`, run `--transfer` with the smallest amount, and 3 hours later
  `--transfer-back`; hand in `live.json`. The only live command that moves money.
- **TADT2-3** Staff: ask TikTok whether the approval can be given for all accounts of our BC at once; until
  then the task `smart_plus` asks for each.
- **TADT2-4** Staff: ask TikTok for a higher request limit from about 4,000 accounts or 200 lead forms on; the
  measured numbers stand in `docs/RUNBOOK.md`.
- **TADT2-5** Staff: with an account that has spent, run `--only figures_account --yes-this-account <id>` and
  compare it with TikTok's own page, best with one promoted post.
- **TADT2-6** Staff: ask TikTok which signature header lead notifications carry (Q41.1584).

**Deploy:** migration `tenant/4198` runs; no variable; nothing new is active, because `live.json` says
`everPassed: false`, no transfer is possible, and the feature key is off.
