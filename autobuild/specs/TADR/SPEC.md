# Spec of track TADR: Bindings: shared ground

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Of
`docs/design/part-41.md` the session reads only section 3.1, the second table ("Growth caps"), and section 10.1.
Where the design and this spec differ, this spec wins. Steps `TADRS01` to `TADRS19`. Migration:
`platform/4196_ads_capacity.sql`, no other. Branch `claude/final-build-tadr`.

**Needs.** TADS and TADM in `main`, and with them TADH and TADK. No wire and no platform. TADG2, TADF2, TADB2,
TADT2 and TADL2 wait for this track. Chain rules: `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md` wins over both.

**What the track makes.** The five bindings to Google, Meta, Microsoft, TikTok and LinkedIn need the same things
around them. This track builds these once: the list that registers a binding, the frame in which a real wire
talks to a simulated platform, the tool that measures, and the frame of the later live checks. It adds two rules
that act in the running product: nothing raises spending while a fact about money is unconfirmed, and no more
accounts are opened than our pace at a platform carries.

It calls no platform, spends nothing, builds no screen and switches nothing on. It registers no binding: the
list is empty when the track closes.

<!-- shared:start -->
## Part A: the same in all five bindings

This part, between the two marks, is **word for word the same** in the specs of TADG2, TADF2, TADB2, TADT2
and TADL2, and in that of TADR, which builds what the five share. `<platform>` is the platform of the spec
you read: `google`, `meta`, `microsoft`, `tiktok` or `linkedin`. `<ID>` is the track's id. A change of
this part is made in all six by the chain session, never by one track. Part B holds what differs per
platform, and in TADR's spec what TADR builds.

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
- **Shared ground**: the few files all five bindings use (Q41.1503). **TADR**, "Bindings: shared ground", builds
  them; TADS builds what its own core must carry (Q41.1519).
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
| `advertising/transport/accounts.ts`, `checkAccount` | every request: each id it names is compared with the row and with `objects` | [branch tadh] |
| `advertising/transport/reach.ts`, `staysInAccount` | every request of a **managed** account besides: whether the answer can only be about that account. A closed list of paths at Meta, LinkedIn and at Microsoft outside its campaign service; closed ways out at Google and TikTok | [branch tadh, 783d0a829] |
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

**Files of the five tracks.** Own folder: `packages/server/src/advertising/platforms/<platform>/` and
`packages/server/test/advertising/platforms/<platform>/`. A binding may also add files to its own wire
package; `src/wire.ts` never changes. Of the shared ground only TADR writes; each binding adds its one
line in `platforms/index.ts` and its row in `capacity/defaults.ts`.

