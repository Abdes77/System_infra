# Spec of track TADG2: Google Ads binding

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Of
`docs/design/part-41.md` the session reads only sections 3.1, 4.8, 5 (row and outline of the bindings)
and 11 (points 13, 19, 20, 21). Where the design and this spec differ, **this spec wins**.
Step ids: `TADG2S01` to `TADG2S19`. No migration. Requirements of its own: Q41.1530 to Q41.1540.
Branch: `claude/final-build-tadg2`. Needs: TADR in `main` (with it TADS, TADM, TADH and TADK) and the
wire TADG (pull request 124). TADI and TADC are needed by one step only (leads and results), in either
order of merging. The chain rules are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md` wins over both.

This track makes the server's advertising core able to use Google Ads: it says which requests a
change needs and in which order, reads what must be right before money can flow, and proves the
whole against a simulated Google that is spoken to in Google's real form. It adds the account limit
and the link to our payments account, both useful only once Google has granted us monthly invoicing.
It calls no platform in any step, spends nothing, switches nothing on and builds no screen. The free
Google Business Profile, which the design gave to this track, is the track TADQ. Part A is the same in
all five bindings; part B holds what is Google's.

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

The door has two looks [branch tadh, 783d0a829]. `checkAccount` (`transport/accounts.ts`) reads the ids of a
finished request itself. `staysInAccount` (`transport/reach.ts`, `google()`) looks at every request of a managed
account: only POST; on Google Ads only below `customers/<number>`, a search without the words `customer_client`
or `customer_manager`; on Data Manager only `/v1/events:ingest`. **Every request of the wire and of the extras
below passes as it is, so this binding adds no entry:** all reads are `googleAds:search`, `readBilling`,
`readCapProposal` and `readCallLinks` too; all changes are `googleAds:mutate`, `assets:mutate`,
`accountBudgetProposals:mutate` or `billingSetups:mutate`; results go to `events:ingest`. The one GET
(`customers:listAccessibleCustomers`) belongs to discovery, `customer_client` to our manager's calls: neither
uses this door. A GET of `paymentsAccounts` is refused there and is never made: the payments account comes from
`managerOf`. TADG2S08 proves each path.

### B2. Requirements

Paths without a folder are below `packages/server/src/advertising/platforms/google/`.

Of Q41.1519 this binding uses `onError`, `namedAs`, `idsOf`, `joined`, `name`, `waitWhen`, `readBack`, `confirm`
and `whenFine`, and adds no member.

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
| `set_account_cap`, own | `read_cap`, `wait_cap`, `read_billing`, `read_proposal`, `propose_cap` | Q41.1535 | `repeat`, `propose_cap` `value` | **yes, last** (`raises: false`, Q41.1519 point 4) |

- `sameId(a, b)`: when both have the campaign form, equal numbers before the first `~`; else equal text.
  `12~3~S` and `12~4~S` are one campaign; `12~3` (an ad) and `12~4` are two.
- `raising.ts` lists all operations of part A's rule. The extras: `createAssetGroup`, `linkCampaignAssets` (not
  used), `linkForm`, `linkPhone`, `linkBilling` `setup`; `readCallLinks`, `readAccountBudget`, `readBilling`,
  `readCapProposal` `read`; `accountCapFor` `raises`. `linkBilling` is `setup` because nothing can be spent on
  invoicing before an account budget is approved (Q41.1536). A test proves that `nextStep` never returns it.
  Each changing extra in a step says its `name` and `raises`: `createAssetGroup`, `linkForm`, `linkPhone` and
  `accountCapFor` all `raises: false`, the last because a cap is no raising request for `assertOrder`.
- **Ids at the door.** (Q41.1519 point 1) The door compares whole texts with the numbers of the request,
  `customers/<n>/campaigns/12` as `12`, and would answer `other_object` for `12~3~S`. So `namedAs` gives the
  runs of digits: `12~3~S` as `12`, `3`; `g7` and `g7~ad` as `7`; `22~44` as `22`, `44`. The core's check "a
  whole part of that id" must mean a whole run of digits, because `7` is no `~` part of `g7`. `namedAs` is
  applied to the **source** of an id: a stored text that is equal, or an id this change recorded. `sameId` alone
  is no source. Every changing step names at most one composed id; pictures, forms and ad groups of search are
  plain numbers. Cases: `22~77` with `22~44` and `33~77` stored; campaign 12 with the budget of campaign 15;
  `12~9~S` with `12~3~S` stored, without this run's read. Nothing is sent. The expected list stands in each case
  of TADG2S01; the door's two looks run over every request of every case.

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
5. **A second ad in a group that exists is refused before anything is sent**:
   `refuse('asset_group_needs_new_group')`. **Staff learn of it the first time:** `onError` answers `{ kind:
   'person', who: 'staff', need: 'asset_group_needs_new_group', then: 'fail', holds: 'change' }`, a task of
   TADM's list, because until TADA's plan writes a new group a text that must go keeps running. Not chosen:
   making a new asset group for the lone ad. Its group would stand in no plan, and pausing the plan's group
   would leave it running.
6. **Replacing a running ad (case 3 of Q41.1507)** is therefore a new ad group **key** in the plan, with its ad.
   "New beside old": version n + 1 holds both groups; version n + 2 leaves the old one out after the new ad is
   `approved`. "Old one paused at once": version n + 1 leaves it out. The old group is paused with `setStatus`
   on `g<n>`; its ad has the group's status, so the mirror shows both paused after one request. The run plays
   both orders by saving the plans itself. **TADA (asked):** its Q41.1426 keeps the same ad key for a fresh
   text; for Performance Max at Google the run writes a new ad group key instead, and leaves the old group out
   when the new ad is approved.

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
   `mutateError.RESOURCE_ALREADY_EXISTS`. `read_calls`: `readCallLinks` of the ad group, in Performance Max of
   the campaign. `link_phone` follows only when that list is empty; `after: 'value'`, `readBack` is
   `readCallLinks` and `expect` wants our number in it. So a repeat makes no second number (OP1). Another number
   that is there stays.
5. **A link that is refused never costs us the ad.** Both links have `fineWhen: ['invalid', 'policy',
   'notFound']`: the change ends `applied`, and the ad, which may be running, stands in the mirror. A step ended
   so is stored with the value null (Q41.1519 point 7), while a good link keeps `{ ok: true }`: **the null under
   `link_form` or `link_phone` is the note `link_refused`**, shown to staff with the steps of the change. Both
   steps carry `whenFine: { alarm: 'gave_up' }` (Q41.1519); the null tells staff which link. No new alarm code,
   which would need a migration.

**Q41.1533 Budget, end day, start.** (Q41.5; design 11 points 20, 21)
1. `read_budget` asks `getObject` and keeps `{ id, shared, dailyMinor }`. `shared` true (another campaign uses
   the budget): refused, nothing more is sent, code `budget_shared`, because the change would reach campaigns
   nobody judged. A lowering that is refused so is answered by a pause (Q41.1519 point 4). An answer null:
   `gone_at_platform`. `dailyMinor` null: refused, code `budget_unclear`.
2. `set_budget` uses the **id of that read**, not the mirror's: a person may have swapped the budget, and the
   old budget may belong to something else now. That id is allowed only because this run's read of the same
   campaign recorded it (Q41.1519 point 1). The core leaves out reads of an older run (Q41.1519 point 8), so
   after a wait `read_budget` is made again. The read itself names the mirror's id, which is stored.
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
own `budget_shared`, `budget_unclear`, `end_day_missing`, `cap_pending`, `no_invoicing`.
(`asset_group_needs_new_group`: Q41.1531 point 5.)
- **Our mistakes, with their alarm** (`onError` null): `asset_group_needs_ad`, `link_separately`,
  `needs_account_budget`, `not_supported`, and every `invalid` of Google itself.
- **Codes of results and of reading** (`onError` null; TADC's rules or the core's): `currency_not_valid`,
  `too_old`, `in_future`, `no_match_key`, `click_id_too_long`, `key_too_long`, `not_processed`,
  `unreadable_answer`.
- `gender_not_supported` is **not** in the list: NOTES names it, the code does not have it. A test compares the
  list with the codes in the wire's `src/` and fails for a code in none of the groups. The core does not ask
  `onError` for `rate`, `quota`, `conflict`, `auth` and `billing`; no code of these classes stands in a list
  here.
- The binding's own refusals are `refuse(code)` of TADS's core (Q41.1508 point 6).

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
5. `propose_cap`: `accountCapFor(ids)`, `name: 'accountCapFor'`, `raises: false`, with the ids of the last of
   these reads, **the lower `spentMinor` of `read_cap` and `wait_cap`**, and the change's own `moreMinor`: the
   lower one gives the lower limit. With `moreMinor` 0 and `spentMinor` 0 the limit is 1 minor unit, because
   Google takes no limit of 0 from this wire.
6. "Wait" is `waitWhen` with 30 minutes. When `ctx.now` is 12 hours past the `at` of `read_cap`, `nextStep`
   answers `refuse('cap_pending')` instead of the wait; the next daily run proposes anew. A proposal of somebody
   else that comes between the last read and ours answers `conflict` (`PENDING_UPDATE_PROPOSAL_EXISTS`): TADS
   (asked): a `conflict` on a change that creates nothing ends `failed`, which its Q41.1155 does not say yet.
   Nothing was proposed, and the next daily run reads it as waiting.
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
5. In `callWire` the name `linkBilling` is refused unless the account is `managed`, Google's, the tenant's own,
   its request is `made`, and the input equals `managerOf('google').billingId`, read there. No caller can hand
   in a payments account. `linkBilling` has `objectIds` `[]`: the payments account is ours and stands in no
   table, and this point checks it. The test of Q41.1509 names this one exception.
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
  there), and in `noteRate`, which gets the optional member `host`. The app's own window stays common. TADH has
  agreed to build it; if TADH's branch already holds the entry, TADG2S06 checks it with the case below and
  builds nothing.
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
`link_twice` (OP1), `lone_group_pause` (OP7), `automation_off` (OP4), `targeting_off` (OP18), `repeat_create`,
`result_repeat`. No money point needs an account that has already spent; `cap_unit` needs invoicing (TADG2-1).
- `cap_unit` is settled without a change: `--expect-limit <minor>` compares `readAccountBudget` with the limit a
  person sees in Google's own interface. It is **not** in `money`: it needs invoicing, a year or more away, and
  would keep Google switched off until then. Q41.1535 point 1 holds the cap back.
- `linkBilling` and `accountCapFor` have no flag; the tool refuses both **by name**, because `linkBilling` is
  `setup`.
- `budget_change` `differs`: the repair is decided now. `setBudget` then sends the amount alone, after
  `read_budget`, and the step carries `confirm: true` with a `readBack` of the campaign (Q41.1519): another
  budget id or another amount there means "not done" (Q41.1519, 4). The point is asked again after the repair.
- `docs/HUMAN_TODO.md` TADG-1 to TADG-3 stay; TADG-1 gets the exact command, not a second line.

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
| Google Business Profile beside Google Ads (design, Q41.20) | A track of its own, TADQ |

### B4. KPIs only this track has

None beyond A3. Numbers for KAD30, **an estimate by the writer from TADS's intervals, not measured**:

| Requests of one account a day | Estimate |
| --- | --- |
| Structure, four times, about 7 requests each | 28 |
| Figures `daily` and `corrections`, asset groups in a second turn | 7 |
| Watchdog, every 180 minutes (every 60: 24) | 8 |
| One change with its read | 3 |
| **Without a lead form** | **46** (62 with a watchdog every hour) |
| Leads, only with a form: every 60 minutes while Google's bell works (TADI Q41.1620) | 24 |
| Leads every 5 minutes, while the bell is missed | 288 |

- The pace is 691,200 requests a day; TADH holds a fifth back for `safety`, and half of the rest is
  276,480. Without forms it carries about 6,000 tenants, or 4,450 with the hourly watchdog. The other half
  carries the leads of 5,000 accounts while bells work (120,000 a day), but only 960 accounts whose bells
  are all missed: that goes to `docs/RUNBOOK.md`.
- With **Basic access**, 15,000 operations a day, the same numbers are about 325 tenants without forms, 210 with
  forms and bells, 45 without bells. The tool prints both limits. Standard access is needed **before 200
  tenants**, not 500 as line 41-2 of `docs/HUMAN_TODO.md` says; this track corrects that line. **The estimate
  for the capacity rule of Q41.1514 is 200 accounts** while access is Basic; with Standard access 4,450, until
  the acceptance step puts in the number KAD30 measured.

## What changes for people using the app

Nothing until staff switch the keys on, and Google's binding is not even registered outside a local environment
before the live check passed. Then: an admin can connect a Google Ads account, and accounts of our own can run.
A plan that asks for something Google does not take ends with a plain code for staff and no longer looks like a
fault of ours. No page changes.

## Frozen clauses changed

No migration, no procedure, no feature key. If a file under `packages/*/test/contract/` or `docs/contracts/`
must change, the clause and the reason go to `docs/DECISIONS.md`, `pnpm contract:record` runs, and an
independent review follows. `src/wire.ts` does not change.

## Lines this track adds to lists another track keeps

| File | Line | Whose |
| --- | --- | --- |
| `perObjectRate` | the two codes of Q41.1539 | TADS |
| `advertising/transport/{index,connected,pacing}.ts` | `paceKeyOf`, `host?` in `noteRate`; only when `main` lacks it; reason in Q41.1539 | TADH |
| `advertising/core/send.ts` | the name `linkBilling` in `callWire`, with its five conditions | TADS |
| `advertising/managed/{extras,open,tasks}.ts`, `managed/locales/en.json` | `readBilling?`, `linkBilling?`; the call; tasks `google_terms`, `asset_group_needs_new_group` | TADM |
| `packages/ads-wire-google/src/index.ts`, `src/notes.ts` | six extras, two input types, notes with `confirmed: false` | TADG |
| `platforms/index.ts` | one entry `{ binding, start }` | TADR |

## Out of scope

- Any call to Google, the live check itself, setting `opening.google`, `billingId` or a feature key.
- Reading invoices (`InvoiceService`): nobody yet. Moving a card-paid account to invoicing: by hand. Interests,
  a radius outside search, Local Services, shared budgets: refused.
- The Google Business Profile: TADQ. The shared ground and the capacity rule: TADR. Q41.1519: TADS.
- Lead forms and polling (TADI), results and consent (TADC), the plan versions of Q41.1531 point 6 (TADA).
  Search terms of Performance Max: not in the wire.

## Decisions taken by default

1. A lone ad under an existing asset group is refused, and staff learn of it at once; a replacement is a new
   group key. `joins` knows Performance Max by its long headlines, because an action names no kind.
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
7. If Google refuses the second operation of `setBudget`, the amount goes alone, with a read before and a
   confirming read after.
8. Data Manager has a pace key of its own, so that results never hold back a pause.

## Not verified

- Everything in section 7 of `docs/research/advertising-wire-google.md` [branch tadg], first OP3 and OP1.
- That `customers/<account>/paymentsAccounts/<id>` wants the **client's** number. Google's pages give the form
  and do not say whose number. If it is the manager's, `accountOf` throws and nothing is sent. The exact
  spelling of the 16 digits (hyphens or not) is open too; the value is sent as staff typed it.
- That `APPROVED_HELD` is always seen before the first budget. Read on
  developers.google.com/google-ads/api/reference/rpc/v26/BillingSetupStatusEnum.BillingSetupStatus: "Applies
  only to monthly invoicing configurations" (22 December 2026).
- The 15,000 operations of Basic access come from our research file; not read again on Google's page.
- Names in TADS, TADM, TADR and TADA: their code is not written yet, only their specs. No page needed here was
  blocked.

## Screens for later

| Step | Screen | What it shows | Procedures |
| --- | --- | --- | --- |
| TADG2S06 | Tenant: accept Google's lead form terms | One sentence and a link | `advertising.status` (`needs`) |

## Step outline

`T` is `pnpm test packages/server/test/advertising/platforms/google`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADG2S01 | [free once the wire is in `main`] Cases first | test | Expected order of requests for each row of Q41.1530, both orders of case 3, attack cases, error cases with the lists of Q41.1534 and Q41.1539. Proven by a reader that checks their shape | Opus high | Opus high | Q41.1507, 1509, 1530, 1531, 1534 |
| TADG2S02 | [free once the wire is in `main`] What Google's wire lacks | build | Fixtures first, then `billing.ts`, `cap-proposal.ts`, `create/ad-links.ts` (six operations), notes, input types. `pnpm test packages/ads-wire-google` | Sonnet medium | Opus high | Q41.1532, 1535, 1536; KAD14 |
| TADG2S03 | [free once the wire is in `main`] The speaker and its check | build | `test/…/google/speaker.ts` with planted faults, the check beside it; this local check is deleted when the shared one comes (TADG2S04). `T` | Opus high | Opus high | Q41.1503, 1504 |
| TADG2S04 | Check what was merged | docs | Names compared; TADR's shared ground, TADS's Q41.1519 and the door's two looks there, the local speaker check deleted; `docs/DECISIONS.md`. `pnpm test packages/server/test/advertising` | Opus high | Opus high | A1, Q41.1503, 1519 |
| TADG2S05 | Registration and the order of requests | build | `index.ts`, `live.json`, `raising.ts`, package and rule lines; `next-step.ts`: ads, links, budget, start, end day, `sameId`, `namedAs`, own refusals. Over 770 lines it becomes `TADG2S05A`. `T`, `pnpm check` | Opus high | Opus high | Q41.1501, 1502, 1508, 1512, 1530, 1532, 1533 |
| TADG2S06 | Known limits, terms, pace key | build | `onError`, `perObjectRate` lines, tasks `google_terms` and `asset_group_needs_new_group`; `paceKeyOf` when `main` lacks it, the 429 case first. `T`, `pnpm test packages/server/test/advertising` | Opus high | Opus high | Q41.1534, 1538, 1539 |
| TADG2S07 | Performance Max | build | `performance-max.ts`: `joins`, `idsOf`, group and link, the refusal. `T` | Opus high | Opus high | Q41.1531 |
| TADG2S08 | Connected and managed accounts | build | Both runs with the real wire; every path of the wire and the extras through `checkAccount` and `staysInAccount`, for a managed and a connected account. `T` | Opus high | Opus high | Q41.1505, 1506, 1509, 1537 |
| TADG2S09 | The account's limit | build | `cap.ts`: reads, waits and their end, the proposal, the lost answer. `T` | Opus high | Opus high | Q41.1535 |
| TADG2S10 | The link to our payments account | build | `extras.ts`, `callWire`, `managed/open.ts`; without `billingId` no request differs. `T`, `pnpm test packages/server/test/advertising` | Opus high | Opus high | Q41.1536 |
| TADG2S11 | Conformance | test | KAD26 and KAD28 with planted faults; defects fixed at the cause | Opus high | Opus high | Q41.1507, 1508 |
| TADG2S12 | Pace, errors, size, kills | test | KAD29, KAD30, KAD31, KAD43; an 8 MiB page, a 4,700,000-byte picture; Q41.1517 played | Opus high | Opus high | Q41.1510, 1514 to 1517, 1539 |
| TADG2S13 | Leads and results | test | Q41.1513 for Google, or its two lines | Sonnet medium | Opus high | Q41.1513 |
| TADG2S14 | The live check command | build | `tools/ads/live-google.mjs`, its points and flags, tested against the speaker only | Opus high | Opus high | Q41.1511, 1540 |
| TADG2S15 | Break it | harden | By an agent that did not see the work: KAD27, isolation inputs, swapped ids in the extras, composed ids without a source. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | Opus high | Opus high | Q41.1509, 1530 |
| TADG2S16 | **Fable review 1: isolation** | review | `next-step.ts`, `sameId`, `joins`, `namedAs`, `accountOf` with the new extras, `callWire`'s new name, `google()` in `transport/reach.ts` against every path | Fable high | – | Q41.1509, 1530, 1536 |
| TADG2S17 | **Fable review 2: money** | review | `raising.ts`, `next-step.ts`, `performance-max.ts`, `cap.ts`, `linkBilling`, the waits, `onError`, `check_start`, `live.json`, and the pace key: can anything still hold back a pause | Fable high | – | Q41.1508, 1531 to 1536, 1539, 1540 |
| TADG2S18 | Repairs of both Fable reviews | build | Each finding fixed at its cause, with a test that failed before. `T`, KAD27 and KAD28 with `--gate` | Opus high | Opus high | what the reviews found |
| TADG2S19 | Documents, licences and acceptance | accept | Q41.1518; the lines below; `docs/RUNBOOK.md` with both limits of B4; the measured number in the capacity setting. `pnpm check:licences`, full `pnpm verify`, all KPIs of A3 with `--gate` | Opus high | Opus high | all |

**Lines for `docs/HUMAN_TODO.md`:** TADG2-1: with invoicing granted, enter the payments account in the manager's
credential and run the check `cap_unit`; accounts with a card stay as they are. TADG2-2: ask Google for Standard
access before 200 tenants.

**Order and needs.** S01 to S03 need the wire TADG in `main`. S04 needs TADR in `main` (with it TADS and TADM);
every later step needs S04. Then S05, S06, S07; S08, S09, S10, S11, S12; S13, S14, S15; the reviews S16 and S17;
S18, S19. At most two at a time. TADI and TADC (S13) and TADA may be missing.

**Free steps:** none until TADG is in `main`; then S01, S02 and S03. S02 alone could run on TADG's branch, and
waits all the same, so that the package has one owner at a time.

**Number of steps:** 19. The design's estimate is 9. More, because the bindings now carry the shared conformance
rules of part A (cases, speaker, kills, live check, two Fable reviews), and because Google adds Performance Max,
the account's limit and the payments link.

**Deploy:** no migration, no variable; Google stays unregistered in every hosted environment until a live check
is committed.