| Existing file | Added by each binding |
| --- | --- |
| `.dependency-cruiser.cjs` (line `packages/server`), `packages/server/package.json`, `pnpm-lock.yaml` | its wire: `T('ads-wire-<platform>')`, `"@erp/ads-wire-<platform>": "workspace:*"` |
| `packages/server/src/advertising/platforms/index.ts` | its line in the list |
| `packages/server/src/advertising/capacity/defaults.ts` | its row, by the closing step, with KAD30's number |
| `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, `autobuild/kpi.json` | added lines |

**Never edited by a binding, unless part B names the file and the reason:** `packages/ads`,
`packages/ads-signals`, `packages/ads-text`, another platform's wire, `advertising/transport/`,
`advertising/funds/`, `advertising/limits/`, `advertising/changes/`, `advertising/planner/`,
`advertising/policies/`, `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts`,
`templates/crm/**`, `packages/records/**`, `tools/checks/no-crm-code.mjs`. When a file of another track
needs a line for this platform (a kind, a code, an optional member), this track adds that line itself
after the other track is in `main`, keeps every line that is there, and names it in its report. **Several
of the five edit the same core files** (`limits/guard-input.ts`: TADT2, TADL2; `changes/claim.ts`: TADR,
TADF2, TADB2, TADT2; `changes/effect.ts`: TADB2, TADL2; `transport/{accounts,reach}.ts`: TADB2, TADT2,
TADL2). **A request the door does not know yet:** the binding adds the entry in
`transport/{accounts,reach,request,platforms}.ts` itself, in a step of its own after TADH is in `main`,
with an attack test for each entry, read in Fable review 1. If TADH's code already holds the entry, the
step checks it with its attack test and builds nothing. An edit for one platform in a core file stands
behind that platform's name and has a case that another platform behaves as before. The later track keeps
the earlier ones' lines, runs their cases, and runs KAD2 and KAD3 in full. TADB2 and TADT2 add their own
KPIs to `tools/kpi/ads-bindings.mjs`.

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

**Q41.1502 Nothing goes live on an unread fact.** `<platform>/live.json` holds what the live check found:
`{ "apiVersion", "checkedOn": null | "YYYY-MM-DD", "everPassed": false, "points": { "<id>": "open" |
"confirmed" | "differs" }, "money": ["<id>", …] }`. It is code: changed only by a commit after a live
check, with no account id, name or token in it. `startAdsBindings()` registers a binding in a local
environment always (`LOCAL_ENVS` of `packages/server/src/auth/instance.ts`), and in every other
environment only when `everPassed` is true. `everPassed` becomes true only when every id of `money` is
`confirmed`, and **never false again**: without its binding a platform's pauses would wait too, so a
platform that ran once is stopped with the stop switch and never by this file. **The binding stays
registered, but nothing raises on an old fact:** while one id of `money` is not `confirmed` for the wire's
present `apiVersion` (a new version, a point that reads `differs`, a point that was added), the claim lets
lowering changes and pauses through and puts every raising one to `waiting`, reason `account`, with one
staff alert for the platform, not one per tenant. TADR builds this (`moneyFactsHold(platform)`, one call
in `changes/claim.ts`). A new API version also shows `live_check_old` (Q41.1512). A test proves each
sentence. In this track every `live.json` ends with `everPassed: false`.

**Q41.1503 The shared ground, built once, by a track of its own: TADR.** It needs TADS and TADM in `main` and
no platform. All five bindings need TADR in `main`; until then a binding builds its free steps. A binding never
writes a second copy of these files. TADR also builds the capacity rule of Q41.1514. The files:

| File | Holds |
| --- | --- |
| `platforms/index.ts` | the list, `startAdsBindings()`, `bindingReadiness()` |
| `createApp` (`packages/server/src/app.ts`), `packages/server/src/jobs/index.ts`, the staff app's start in `packages/server-admin` | the one call of `startAdsBindings()` each |
| `advertising/transport/{fake,page}.ts` and their tests [branch tadh] | the third argument of the fake, below: TADR's one edit of the door |
| `platforms/live-file.ts` | reads and checks `live.json` |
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
2. `<platform>/raising.ts` lists **every** operation the binding can name, extras included, as `read`,
   `setup`, `lowers` or `raises`, with the reason. An operation missing from the list fails a test. One
   that `raises` appears only as the last step of a change of kind `set_status`, `set_budget`,
   `set_end_day` or `set_account_cap`. Two exceptions, no third: in `set_account_cap` reads, and one cap
   that is lower, may follow, because a cap is a net behind the guard and adds no spending by itself; and
   LinkedIn's `open_group`, whose rule is its Q41.1588 and is built by TADS (TADSS09a). A test walks every
   action kind with 2,000 generated states of `done`.
3. A new campaign is made paused, and what is made under it cannot run before the campaign is
   switched on by its own judged change.
4. What the plan asks and the platform would treat as "without limit" (a missing place, end day,
   budget or cap; a 0) is refused before anything is sent.
5. A budget that cannot be read is given to the guard as unknown, never as 0 and never left out. Where the
   platform names an **upper bound**, the binding gives that: the guard needs a number that is never too
   low, not the exact one (Microsoft's shared budget: its full amount for each campaign that uses it).
   "The rest of the account's limit" is no such bound, because nothing holds a person's campaign to our
   limit. What stays unknown stops the raises of the tenant in **all** accounts at **every** platform
   (`packages/ads/src/guard.ts` [branch tadk]); so the tenant gets a need that names the campaign or the
   spending, and how to end it: a fixed budget, or a pause. LinkedIn's own empty group costs nothing (its
   Q41.1590, 3). A connected account that was never read stops every raise too (`no_figures`): TADS reads
   it once before the first raise, and a case that raises right after connecting begins with that read.
6. **A binding refuses in one way:** `nextStep` returns `refuse(code, field?)` of TADS's core as the next
   step (Q41.1519, 4). The change ends `failed` with the code and nothing is sent.
7. The binding computes no limit. The account's limit, the budget less the share lead finding
   claimed (`budgetShare().view`), funds and pace are the core's; a hard limit of the platform is set
   from the change's own `moreMinor`.

**Q41.1509 Whose account.** (design 10.1; TADS Q41.1108) A binding takes platform ids from `ctx`, `facts`
and earlier steps of the same change, never from a text, a name, an answer about another object or a
payload. Every id a request names besides the account stands in `objectIds`; a test compares `objectIds`
with the ids the speaker heard, for every step of every case, and runs the door's own two looks,
`checkAccount` and `staysInAccount`, over every request of every case, for a managed and for a connected
account. Two named exceptions carry `objectIds` `[]` and are checked by their caller: TikTok's reads of a
lead file (its Q41.1579) and Google's `linkBilling` (its Q41.1536). Attack cases, for every operation of
the wire and every extra: the account id swapped in the input, in the built request and in the answer; an
object, identity, place, picture, lead form, conversion and lead of tenant B used by tenant A, both under
one manager and both under one sign-in; an answer that lists another tenant's objects among ours. Nothing
is sent, or nothing is stored.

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
the platform's pace carries when half of what requests without `safety` may use is kept for changes, leads
and results (TADH holds a fifth of the pace back for `safety`, TADHS16c; so reading has two fifths of the
pace). It prints the number for lead forms apart. TADS and TADI hand out up to 1,000 due tenants a minute
(`dueLimit`), the earliest `due_at` first, and a stop for all pauses the largest exposure first: the run
uses these numbers and not 200. Requests a day that one account may use at 5,000 accounts: 55 at Google
and TikTok, 138 at Meta, 34 at Microsoft and LinkedIn. **When the measured number does not fit, that is
said and not hidden:** the largest number goes to `docs/RUNBOOK.md`, and a line of `docs/HUMAN_TODO.md`
says which higher limit to ask the platform for. Below 1,000 tenants the KPI fails, and the track lowers
its requests (more rows in a page, fewer levels in a read) before it closes. **The number acts** (built by
TADR): a staff setting per platform holds the most accounts, managed and connected together. Its default
is the estimate of part B, and the closing step of the binding replaces it by the number KAD30 measured.
Above it a new account or connection waits, with a staff task; accounts that run go on. An alarm comes at
80 % of what requests without `safety` may use, which is 64 % of our own pace.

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
unconfirmed, what protects the money), `docs/HOWTO.md` (TADR: "Add a platform binding", "Run a live check
and commit its result"), `docs/RUNBOOK.md` (the platform refuses; the version ends; more tenants than the
pace carries), `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/THREAT_MODEL.md` (added lines),
`docs/HUMAN_TODO.md` with ids `<ID>-1` and on.

**Q41.1519 What the core must carry for the bindings: one set of additions, made once.** TADS's contract
was written before the bindings' needs were known. Everything below is optional and additive: a binding
that uses none of it behaves as before, and a test proves that for TADS's five simulated wires. **TADS
builds all of it**, in its steps TADSS07b, 09a, 09b, 10a, 10b, 11a, 11b, 13, 14, 15c, 16, 17, 20b and 24a
[plan TADS]; this text is what the bindings rely on. A binding never adds a second member for the same
need. What `main` has under another name keeps its name.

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
  /** Must be given, with `name`, when `operation.effect` is `change` and it is not one of `wire.operations`:
   *  true raises spending. Left out: the core throws before anything is sent. */
  raises?: boolean;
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
  /** Our result targets at this account: rows of `ads_assets`, kind `dataset`, key `results:…` (LinkedIn;
   *  asked of TADS after the rest). */
  conversions?: readonly { id: string; kind: 'qualified' | 'won' }[];
}
```

1. **Whose object, always.** `core/send.ts` passes `objects` with **every** request whose `objectIds` is not
   empty, also when the request names the account: without them the door refuses every ad that names a Page or a
   TikTok account (`objects_missing`, `checkTenant` in `transport/accounts.ts` [branch tadh]). At Microsoft
   (`namesAlways`) an empty list is passed too. `core/owned.ts` knows a report id by the account's row in
   `ads_reads`. The door compares whole texts and splits nothing, so a composed id would be refused as
   `other_object`. Therefore:
   - **One source for each id.** For each id of `objectIds` the core finds one source: a stored text of
     this tenant and account that is **equal** to it, or an id this same change recorded: the answer of a
     create, or of a read that named this account or one of its objects. For the kinds of point 8 only
     reads of this run count. A match by `sameId` alone is no source: `12~9~S` does not pass because
     `12~3~S` is stored.
   - The door gets `namedAs` of the **source's** text, never of the text the binding passed, and its `owned`
     answers true for exactly that set.
   - The core checks that each text of `namedAs` stands in that id as a whole, with no digit directly before or
     after it (`7` in `g7`, `22` in `22~44`, never `2` in `22~44`); else `wrong_account`.
   - A step with effect `change` names at most one composed id.
   - An id no table can know (TikTok's `task_id`) is not in `objectIds`; the request must name the
     account. Cases: with `22~44` and `33~77` stored, `22~77`; campaign 12 with campaign 15's budget; a
     swapped budget with and without this run's read; two composed ids in one change. Each but the read
     one: nothing is sent. And `paced` between a read and the change that uses its id, for a create and a
     cap: the next run goes on.
2. **Many requests in one change.** A run has 17 useful seconds and one tenant gets about one request a
   second, so a create of 9 to 19 requests passes the claim several times. That must not use up the five
   tries. TADS's briefs have two counters [plan TADS TADSS03b, 15a, 17]: `attempt` rises at every claim,
   has no limit and stops a worker that slept; `unapplied` has the limit of 5. It stays so. `unapplied`
   grows whenever a read-back finds a step not done, also when the run finished reads before it; `again`,
   `paced` and `waitWhen` never count. Where TADS's spec says "at most 5 attempts" (Q41.1154), `unapplied`
   is meant. A test makes a create of 19 requests with 3 in each run: it ends `applied`; one whose budget
   request is lost five times ends `failed`, `gave_up`, although its reads succeed each time.
3. **`onError` cannot hide what matters.** It is asked only for errors with `outcome: 'not_applied'` of
   the classes `invalid`, `permission`, `policy` and `notFound`; never for `rate`, `quota`, `conflict`,
   `auth` or `billing`. For a pause or another lowering request its answer decides one thing only: whether
   the error counts toward `lost_access`. The rest stays TADS's (a pause is tried again without an end).
   `not_the_account` is allowed for class `permission` alone. A test gives a binding that answers a
   verdict for everything, and the pauses, the lost sign-in and the billing hold still work. A need is
   shown through a `registerNeeds` provider (tenant) or TADM's task list (staff). **None of the three
   verdicts ever counts toward `lost_access`.** For a read or a `callWire` `then` and `holds` mean
   nothing: the caller gets the error and the need is shown. `holds: 'account'` is not stored apart: it
   holds while a change of that account waits with this need, and ends when that change was sent without
   the error.
4. **Refusals of our own.** `refuse(code, field?)` is exported by TADS's core: an `ApplyStep` whose
   `build` throws an error class of its own, so that the core can tell it from a wire's `TypeError` with a
   `WireError` as `cause`. A change it ended (`onError` gave no verdict) raises no alarm `our_mistake`. It
   never counts for the breaker, and neither does a failed check before a start (`not_confirmed`), because
   nothing was sent. When the refused change `isLowering` in the kernel's sense (a pause, a budget or an
   end day that does not raise; never a bid), the core pauses that campaign instead. A change with
   `partial` true is the exception: something was sent, so it is settled as half done (TADSS15c) and
   raises its alarm. `isRaising` answers true for `raises: true`. In a change of kind `set_account_cap` a
   step says `raises: false`: a cap is no raising request in the sense of `assertOrder` (Q41.1508, 2),
   although `raising.ts` lists it as `raises`; the test that compares the two exempts it. When a
   `readBack` says no, it is asked once more after 60 seconds before the step is sent again; what its
   `keep` gives is stored in both cases, so that a half-moved state is not forgotten. When it says yes,
   the step is recorded under its own key with what the `keep` of the `readBack` gives (by default `{ id,
   status }` of `getObject`), and `nextStep` is asked again: only its null makes the change `applied`.
5. `waitWhen` ends the run with `again`; the change stays in flight and its money counted. A wait without
   an end is the binding's fault. `nextStep` builds the step with `ctx.now` and the instants in `done`, so
   after a named time either the step's `expect` fails or `nextStep` returns `refuse(…)`; each wait has a
   test of its end. A staff alarm comes when a verdict `wait` was tried on 3 days, or when the reads of a
   start did not fit one run for 6 hours: neither may go on in silence.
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

`KAD26` to `KAD31` and `KAD43` are the bindings' numbers, given by the chain session (TADO has 32 to 35,
TADC 36 to 38, TADX 39 to 42; `KAD44` to `KAD46` are TADB2's own, `KAD47` is TADQ's, `KAD48` TADR's). Each
of the five measures them for its own platform. Results go to `autobuild/kpi.json` and `docs/KPI_LOG.md`
with the seed.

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
- TADS has its own Fable reviews for Q41.1519, TADR its own for the shared ground.
- **Fable review 2, money:** can a request that raises leave outside a judged change, not as its last
  step, or with a limit read wrongly. It reads `raising.ts`, `nextStep`, `joins`, `checksBeforeStart`,
  `capAvailable`, the reading of budgets and end days, and what part B names.
- **Gates.** Each step: its own command and `node tools/verify.mjs --only typecheck`, `--only lint`,
  `--only check`; the builder's report has the line `Verify: exit 0`. One full `pnpm verify` in the
  acceptance step and at closing. Start the database with `pg_ctlcluster 16 main start`.
- A step is at most about 770 lines of code and tests and at most a dozen files. Fixtures and expected
  results are written before the code they judge. A finding of a review is repaired before the next step
  that builds on it starts. At most two agents at a time.
- **[free]** marks a step that can be built before the needs are in `main`: it uses only what is in `main`
  and types quoted in this spec. A step that needs a wire is free once that wire is in `main`. The first
  free step that imports the wire in `packages/server` adds the two dependency lines of A1. An early start
  builds only these.
- The "ready" message to the chain session has the head commit, the "Deploy:" line of part B, the line of
  Q41.1513, and the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- .
  ':!autobuild/archive'`, which must be empty.
- No screen, no browser test, no new permission. New lists grow by added lines only.
<!-- shared:end -->

## Part B: what TADR builds

Part A is written for the bindings. For this track it says what they will rely on. Where Part A names a file of
Q41.1503, this part says how it is built.

### B1. Where this track starts

| Fact | Where | What follows |
| --- | --- | --- |
| The fake of the door is called with platform and request only; a Page call is answered before the Page's token is read | `transport/fake.ts` (`fakeAnswer`), `transport/page.ts` (`sendAsPage`) [branch tadh] | Q41.2203 |
| Under a fake `managerOf` answers `fake-manager-<platform>`, which Meta's wire refuses, because it is no number | `transport/fake.ts` [branch tadh] | A managed run writes a `ready` row with an id in the platform's form |
| The claim has one list of checks that may only refuse, after `guardChanges` has allowed; a later track adds one line there | [plan TADS] TADSS15c | Q41.2208 |
| `platform.ads_routes`: a live route of kind `account` is one with `released_at` null and not `kept_closed`; managed and connected accounts both have one | [plan TADS] TADSS05c, 11a, 19b | It is the count of Q41.2210 |
| `ads_routes` has no function that counts; `erp_client` has no right on the table | [plan TADS] TADSS05c | One function of our own, so one migration |
| `platform.ads_managed_settings` holds staff settings by key, at most 256 KiB each; `settingSchemas` and `managedSettings.set` take a further key without a migration | [branch tadm] TADMS04; [plan TADM] TADMS06a, 26 | The setting needs no migration |
| TADM's slots count managed accounts only, and hold the platform's own growth caps | TADM Q41.1227 | Another limit; both must allow |
| `platform.ads_pace` keeps windows of one second, for one hour; bucket `app` is our whole app | `4100_ads_pace.sql`, `transport/pacing.ts` [branch tadh] | Q41.2213 looks at 50 minutes |
| `ads_account_requests.reason` has a format check only | [branch tadm] TADMS03 | The reason `capacity` needs no migration |

### B2. Requirements

**Q41.2201 The list and the start.** `platforms/index.ts` as Q41.1501 says; the list is empty. Entries are
checked at start, in this order: `live.json` (Q41.2202), `everPassed` or a local environment,
`registerAdsBinding`, `start`. An entry that fails stops the start of the process with a fixed text that names
the platform. `startAdsBindings()` is called once each in `createApp` (`packages/server/src/app.ts`),
`registerServerJobs` (`packages/server/src/jobs/index.ts`) and `createAdminApp`
(`packages/server-admin/src/app.ts`); a test starts all three and counts. `bindingReadiness(platform)` answers
for a platform without an entry `registered: false`, `liveCheck: 'never'`, and never throws. An import test
holds Q41.1508, 1 for every folder below `platforms/`, also a future one.

**Q41.2202 `live.json`.** `platforms/live-file.ts`, pure: `readLive(value, wireVersion)` gives the file or
throws with the member's name. It refuses: a further member; a state other than the three; an id of `money` that
is not in `points`; outside `apiVersion` a text with 6 digits in a row (an account id) or one of 41 characters
or more (a token). `mayRegister(live, env)` and `factsHold(live, wireVersion)` are the two sentences of
Q41.1502. `everPassed` true beside an open money point is legal (a new version, an added point): then nothing
raises.

**Q41.2203 The test frame.** Below `packages/server/test/advertising/platforms/shared/`.
1. `speaker.ts`: the types of Q41.1503. `connect.ts`: `runWith(speaker, world)`.
2. `fakeAnswer(platform, request, at)` and the function given to `setFakeWire` get a third argument `{ asPage:
   string | null }`; `sendAsPage` passes the Page's id, every other caller null. Fakes with two arguments work
   on. The door decides and sends exactly as before: a test compares all answers with and without it, and
   `setFakeWire` still throws outside `APP_ENV=test`. No token and no secret is in it.
3. `run.ts` plays the cases of `cases/*.json`, one file per requirement from Q41.1505 to Q41.1511, and `leads/`
   and `results/` of Q41.1513. A case says: the world, the change or procedure, the fates, the expected kinds of
   requests, and the end state. What only one platform has stands in that binding's own cases. A case may say
   `needs: ['leadForms']` and the like, read from the wire's operations: it is **listed** as left out, never
   passed over in silence.
4. The runner calls `checkAccount` and `staysInAccount` over every request (Q41.1509).
5. **A sample**: `shared/sample/` has a speaker and a binding for TADS's simulated wire of Google and of Meta.
   It proves the frame. It is never in the list of `platforms/index.ts`; a test says so.

**Q41.2204 The speaker's check.** `speaker-check.ts` as Q41.1504, for any folder of fixtures. It fails for: a
fixture no operation claims, an operation without a `build` and an `answer` fixture, a number that comes back as
text, a name on `unheard.json` that does stand in the request. Ten broken sample speakers, one per rule, are
each found.

**Q41.2205 The KPI tool.** `tools/kpi/ads-bindings.mjs` with the arguments of Q41.1503, run by the `tsx`
of the repository like its neighbours. One scratch database per child, removed at the end, also after an
error. It prints the seed, and shrinks and keeps a failing history in `platforms/<platform>/histories/`.
`--platform all` takes the entries of the list; with an empty list and `--gate` it **fails** ("no
binding"). `--platform sample` runs the sample. `--only KAD48` needs no `--platform`. A KPI registers by a
file in `tools/kpi/ads-bindings/`, so that TADB2 and TADT2 add theirs without editing the others.
- *First half:* KAD26, KAD27, KAD28, and the shared planted faults of A3.
- *Second half:* KAD29, KAD30 (it prints requests per account and day, by kind, the tenants carried with and
  without lead forms, and a daily limit of the platform apart), KAD31, KAD43.

**Q41.2206 The live frame.** `tools/ads/live/run.mjs`: everything of Q41.1511 that is not a platform's. A
binding gives `{ platform, speakerForTests, points, extraFlags, nextStep, raising }`. The refusals stand in one
closed list **before** the request is built and once more over the finished request. `--record
<point>=confirmed|differs` writes one point a person found out by hand and sends nothing; it never writes
`everPassed`. The token comes from the code of `tools/ads/manager-sign-in.mjs`, is given to the frame by a
function and is in no line it prints. A run writes its marker first, so that the next run finds and removes what
a killed one left.

**Q41.2207 HOWTO.** "Add a platform binding" and "Run a live check and commit its result" in `docs/HOWTO.md`:
files in order, commands, what a failing gate means.

**Q41.2208 Money facts in the claim.** (Q41.1502; money) `moneyFactsHold(platform): boolean` in
`platforms/index.ts`: true in a local environment; else true only when every id of `money` is `confirmed` and
the file's `apiVersion` is the wire's. No binding: false.
1. One line in the claim's list of checks (B1). For a change that is raising it gives `waiting`, reason
   `account`, `next_at` in one hour. **Raising here** is what `isLowering` of the kernel does not cover among
   `set_status` `active`, `set_budget`, `set_end_day`, and every `set_account_cap`: a cap in a wrong unit is no
   net.
2. Pauses, lower budgets, nearer end days and creates (always paused) pass. A platform cannot be blocked from
   stopping: a test runs the watchdog's pause, the stop switch and `endPlan` with the facts gone.
3. It can only refuse. The guard, the funds and the stops are asked before it and do not change.
4. **The staff alarm is an alert of the platform, not of each tenant:** the rule `ads_money_unconfirmed`
   (critical) in `packages/server-admin/src/fleet/ads-capacity-rules.ts`, open while a registered platform's
   facts do not hold. 5,000 waiting changes give one alert.
5. There is no switch for it. The way out is a live check and a commit.
6. TADS's KAD2 and KAD3 run in full with the line in place and the facts true, then 100 histories in which they
   go away in the middle: no raise begins afterwards, and every pause leaves. Tests set the facts with
   `setMoneyFactsForTests(platform, boolean | null)`, refused unless `APP_ENV` is `test`, like `setFakeWire`;
   without it a local environment would always answer true.
7. **Deposits.** `managed/deposit-job.ts` (TADM) asks `moneyFactsHold('tiktok')` before it claims money in;
   false: the deposit waits and is asked again an hour later. Money back is never held. A deposit is no claim of
   a change, so point 1 does not see it. Tests: facts gone before the claim, nothing leaves; facts gone after a
   lost answer, the deposit is still looked up and never sent twice; money back passes.

**Q41.2209 The capacity setting.** (Q41.1514) `advertising/capacity/settings.ts`; key `capacity` of
`platform.ads_managed_settings`, its schema added to TADM's `settingSchemas`. Per platform `{ on, accounts,
forms, dailyRequests, perAccountDaily, passes }`; a member that is not set has the default, a broken value
counts as not set and is logged by its key. The limit is the smaller of `accounts` and `dailyRequests /
perAccountDaily`, rounded down.

| Default | google | meta | microsoft | tiktok | linkedin |
| --- | --- | --- | --- | --- | --- |
| `accounts` | 4,450 | 1,200 | 1,215 | 3,370 | 1,150 |
| `dailyRequests`, `perAccountDaily` | 15,000, 75 | – | – | – | – |
| **Limit** | **200** | **1,200** | **1,215** | **3,370** | **1,150** |
| `forms` | – | – | – | 210 | – |
| From | TADG2 B4: 4,450 with Standard access, 200 with Basic access | TADF2 B4: lead forms polled every 5 minutes | TADB2 B4, with the daily look at places | TADT2 B4 | TADL2 B4: leads polled every 10 minutes |

All are **estimates by the writers of the five specs**, each with TADH's fifth for `safety` taken off. The
defaults are constants in one file, `capacity/defaults.ts`; the last step of each binding replaces its row
by what KAD30 measured. When Google raises our access, staff change `dailyRequests`.

**Q41.2210 One place for each account.** `platform/4196_ads_capacity.sql`: `platform.ads_capacity_places`
(`platform, tenant_id, subject`), `state` (`waiting`, `taken`), `asked_at`, `seen_at`, `until`. `subject` is the
external id for a connection and our account id for a managed request. No right for `erp_client`; two functions:
- `ads_capacity_take(p_platform, p_tenant_id, p_subject, p_limit, p_passes, p_hold_minutes, p_now)` → `{ answer:
  'taken' | 'wait', waiting }`. Under one advisory lock per platform:
  1. This tenant already has a live route `account` whose external id or account id is `subject`: `taken`,
     no row. The tenant already holds a `taken` row for `subject` with `until` in the future: `taken`,
     `until` prolonged, whatever the limit, so a request in the middle never loses its place.
  2. Used = live routes of kind `account` at the platform + `taken` rows with `until` in the future that no live
     route stands for yet + waiting rows older than this one and seen in the last 36 hours.
  3. Used below `p_limit`, or `p_passes`: `taken`, `until` = now plus the minutes. Else a waiting row;
     `asked_at` never moves, so the oldest comes first.
- `ads_capacity_free(p_platform, p_tenant_id, p_subject)`.

It answers a word and one number, never a tenant or an id. `deleteTenant` removes the rows; `RESTORE_OUTSIDE`:
`keep`, with the reason. Rows older than 30 days go with the next call, at most 100 at once.

**Q41.2211 Who asks.** Exactly two callers; a test reads the imports.
1. **`accounts.connect`** (`advertising/accounts/connect.ts`), after the account was read and found usable and
   before its route is claimed, held for 10 minutes. `wait`: the answer is `platform_full`, nothing of the
   account is stored, and the tenant may try again; its row keeps its turn for 36 hours. A route that is `taken`
   by another tenant, or a commit that fails, gives the place back.
2. **TADM's claim** (`managed/create.ts`), under its locks and before `ads_slot_take`, held for 36 hours; each
   run of the job for a request in `sending` or `unknown` renews it. `wait`: the request stays `waiting`, reason
   `capacity`, which stands before `slot` in `managed/reasons.ts` and is passed over after 24 hours like `slot`,
   so that the planner takes another platform. A slot that is refused gives the place back.

Both put the staff task `capacity_full` (TADM's list, no tenant, one per platform) and end it when nobody waits;
staff can end it too. **Accounts that run are never asked**, nor is any change, read, pause or lead: no file of
`changes/`, `sync/`, `watch/` or `leads/` imports `capacity/`. A limit set below today's number stops nothing
that runs. A reconnect after a disconnect asks again.

**Q41.2212 Switching off.** All tenants: `on: false` for a platform answers `taken` to everybody and still
counts. One tenant: its id in `passes` (at most 100). Both act with the next call, without a deployment, and are
changed with `managedSettings.set` and its audit row. A tenant or platform whose keys are off never gets here.

**Q41.2213 Alerts.** `packages/server-admin/src/fleet/ads-capacity-rules.ts`, by the platform, no tenant in a
param:
- `ads_pace_near` (warning): in the last 50 full minutes the bucket `app` used at least 64 % of
  `ADS_APP_RATE` × 3,000 seconds: 80 % of what requests without `safety` may use, which is four fifths. It
  is **our own** pace. TADO's `ads_quota_near` is another number: the platform's limit for a day.
- `ads_capacity_near` (warning): live accounts at 80 % of the limit, or live routes of kind `form` at 80 % of
  `forms`. Forms are never blocked: TADI stretches its reading; the alert says that leads come later.
- `ads_money_unconfirmed` (Q41.2208).

**Q41.2214 At 5,000 tenants, killed, twice.** No job and no schedule. The function runs only for a new
connection or a new managed account; it reads about 5,000 routes of one platform by the primary key. The rules
read at most 3,000 rows of `ads_pace` per platform, every 5 minutes. A process killed after `taken`: the place
ends by itself after 10 minutes or 36 hours. The same call twice has one row. 50 callers for one place: one gets
it.

**What this track asks of others.** Asks, not steps:

| Of | What |
| --- | --- |
| TADS | All of Q41.1519, `refuse` included. S04 checks it and stops when a part is missing |
| TADM | It claims the route `page` with the text of `namedAs`, at TikTok and LinkedIn too (Q41.1519, 10). `ourLegalName` (TADMS06a). The check before a deposit is TADR's own line (Q41.2208, 7) |
| TADI | The clean-up of routes covers the identities of TikTok and LinkedIn (Q41.1519, 10) |
| TADO | `daily_limit` of `ads_platform_facts` and our `dailyRequests` are one number: the later of the two tracks reads the other's |
| The five bindings | Their needs and texts; their row in `capacity/defaults.ts` |

### B3. Every point of NOTES section 8, answered

| Point | Requirement, or who does it |
| --- | --- |
| TADH: `setFakeWire`, the import rules of the door | Q41.2203, 2 |
| TADH review of TADHS12, `fields` | `reach.ts` [branch tadh]; run over every request, Q41.2203, 4 |
| TADS: `registerPlatformStop` blocks pauses too | Not used; Q41.2208 lets pauses pass |
| TADS: `applyChange` is not exported | The frame drives jobs and procedures, never that function |
| TADM: `opening`, slots, the oldest first | Kept; capacity is asked before the slot |
| TADI, TADC: either order of merging | Q41.1513; the frame looks for the folders |
| TADK: histories of KAD1 and KAD2 | Q41.2205 uses them by relative path |
| Every point about one platform | The binding of that platform |

### B4. KPIs only this track has

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD48 capacity | 50 callers at the last place, connections and managed requests mixed, 200 rounds: exactly one gets it, 0 rounds above the limit; with 5,000 live accounts one call at most 20 ms (p95); a place renewed at a full or lowered limit: always `taken`; 200 killed runs: 0 places lost for longer than the hold, 0 taken twice; limit set below the number that runs: 0 requests of running accounts held, every pause leaves; `on: false` and `passes` act with the next call | `node tools/kpi/ads-bindings.mjs --only KAD48 --gate` |
| Money facts | 100 histories with the facts taken away: 0 raising requests afterwards, 0 pauses held; planted `facts_ignored` and `facts_hold_pause` found | `… --platform sample --only KAD28 --plant all --gate` |

KAD26 to KAD31 and KAD43 are run with the sample only. They prove the tool, and are not written to
`docs/KPI_LOG.md` as a platform's results.

## What changes for people using the app

Nothing at the merge: no binding is registered. Later a tenant that connects an account may read "This platform
is full at the moment. We have noted your place." and tries again. Staff get one task, three alerts and one
setting; no screen.

## Frozen clauses changed

None in `test/contract`. `platform_full` is an added error code of `advertising.accounts.connect`; the contract
record is written with `pnpm contract:record`, the reason goes to `docs/DECISIONS.md`.

## Lines this track adds to lists another track keeps

| File | Line | Reason, and who reviews |
| --- | --- | --- |
| `packages/server/src/{app,jobs/index}.ts`, `packages/server-admin/src/app.ts` | one call each | Q41.2201 |
| `advertising/transport/{fake,page}.ts` and tests (TADH) | the third argument | Q41.2203; Fable review 1 |
| `advertising/changes/claim.ts` (TADS) | one line | Q41.2208; Fable review 2; KAD2 and KAD3 in full |
| `advertising/managed/deposit-job.ts` (TADM) | one question before money in | Q41.2208, 7; Fable review 2 |
| `advertising/accounts/connect.ts` (TADS) | the place, `platform_full` | Q41.2211 |
| `advertising/managed/{settings,reasons,facts,create,tasks,choose-rules}.ts` (TADM) | key `capacity`, reason `capacity`, the call, task `capacity_full`, passed over | Q41.2209, Q41.2211; KAD17 in full |
| `packages/db/src/{contract,platform-api}.ts`, `src/schema/platform.ts`, `test/client-role.extras.json`, the isolation inputs, `procedures/delete.ts`, `restore/outside.ts` | the table and two functions | `docs/HOWTO.md`, "How to add a definer function" |
| `packages/server-admin/src/fleet/alert-rules.ts`, `fleet/locales/en.json`, `advertising/locales/en.json` | three rules, texts | Q41.2213 |

## Out of scope

- Q41.1519 (TADS). Every platform: its speaker, `live.json`, order of requests, live check (the bindings).
- Raising a pace, asking a platform for more, the platform's daily limit as an alert (TADO), stretching lead
  reads (TADI), growth caps of a platform (TADM's slots).
- Moving an account to another platform when one is full: TADA plans with what `accountStates` says.

## Decisions taken by default

1. Capacity counts live routes, because only they hold managed and connected accounts alike.
2. A place is taken before the route and ends by itself; so no clean-up job is needed.
3. The oldest waits first; a caller who does not come back loses its turn after 36 hours, as in TADM.
4. The limit is given to the function by our server, so that a new default needs no migration.
5. Google's default is 200 and not 4,450, until Google raises our access: its daily limit is the narrower one.
6. Forms give an alert and block nothing: a form belongs to an account that runs.
7. A cap waits for the money facts like a raise.
8. One alert for a platform instead of one alarm a day for each tenant: thousands of equal alarms hide others.
9. The money rule has no switch; the capacity rule has two.
10. **Fable reads two things**, by the list of what needs it (section 13 of `COORDINATION.md` on
    `claude/design-part-44`): the door's edit (isolation) and the claim's line (limits money). Capacity limits
    neither money nor access to data; its migration and callers get the independent review on Opus.
11. The frame is proven with a sample of two simulated wires, so the track needs no real wire.

## Not verified

- TADS and TADM are planned, mostly not built. Names are those of their briefs of 23 December 2026 (TADS
  `e9f327121`, TADM `8cb9d9352`). At `e9f327121` the briefs hold **no** part of Q41.1519 yet.
- The defaults of Q41.2209 are estimates. Whether Google counts a request that changes many objects as one
  operation: it does not, so 200 may still be too high (TADO Q41.1930 says the same of its count).
- 80 % (of four fifths) over 50 minutes is our own choice; nobody has measured a real day.
- No vendor page was needed.

## Screens for later

| Screen | Who | What |
| --- | --- | --- |
| Platforms at a glance (TADO's) | staff | accounts, limit, waiting, our pace, the state of the live check |
| Connect an account | tenant | the text of `platform_full` |

## Step outline

`T` is `pnpm test packages/server/test/advertising/platforms packages/server/test/advertising/capacity`. `B` is
`node tools/kpi/ads-bindings.mjs`. Every step also runs the three `verify --only` commands of A4.

| Step | Title | Kind | Produces, proven by | Build | Review | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| TADRS01 | [free] Cases first | test | `shared/cases/*.json` and their reader: the common cases of Q41.1505 to Q41.1511 and Q41.1513; cases of capacity and money facts with the expected end. `T` | Opus high | Opus high | – |
| TADRS02 | [free] `live.json` and the speaker's check | build | `live-file.ts`, `speaker.ts`, `speaker-check.ts`, ten broken speakers (Q41.2202, Q41.2204). Types from `autobuild/specs/part-41/wire.ts.txt`, in a local copy. `T` | Opus high | Opus high | S01 |
| TADRS03 | [free] The live frame without a sign-in | build | `tools/ads/live/run.mjs` with a given token and a small stand-in (Q41.2206). `pnpm test tools/test/ads-live-run.test.ts` | Opus high | Opus high | S02 |
| TADRS04 | Check what was merged | docs | `docs/DECISIONS.md`, "TADR: names that differ from the specs"; Q41.1519 part by part; the claim's list of checks; the local copy of types becomes an import | Opus high | Opus high | TADS, TADM |
| TADRS05 | `platforms/` and the start | build | Q41.2201, `moneyFactsHold`; `T`, `pnpm test packages/server-admin` | Opus high | Opus high | S04 |
| TADRS06 | The test frame | build | `connect.ts`, `run.ts`, the sample, the fake's third argument (Q41.2203). `T`, `pnpm test packages/server/test/advertising/transport` | Opus high | Opus high | S05 |
| TADRS07 | The KPI tool, first half | build | KAD26, KAD27, KAD28 with planted faults. `B --platform sample --only KAD26 --gate` and so on | Opus high | Opus high | S06 |
| TADRS08 | The KPI tool, second half | build | KAD29, KAD30, KAD31, KAD43 with the sample | Opus high | Opus high | S07 |
| TADRS09 | Money facts in the claim and before a deposit | build | Q41.2208, its alert; `pnpm test packages/server/test/advertising/managed`; `node tools/kpi/ads-server.mjs --only KAD2 --gate`, `--only KAD3 --gate` in full; `B --platform sample --only KAD28 --plant all --gate` | Opus high | Opus high | S07 |
| TADRS10 | Capacity: table and functions | build | `4196`, typed methods, isolation inputs, deletion (Q41.2210); 50 callers. `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | Opus high | Opus high | S04 |
| TADRS11 | Capacity: setting, callers, switches | build | Q41.2209, Q41.2211, Q41.2212; `T`, `pnpm test packages/server/test/advertising/managed`, KAD17 in full | Opus high | Opus high | S10 |
| TADRS12 | Capacity: alerts and KAD48 | build | Q41.2213, Q41.2214; `B --only KAD48 --gate`, `pnpm test packages/server-admin/test/fleet` | Opus high | Opus high | S08, S11 |
| TADRS13 | The live frame with the sign-in, HOWTO | build | Q41.2206, Q41.2207; the whole tool against the sample | Opus high | Opus high | S06 |
| TADRS14 | Break it | harden | An agent that did not see the work: a speaker that is too kind, a case that is left out, a raise past the facts, a place too many | Opus high | Opus high | S09, S12, S13 |
| TADRS15 | Fable review 1: the door's edit | review | Isolation: `transport/{fake,page}.ts` and their tests, `connect.ts`. Can the third argument change what leaves, or show a token | Fable high | – | S14 |
| TADRS16 | Fable review 2: the claim's line | review | Money: `claim.ts`, `deposit-job.ts`, `moneyFactsHold`, `live-file.ts`. Can a raise pass on an old fact, can a pause be held | Fable high | – | S14 |
| TADRS17 | Repairs | build | Each finding with a test that failed before; the commands of the step it belongs to | Opus high | Opus high | S15, S16 |
| TADRS18 | Documents | docs | Q41.1518 as far as it is shared; runbook: a platform is full, the pace is near its end, a money fact is gone | Sonnet medium | Opus high | S17 |
| TADRS19 | Licences and acceptance | docs | Full `pnpm verify`; KAD48, KAD2, KAD3, KAD17, K1, K2, K4, K6; the "ready" message | Opus high | Opus high | S18 |

**Order.** S01, S02, S03 (free). S04, S05, S06, S07, S08, S09 one after another; S10, S11 beside S05 to S08;
S12; S13 beside S07 to S12; S14; S15 and S16 side by side; S17, S18, S19.

**Free steps:** S01 to S03. They touch no file of TADS, TADM or TADH and need no wire.

**Number of steps:** 19. The design has no estimate; it counted this work inside the bindings. The frame and its
tool are seven (S02, S03, S05 to S08, S13), the money rule one, capacity three, cases and check two, the attack,
two Fable reviews and the repairs four, documents and acceptance two.

Q41.2201 in S05; 2202, 2204 in S02; 2203 in S06; 2205 in S07, S08; 2206 in S03, S13; 2207 in S13; 2208 in S05,
S09; 2209, 2211, 2212 in S11; 2210 in S10; 2213 in S09, S12; 2214 in S10, S12. Of Part A: 1501, 1502, 1512 in
S05; 1503 in S02, S05 to S08, S13; 1504 in S02; 1505 to 1511, 1513, 1515 to 1517 as cases and tool; 1514 in S10
to S12; 1518 in S18; 1519 is checked in S04.

**Deploy:** "Migration 4196 runs. No variable. Nothing opens and no binding is registered. The capacity setting
has its defaults; staff change it with `managedSettings.set`, key `capacity`."
