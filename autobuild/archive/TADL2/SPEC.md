# Spec of track TADL2: LinkedIn, the binding

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Of the design
`docs/design/part-41.md` the session reads sections 3.1, 4.4, 4.5, 4.8, 10.1 and, of section 11, points 17 to
20. Where the design and this spec differ, **this spec wins**; "Decisions taken by default" says where. Step
ids: `TADL2S01` to `TADL2S21`. No migration; `4199` stays free. Branch: `claude/final-build-tadl2`. Needs: TADM
in `main` (and with it TADS, TADH and TADK), the LinkedIn wire (TADL, in `main` since pull request 116) and
TADR in `main` (the shared ground, Q41.1503). TADI and TADC are needed by one step only, in either order. The
chain rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`;
`autobuild/COORDINATION.md` wins over both.

The track connects the server's core to the LinkedIn wire, so that LinkedIn campaigns can be made, started,
changed, stopped and measured. It gives the wire seven more operations that the core needs, without changing
the contract file. It proves with the real wire and a simulated LinkedIn that nothing is spent outside a judged
change and that no tenant reaches another one's account. It writes the command with which staff later check the
open facts on a real account.

It calls no advertising platform, spends nothing, builds no screen and switches nothing on: after this track
LinkedIn still answers `not_available` everywhere but in local environments, until staff have run the live
check and set `opening.linkedin`.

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

## Part B: what differs for LinkedIn
**Words of this part.** *Group*: LinkedIn's campaign group, our `campaign`. *LinkedIn campaign*: our
`ad_group`; it holds the daily budget and the end. *Creative*: our `ad`. *Page*: an organization's page, our
identity. Vendor pages are below `learn.microsoft.com/en-us/linkedin/marketing/`, all read on 22 December 2026
in the version `li-lms-2026-11`.

### B1. Where this platform starts
**The wire** `packages/ads-wire-linkedin` [main]: 23 operations, 5 of the manager, `leadHook`, `accountOf`;
version `202611`, which ends on 2027-11-16; `maxResults` 300 (NOTES and the design say other numbers; the code
counts).

| Fact | Where | What the binding does with it |
| --- | --- | --- |
| `createCampaign` always makes a group `DRAFT`, without budget and without end | `src/create.ts` | start is a change of its own, Q41.1588 |
| `createAdGroup` with `paused` makes a LinkedIn campaign `DRAFT`; an active one in a draft group is refused, 400 `ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS` | `src/create.ts`; `docs/research/advertising-wire-linkedin.md` question 17 | first the group is switched on, last the LinkedIn campaign |
| `PAUSED`, `DRAFT` and `ARCHIVED` are all read as `paused`, `COMPLETED` as `active` | `src/objects.ts` | the word itself is read by an extra, `readState` |
| `setEndDay` sends no start; its nested patch is on no vendor page. `COMPLETED` does not start again with it | `src/changes.ts`, `WIRE_NOTES.setEndDay` | replaced by an extra, `setRun`, Q41.1591 |
| `setBid` does not know the goal and guesses it from the strategy | `src/changes.ts` | Q41.1592 |
| `removed` sends `PENDING_DELETION`, which LinkedIn refuses for a draft | `src/changes.ts` | extra `deleteDraft`, Q41.1596 |
| The address of an upload is a secret and is needed by the next step | `src/images.ts` | Q41.1594 |
| `createConversion` ties at most 200 LinkedIn campaigns, those that exist then | `src/results.ts` | extra `tieConversion`, Q41.1597 |
| `identityState` does not compare the member of a row; `listIdentities` gives the number as the name | `src/manager.ts`, `src/identities.ts` | Q41.1598 |
| Figures: 7 days a request for campaigns and ad groups, 1 day for ads; days in UTC | `src/figures.ts` | KAD30, B4 |

**The door** [branch tadh], `packages/server/src/advertising/transport/`: 5 requests a second for the whole
app; an upload goes out only as `PUT` below `www.linkedin.com/dms-uploads/`, with a non-empty `objects.ids`,
without following a redirect, and up to `maxRequestBytes`; a request that names a Page needs `objects`;
`X-RestLi-Method` may be `FINDER`, `PARTIAL_UPDATE`, `BATCH_PARTIAL_UPDATE` or `BATCH_CREATE`, **not yet
`DELETE`** (`request.ts`, `RESTLI_METHODS`). For a **managed** row the second look, `staysInAccount` in
`reach.ts` (`783d0a829`), lets only the paths of `LINKEDIN_PATH` out. Every request of the wire and the extras
was held against it:

| Request for a managed row | `reach.ts` today |
| --- | --- |
| `adAccounts/{id}`, its `adCampaignGroups`, `adCampaigns`, `creatives`, with or without an object: so also `readState`, `setRun`, `deleteDraft`, `setGroupTotal` | passes; `fields` of one creative holds plain names; no request has `projection` or `decoration` |
| `adAnalytics`, `adTargetingEntities`, `images` (start), `leadForms`, `leadFormResponses`, `conversions`, `conversionEvents`; the upload at `www.linkedin.com` | passes |
| `GET images/{urn}`: `imageState` | **refused**: without an entry no managed account gets an ad with a new picture |
| `PUT campaignConversions/(…)`: `tieConversion` | **refused** |
| `organizationsLookup`: `pageNames` | refused, and it stays so: discovery alone sends it, never for a managed row |

**The core** [plan TADS]: `assertOrder` and `isRaising` (TADSS09a) count every `setStatus` with `active` as
raising and refuse a step after it. That rule and LinkedIn's draft rule cannot both hold, so the core needs one
narrow exception (Q41.1588).

**What the vendor's pages say beyond the wire**

| Page | It says |
| --- | --- |
| `integrations/ads/account-structure/create-and-manage-campaign-groups` | `totalBudget` is "the maximum amount to be spent across all associated campaigns and creatives for the duration of the campaign group". `runSchedule.end` "is required if totalBudget is set". It is changed by `POST …/adCampaignGroups/{id}` with `{ "patch": { "$set": { "totalBudget": { "amount", "currencyCode" } } } }`. In an account of type `ENTERPRISE` "only name and status are mutable". No smallest or greatest amount is named, no answer for a total below what is spent, and no sample changes the end of a group. A `DRAFT` group is deleted with `DELETE`. "Whenever an Ad Account is created, a new campaign group is automatically created for it" |
| `…/create-and-manage-campaigns` | A `DRAFT` LinkedIn campaign is "not eligible for serving". A `COMPLETED` one starts again when `status` `ACTIVE` and the whole `runSchedule` are set; "you must also pass in start, which is an immutable field". `DELETE` removes a draft |
| `…/create-and-manage-creatives` | "The creative intended status is set independently from parent entity status"; the parent's wins. Review starts when the creative becomes active. `DELETE` works for a draft and for any creative "linked to a Campaign in a DRAFT state", with the header `X-RestLi-Method: DELETE` |
| `integrations/ads-reporting/conversion-tracking` | `PUT /rest/campaignConversions/(campaign:…,conversion:…)` ties one LinkedIn campaign to one rule; answer 204. Only tied campaigns count (page `conversions-api`) |
| `community-management/shares/images-api` | `GET /rest/images/urn:li:image:{id}` answers `status`: `WAITING_UPLOAD`, `PROCESSING`, `PROCESSING_FAILED`, `AVAILABLE`; `rw_ads` is enough |
| `community-management/organizations/organization-lookup-api` | `GET /rest/organizationsLookup?ids=List(…)` gives `localizedName` without administrator rights |

### B2. Requirements
**Q41.1586 Seven more operations in the wire.** (design 11 "How to read what section 14 has") They are exported
beside `wire` as `linkedinAds`, a frozen object of `WireOperation`s; `src/wire.ts`, `wire.operations` and
`accountOf`'s rules do not change. `src/request.ts` learns the method `DELETE` and the header value `DELETE`.
Each has fixtures `build*`, `answer*`, `error*` with page and date, and a note with `confirmed: false` in
`LINKEDIN_NOTES`. The surface test lists the new names and keeps every line it has; the conformance test covers
the seven like the 28.

| Name, file | Input → value | Request; success | Effect, `raising.ts` |
| --- | --- | --- | --- |
| `readState`, `run.ts` | `{ kind: 'campaign' \| 'ad_group', id }` → `{ id, word, startAt, endAt }` (LinkedIn's own word, epoch ms or null), or null at 404 | `GET` of the object; 200 | read; `read` |
| `setRun`, `run.ts` | `{ adGroupId, startAt, endDay, startAgain }` → `{ id }` | `PARTIAL_UPDATE`, `$set: { runSchedule: { start, end } }`, with `status: 'ACTIVE'` only when `startAgain`; 204 | change; `raises` |
| `deleteDraft`, `drafts.ts` | `{ kind: 'campaign' \| 'ad_group' \| 'ad', id }` → `{ id }` | `DELETE` of the object, the header only for an ad; 204 | change; `lowers` |
| `setGroupTotal`, `group-budget.ts` | `{ campaignId, startAt, endDay, totalMinor }` → `{ id }` | `PARTIAL_UPDATE` of the group: `totalBudget` and the whole `runSchedule`; 204 | change; `raises` |
| `imageState`, `images.ts` | `{ imageId }` → `{ id, state: 'waiting' \| 'ready' \| 'failed' }`; `WAITING_UPLOAD`, `PROCESSING` and an unknown word are `waiting` | `GET /rest/images/{urn}`; 200 | read; `read` |
| `tieConversion`, `tie.ts` | `{ adGroupId, conversionId }` → `{ id }` | `PUT /rest/campaignConversions/(campaign:{urn},conversion:{urn})`, body `{ campaign, conversion }` with the same two URNs; 204 | change; `setup` |
| `pageNames`, `identities.ts` | `{ ids }`, 1 to 50 → `{ id, name }[]`, only what the answer has | `GET /rest/organizationsLookup?ids=List(…)`; 200 | read; `read` |

`endDay` becomes the instant `00:00Z` of the next day, as in `src/create.ts`. A `startAt` that is null, a
`totalMinor` that is not above 0, an id of another form: `TypeError`. An answer about another id: `unreadable`.
`accountOf` is the account for the first four and null for the last three. As a step each changing one gives
`name` and `raises`: `setRun` true, `setGroupTotal` true (no step sends it), `deleteDraft` false,
`tieConversion` false.

**The door's entries** (step TADL2S09, after TADH is in `main`; each with an attack test, read in Fable review
1). If the door already holds an entry, the step checks it with its attack test and builds nothing.
- `reach.ts`: `images/<urn of one image>`, `GET` only, only `vouched` (may come from TADHS16d). Attack: the
  picture of tenant B under the same manager; a `PUT`; the URN of another kind; one more segment.
- `reach.ts`: `campaignConversions/(campaign:<urn of a sponsoredCampaign>,conversion:<urn of an
  llaPartnerConversion>)`, `PUT` only, only `vouched`, exactly these two members. Attack: a LinkedIn campaign
  or a rule of tenant B; other ids in the body than in the path; a list; `GET`, `DELETE`.
- `request.ts`: `DELETE: 'DELETE'` in `RESTLI_METHODS` (TADHS16c). Attack: every other pair.
- `request.ts` or `accounts.ts`: at LinkedIn `DELETE` only for one group, one LinkedIn campaign or one creative, for
  managed **and connected** rows (`reach.ts` sees managed ones only). Attack: `DELETE` of an account, for both; of a
  list; of a tie.

**Q41.1587 The binding and the order of requests.** `linkedin/index.ts` has the values of Q41.1501, `nextStep`,
and no `prepare`, `joins`, `sameId`, `namesAlways`, `checksBeforeStart` or `capAvailable`. `checksBeforeStart`
is not used, because `nextStep` itself needs what those reads answer. Of Q41.1519 it uses `onError`, `name`,
`identityNames`, `raises`, `carry`, `waitWhen`, `asset` and `facts.carried`, and the default read-back by the
step's own object. It adds no
member to the contract; two are asked of TADS (Q41.1597). When the merged contract has the optional member that
names a further operation for `callWire`, the binding fills it with `tieConversion`. Steps, by action:

| Action | Step key: operation | `after` | Raises | `objectIds` |
| --- | --- | --- | --- | --- |
| `create_campaign` | `create_campaign`: `createCampaign`, `paused` | marker | no | – |
| `create_ad_group` | `place:…`, `target:…`: `findTargets` (the core's) | repeat | no | – |
| | `create_ad_group`: `createAdGroup`, `paused` | marker | no | group, Page |
| | `tie:<rule id>`, one per rule of `facts.conversions`: `tieConversion` | repeat | no | LinkedIn campaign, rule |
| `create_ad` | `image_start:<n>`: `startImageUpload` | repeat | no | Page |
| | `image_put:<n>`: `uploadImage` | repeat | no | image |
| | `image_ready`: `imageState` | repeat | no | image |
| | `create_ad`: `createAd`, `active` | marker | no | LinkedIn campaign, Page, image, lead form |
| `create_lead_form` | `create_lead_form`: `createLeadForm`; names the account only | marker | no | – |
| `set_status` `active`, group | `state_group`, `under`, `state_run`: reads; then Q41.1588 or Q41.1589 | value | the last one | group, LinkedIn campaign |
| `set_status` `active`, LinkedIn campaign | `state_group`, `under`, `state_run`: reads; `set_status`: `setStatus`; only under Q41.1588, "A LinkedIn campaign alone" | value | the last one | group, LinkedIn campaign |
| `set_status` `active`, ad | `set_status`: `setStatus` | value | yes | the object |
| `set_status` `paused` | `set_status`: `setStatus`, one step, no read | repeat | no | the object |
| `set_status` `removed` | `state` (for an ad: of its LinkedIn campaign), for a group also `under`; then `delete` or `set_status`, Q41.1596 | repeat | no | what each request names: the object, or the ad's LinkedIn campaign |
| `set_budget` | `set_budget`: `setBudget` on the LinkedIn campaign | value | yes | LinkedIn campaign |
| `set_end_day` | `state_run`, when it starts again also `state_group` and `under`: reads; `set_run:<our id of the LinkedIn campaign>`: `setRun` | value | the last one | LinkedIn campaign, group |
| `set_bid` | `set_bid`: `setBid` | value | no | LinkedIn campaign |
| `set_account_cap`, `create_keywords`, `add_negative_keywords` | refused, `not_supported` | – | – | – |

The binding refuses with `refuse(code)` of TADS's core (Q41.1519, 4), returned by `nextStep` as the next step;
`nextStep` itself never throws. Nothing more is sent and the change ends `failed` with the code. The codes are
`budget_unclear`, `changed_outside`, `end_day_over`, `bid_not_for_goal`, `one_text_only`, `no_page`,
`image_failed`, `not_supported`; each has a case. An ad is made active from the start: LinkedIn lets the parent
decide, review begins only then, and under a draft nothing serves. A creative adds no budget, so `createAd` is
`setup` in `raising.ts`. `onError` answers `plan_limit` for `FIELD_VALUE_TOO_LOW` of `createAdGroup` and
`setBudget`, because LinkedIn's smallest budget depends on the audience; for `permission` see Q41.1597; else
null.

**Q41.1588 The first start: the group is opened, then the LinkedIn campaign is started.** (Q41.5, Q41.6; money)
After the three reads of **this run** (the core gives only this run's entries, Q41.1519, 8). Points 1 to 3 hold
for **every** start, going on after a pause (Q41.1589) included:
1. `state_group` (the group's word), `under` (`listObjects` of kind `ad_group` with the group as parent, one
   page; kept: `{ complete, rows: [{ id, status, dailyMinor, endDay }] }`), `state_run` (word of our LinkedIn
   campaign).
2. `under` must be complete (`nextCursor` null) and hold, but for `removed` ones, **exactly one** LinkedIn
   campaign: the one of our mirror, with `ours`. None, or another: `changed_outside`. A second one, whoever
   made it and whatever its status: `changed_outside`; nothing is sent, and the group stays as it is. This also
   answers what a person's campaign in our group does: we do not switch a group on that would switch on
   something of theirs.
3. Its budget and end day equal those of our row; else `changed_outside`. One that cannot be read counts as
   different. An end day that is over: `end_day_over`.
4. `state_run` says `DRAFT`: it was never started. When the group is not `ACTIVE`: `open_group` = `setStatus`
   `active` on the group. Then, **last**, `start` = `setStatus` `active` on the LinkedIn campaign.

**The exception in the core** (Q41.1508, 2, and this requirement; `core/steps.ts`), exactly: `setStatus` with
`active` counts as **setup**, not as raising, when all of this holds, and in no other case at any platform:
- the platform is `linkedin`; the action is `set_status` `active` of an object of kind `campaign`;
- the step's key is `open_group`, its operation is `wire.operations.setStatus`, its input is exactly the kind
  `campaign`, the external id of `facts.campaignRow` and `active`;
- the three entries before it in `done`, which holds this run's entries only, are `state_group`, `under`,
  `state_run`, at most 60 seconds old by `adsNow()`;
- `state_group` is of that group and says `DRAFT` or `PAUSED`;
- `under` is complete and has one row that is not `removed`, with the id of the only ad group of
  `facts.adGroupRows` that is not `removed`; its `dailyMinor` and `endDay` are not null and equal that mirror
  row's; the mirror rows of the group and of the LinkedIn campaign are both `ours`;
- `state_run` is of that same id and its word is `DRAFT`.

After `open_group` only `start` for that LinkedIn campaign may follow in the same run, and a change may not end
`applied` after it. The core checks this from `done` itself; the binding has no say in it. Why it is safe: with
only drafts below it a group cannot spend, and the whole change, budget included, was judged by the guard
before its first request, so its money counts from the claim on, whichever step is the last one sent.

**A half-done start counts, and is paused when it ends.** TADS counts `ready` and `waiting` as in flight only
with `partial` true (TADSS15c). So:
- `partial` is set true in `apply-job.ts`, in a transaction of its own that commits **before** `open_group` is sent; set
  afterwards, a lost answer would leave a group that may be active uncounted.
- When the change then ends `failed`, `refused` or `cancelled`, the same transaction (`settlePartial`,
  `changes/effect.ts`) writes the group's mirror row as `active`, so that its item counts in full, and writes a
  safety change that pauses the group. An `open_group` that was sent but not recorded (its answer lost, the process
  killed) is treated as done: the pause of a group that is a draft still harms nothing.
- TADS (TADSS16) reads the stops again before every switch to active, `open_group` included. With a stop
  nothing more is sent, and after `open_group` the line above applies.
- Cases, each after `open_group`: its own answer is lost and the change then ends; `start` answers `billing`; `invalid`; the limit is lowered and the claim
  refuses; a stop; `again`, then all goes well. And `paced` after each of the five steps: the next run begins
  with `state_group`.

**A LinkedIn campaign alone.** `set_status` `active` of a LinkedIn campaign is refused with `changed_outside`
unless the row of its group is `active`. It makes the three reads of point 1 in the same run, and points 2 and 3
hold for it, budget and end day. The group must say `ACTIVE`, the LinkedIn campaign `DRAFT` or `PAUSED`; one that says
`ACTIVE` is already so and nothing is sent; `COMPLETED` is `end_day_over`; every other word is `changed_outside`. The guard is given the group's item with its real budget, never an
item without cost as for ads (TADS Q41.1135, 7): with the group running, this request starts the spending.

**Who builds it.** The exception: TADS, TADSS09a. `partial` before `open_group` and its settling: this track,
TADL2S07, unless TADS holds them by then. The exception is the first thing Fable review 2 reads, and its cases
stand here too: each line of it broken alone makes the step raising, and `assertOrder` throws before anything
is sent; the same step at each other platform throws.

**Q41.1589 Going on, stopping, killed half-way.** The pause goes to the group: one request stops everything
under it. So after a pause the LinkedIn campaign is still `ACTIVE`, and `nextStep` tells the two starts apart
by LinkedIn's own word, not by what we remember:

| Group says | LinkedIn campaign says | Steps after the reads |
| --- | --- | --- |
| `DRAFT` or `PAUSED` | `DRAFT` | `open_group`, `start` |
| `ACTIVE` | `DRAFT` | `start` |
| not `ACTIVE` | `ACTIVE`, `PAUSED`, `ARCHIVED` | `resume` = `setStatus` `active` on the group: raising, last, no exception. A LinkedIn campaign that a person or a policy paused stays paused |
| `ACTIVE` | `ACTIVE`, `PAUSED`, `ARCHIVED` | none: it is already so; the change is applied |
| any | `COMPLETED` | `end_day_over`: a new end day comes first (Q41.1591) |
| gone, or a word not in the table | any, or gone, or a word not in the table | `changed_outside` |

On every line the points 1 to 3 of Q41.1588 come first. Cases for `resume` too: a second LinkedIn campaign, one
that is not ours, another budget, another end day: `changed_outside`, nothing sent.

| Killed or lost | At LinkedIn | What happens |
| --- | --- | --- |
| before `open_group` is sent | both `DRAFT` | in flight, money counted; begins again with the reads |
| `partial` set, `open_group` not sent yet | both `DRAFT` | in flight, money counted; begins again with the reads; if the change ends instead, the group is written as `active` and paused |
| `open_group` sent, answer lost | group `DRAFT` or `ACTIVE` | `partial` is true already; `unknown`, read back at the group; whatever it says, the change goes to `ready`, never to `applied`; if it ends instead, as in Q41.1588 |
| after `open_group`, before `start` | group `ACTIVE`, LinkedIn campaign `DRAFT` | nothing can serve; in flight; the next run sends `start` alone |
| `start` sent, answer lost | either | `unknown`; read back at the **LinkedIn campaign**, not at the group; `ACTIVE` is applied, `DRAFT` goes on |
| a stop comes between the two | group `ACTIVE` or `PAUSED`, LinkedIn campaign `DRAFT` | nothing more is sent; the group is written as `active` and paused, as in Q41.1588; later the first line of the table above |
| a stop comes while `start` is unknown | either | the group is paused at once, before the read-back |

- **Read-back by the step.** The default of `readBack` (Q41.1519) reads the object that the unfinished step
  names, here the LinkedIn campaign for `start`. Reading the change's object would find the group active and
  call a half-done start finished; a case proves it.
- **The mirror follows both.** `start` and `open_group` keep `{ object: { kind, id, status } }`; TADS (TADSS16)
  writes that status to the mirror row of the object when it records the step. Else the next structure read
  finds a LinkedIn campaign that is active and was not confirmed, and pauses a managed account for
  `changed_outside`.
- **A pause that LinkedIn refuses.** The pages allow `ACTIVE` to `PAUSED` and say nothing about `DRAFT` to
  `PAUSED`. So a pause answered with class `invalid` is read back before it counts as failed: the group read as
  `paused` (`DRAFT` too) is a confirmed pause; read as `active`, it is tried again as every failed pause. No
  other class and no other status is treated so.
- **An ad in review cannot be paused** (400). The change ends `failed`; the runner does not ask again before
  the ad's `review` is no longer `pending`. When the text must not be shown at all, the group is paused
  instead: that choice is TADA's.

**Q41.1590 What counts as one campaign.**
1. The budget stands on the one LinkedIn campaign of a group. Two or more that are not `removed`: `set_budget`
   and `set_end_day` are refused with `budget_unclear`; pausing works.
2. **Days times the budget is no limit.** LinkedIn's page of campaigns promises such a total; its help page
   speaks of twice the budget a day (design 4.2). The kernel counts twice the budget every day
   (`packages/ads/src/capabilities.ts` [branch tadk], `dayPerMille` 2000). The binding passes no other number;
   `lifetimeLeftMinor` stays null, also when a person set a `totalBudget`.
3. **The empty group of a new account.** LinkedIn makes one group in every new account, active and without a
   budget. Passed on as "budget unknown" it would make the guard refuse every start in every LinkedIn account,
   for ever. So a group is given to the guard without cost (`dailyMinor` 0, `lifetimeLeftMinor` 0), and is no
   reason for `changed_outside`, only when **all** of this holds: it is not `ours`; a complete structure read
   shows no LinkedIn campaign under it but `removed` ones; and no create under it is `ready`, `waiting`,
   `sending`, `unknown` or `applied` since that read was asked for. **A group of ours without a LinkedIn
   campaign has `dailyMinor` null, never 0**: the kernel does not judge the start of an item without cost
   (`packages/ads/src/guard.ts`, `raises`, `isCostless` [branch tadk]), so our own new campaign would start
   unjudged. Case: our group is made, a structure read finds it empty, the LinkedIn campaign is made, a start
   over the limit: refused. Built by TADL2S08 in `limits/guard-input.ts` and `changes/outside.ts` (Q41.1508,
   5).
4. LinkedIn may refuse a lower budget (`FIELD_VALUE_TOO_LOW`, `CONDITIONAL_VALUE_TOO_LOW`). Then the campaign
   is paused, as TADS Q41.1157 does where a cut goes beyond a platform's rule. For a lowering request `onError`
   decides nothing but `lost_access`, so these two codes are a line in `changes/refused.ts`, called from `apply-job.ts`: **a lowering
   change that ended `failed` with one of them makes the pause, whatever its basis** (plan, staff, runner, policy).

**Q41.1591 End days.** (Q41.6) `set_end_day` reads `state_run` and then sends `setRun` with **the start
LinkedIn gave** and the new end: the only form its page shows. `startAt` null: `changed_outside`.
- `startAgain` is true when the word is `COMPLETED`, or `ACTIVE` with an `endAt` that is over, **and**
  `paused_by` of the LinkedIn campaign's row is null, because the word `COMPLETED` may hide a pause. The
  group's word is read too: when our row says the group is paused and LinkedIn says `ACTIVE`,
  `changed_outside`. **It starts spending, so `under` is read in the same run too, and points 1 and 2 of Q41.1588 and the
  budget part of point 3 hold**; the end day is what changes. A pause of the group by the watchdog does not count here: it is ended by its own judged
  start. It is false for `DRAFT`, `PAUSED` and `ARCHIVED`: an end day never starts what a person or a plan
  paused.
- `ACTIVE` with an `endAt` that is over, while `paused_by` of the LinkedIn campaign's row is set: `changed_outside`,
  nothing sent, because the later end alone could start what somebody paused. A new end day that is itself over:
  `end_day_over`, nothing sent. (Corrected by the track, 23 December 2026.)
- So a tenant whose campaigns ran out because money came late gets them back: first the end day, then
  `set_status` `active`, both judged. Under a paused group the first of the two spends nothing.
- `setRun` is raising and last, whatever its direction. It is read back by the end day of the LinkedIn
  campaign.
- The group itself gets no end. The wire's own `setEndDay` is listed in `raising.ts` as `raises` and is not
  sent by the binding.
- The step has `name: 'setRun'` and `raises: true`, because `setRun` is no operation of `AdsWire`. Its reads
  are always those of the present run (Q41.1519, 8).

**Q41.1592 Bids.** The wire guesses: `max_clicks` gets the fields for goals other than leads, `max_conversions`
and `target_cost` those for leads. The binding sends only what gives the same three fields as creating with
that goal, compared in a test with `createAdGroup`:

| Goal | Asked | Sent |
| --- | --- | --- |
| `leads` | `max_conversions` without a limit, `target_cost` | as asked |
| `leads` | `max_clicks` without a limit | `max_conversions`: the same fields as at creation |
| any | `max_clicks` with a limit for one click | as asked: both columns are equal |
| not `leads` | `max_clicks` without a limit | as asked |
| not `leads` | `max_conversions` | `max_clicks`: the same fields as at creation |
| not `leads` | `target_cost` | refused, `bid_not_for_goal`; the plan makes a new campaign |
| null (a person's campaign) | anything but `max_clicks` with a limit | refused, `bid_not_for_goal` |

**Q41.1593 A campaign that starts today.** LinkedIn may answer `DATE_TOO_EARLY` to a create, and nothing was
made. TADS then writes `start_day` (tomorrow in UTC) into `done` and answers `again` [plan TADS, TADSS16].
`nextStep` takes as `startDay` of `create_campaign` and `create_ad_group`: `start_day` when it is there, else
the later of the plan's day and today in UTC. It is an entry, not a step: reads and creates done before it stay
done. An `endDay` before that start: `end_day_over`, nothing sent. The two objects may start on different days;
LinkedIn uses the narrower one. TADA plans tomorrow already, so this is the exception.

**Q41.1594 Pictures and ads.** One picture, one text, one headline: more of any in the plan's ad is
`one_text_only`, never dropped in silence.
- `image_start:<n>` gives the picture's id and an address with a secret in it. `keep` stores **only the id**.
  The address reaches `image_put:<n>` through `carry` and `facts.carried['image_start:<n>']` (Q41.1519): for
  this run only, never stored or logged.
- After a kill the address is gone: `nextStep` begins with `image_start:<n+1>`; at most 5, then `image_failed`.
  The started picture without bytes costs nothing.
- The picture's id is the one of `image_start`. The one that `uploadImage` reads from the address must be
  equal; else `image_failed`.
- `image_ready` has `waitWhen`: for `waiting` 5 seconds during the first 30 seconds after `image_put` (its `at`
  in `done` against `ctx.now`), then 30 seconds; null after 10 minutes. Its `expect` is true only for `ready`,
  so `failed` and the end of the wait end the change with `not_confirmed`.
- `image_ready` has `asset`, whose key holds the Page's id, because the Page owns the picture: after a change
  of the Page it is uploaded again. A picture that is known skips the three steps.
- A picture of 262,145 and one of 6,291,456 bytes go up; one byte more is `media_too_large`. A redirect as the
  answer sends nothing further: the speaker answers 302 to another host, and that host hears nothing.

**Q41.1595 The platform's own hard limit: built, checked, and not used yet.** (Q41.5; design 4.8)
`setGroupTotal` is in the wire and in the live check. `capAvailable` is absent, so false; `set_account_cap` is
never proposed; `bindingReadiness` says `hardLimit: false`; the guard may count on **nothing**. The reasons:
1. A total belongs to one group, `set_account_cap` to the account. Sharing one amount over groups needs several
   raising requests in one change, which the core forbids for good reason.
2. A total needs an end on the group. Each later end day would then need two raising requests, and one that is
   lost would stop the tenant's ads without a word.
3. The page does not say what a total below the spent amount does, nor whether the end can be moved.

So LinkedIn is protected by the guard, the end days and the watchdog, as Google and Microsoft are at the start.
When the point `group_total` is confirmed, a total per campaign can become an action of its own in the kernel:
it would free money that "twice a day" keeps back. That is work for later, after `TADL2-1`, and not part of
this track.

**Q41.1596 Drafts that are left over.** `set_status` `removed` reads the object's word first (for an ad: that
of its LinkedIn campaign). `DRAFT`: `deleteDraft`. Else `setStatus` `removed`. `notFound` counts as done in
both (`fineWhen`). Before a group is deleted `under` is read to its end; a LinkedIn campaign in it that is not
ours: `changed_outside`, nothing sent. It is used for a second object made by a lost answer (TADS Q41.1154) and
by the live check. A draft that belongs to no unfinished change and to no plan is not looked for: it cannot
serve. `deleteDraft` is built only for an object of our mirror with `ours`; an attack case asks for a person's
draft and gets nothing sent. The door's pair for `DELETE`: Q41.1586.

**Q41.1597 Results and leads.**
- **One rule per kind and account serves every LinkedIn campaign.** TADC sends two kinds, `qualified` and
  `won`, so there are at most two rules. `tieConversion` ties a LinkedIn campaign to a rule and may be
  repeated. Who sends it:
  - *A rule that is there when the LinkedIn campaign is made:* the step `tie:<rule id>` of `create_ad_group`.
    Class `invalid`, `notFound`,
    `conflict`, `permission` or `transient` counts as done (`fineWhen`), so a tie never fails `create_ad_group`; when
    the merged core asks `fineWhen` only for errors that were certainly not applied and TADS does not change it, this
    step is left out and the next line covers all: a missing tie loses a
    count, not an advertisement, and the next line repairs it.
  - *A rule that is made later:* LinkedIn itself ties up to 200 that exist. What is left (above 200, one made
    in the same minute, a tie that failed) TADC (asked) ties: once per pair of LinkedIn campaign and rule,
    before the first result of that pair, through `callWire`. So either order of merging works, and no number
    of campaigns breaks it.
  - *How `nextStep` knows the rules:* `facts.conversions`, `{ id, kind }[]`, asked of TADS: the rows of
    `ads_assets` of this account with kind `dataset` and a key that begins with `results:`, which TADC writes.
    The mirror's `conversion` rows cannot serve: TADC never writes one for LinkedIn (its Q41.1715, "What TADA
    may bid on"), because TADA and TADP act on such a row. Without the member no `tie:` step is made, and
    TADC's line covers all.
  - *Also asked:* of TADC, no new rule for a newer ad group, so its cap of 20 is never neared; of TADS,
    `tieConversion` as a fourth name of `callWire`, taken from an optional member of the binding.
- **Results** follow TADC: at most 300 in a request; a repeat is never sent after a lost answer, it ends as
  `unsure` (TADC Q41.1717). When the wire refuses every result of a batch itself, nothing is sent and each gets
  its answer. A case for `shared/cases/results/`.
- **Leads** are asked for every 10 minutes; LinkedIn's notifications and its challenge stay out. The same id at
  two times is two leads (TADI Q41.1602).
- **401 as `permission`.** `onError` answers `{ kind: 'not_the_account' }` for class `permission` of
  `listLeads`, `listLeadForms`, `createLeadForm`, `listConversions`, `createConversion`, `sendResults` and
  `tieConversion`, so none of them counts for TADS Q41.1123 ("twice within 10 minutes: `lost_access`"): it can mean that one right
  is missing. TADI then asks every 6 hours and tells the tenant (Q41.1625). `permission` of any other operation
  and every `auth` count as before. A case: ten polls in a row with 401 "lead access permission", the account
  stays `active` and a pause goes out.

**Q41.1598 Pages and managed accounts.**
1. **Names.** `accounts.discover` asks `pageNames` for the Pages it found, 50 at a time, through
   `identityNames` (Q41.1519). An answer that fails or leaves one out: the number is shown. The stored id is
   always that of `listIdentities`; a name never decides anything. The Page is claimed as a route of one tenant
   (Q41.1519, 10).
2. **Whose right it is.** `identityState` counts a row only when its `roleAssignee` is
   `urn:li:person:<ctx.accountId>`, exact text. A row of another member is skipped. A row whose `roleAssignee`
   is missing or is no person's URN: `unreadable`. The contract stays; fixtures for the three cases come first;
   the case is also added to TADM's simulated manager side.
3. **Managed accounts** are opened by TADM. Here is shown: `managerOf('linkedin').externalId` is our member's
   id; an account is found again by its marker over all pages; it opens only with a Page that is `granted` and
   proved, and after staff have added the payment method by hand; its zone is `UTC`; it is never closed by us
   (`closes: leave`); `billingId` is null. The Development level cannot create accounts, the Standard level
   can.
4. LinkedIn's two texts for advertisers (not political, no discrimination) are in TADS's terms; a test finds
   both keys in `advertising/locales/en.json`.
5. **Refused words.** `tools/checks/no-crm-code.mjs` reads `packages/*/src` and has no exception for the
   server. The binding therefore writes no vendor URN and no such word in a string: URNs exist only in the
   wire, whose `src/vendor/words.json` holds the one word it needs. The speaker lies in `test/`, which the
   check does not read.

**Q41.1599 Errors, pace and the live check.**
- *Pace.* No code of LinkedIn is a limit of one object: `perObjectRate('linkedin', …)` is null for all. 429
  with a day limit is `quota`, other 429 `rate`; without a time the door doubles its own wait. LinkedIn's day
  limits are per app and per member and not published; all managed accounts use one member.
- *Version.* 202611 ends on 2027-11-16 (staff see it through TADO); 426 (the version has ended) is `invalid`
  with the code `426`; TADS's breaker then stops what raises.
- *Live check*, `node tools/ads/live-linkedin.mjs --account <id> --page <id>`. Points; **money points in
  bold**:

| Id | What is asked | How |
| --- | --- | --- |
| **`draft_holds`** | `open_group` and then `start` are accepted. Between the two the LinkedIn campaign's `reviewReasons` (LinkedIn's `servingStatuses` without `RUNNABLE`, `src/objects.ts`) hold `STOPPED`: the draft's own state holds it, not only the start date | `--start-ahead <amount>`, below |
| **`pause_group`** | After the group is paused the reasons of its LinkedIn campaign hold `CAMPAIGN_GROUP_STATUS_HOLD`; after going on by the group alone they do not. Any other answer is `differs` | the same |
| **`budget_unit`** | A daily budget of 11.50, lowered to 10.50, reads back as 1,150 and 1,050 minor units | draft |
| **`run_whole`** | `setRun` with the old start and an end one day earlier is accepted and reads back; on the started one the same end is accepted | draft, then the same as the first |
| **`figures_unit`** | The spending of a past day equals Campaign Manager | `--spent <day>=<amount>`; needs an own account that has already spent (`TADL2-4`) |
| `pause_draft` | What a pause of a `DRAFT` group answers | draft |
| `ad_in_draft` | An active creative is accepted under a draft and is reviewed | draft |
| `image_state` | How long `PROCESSING` takes; the id in the address | draft |
| `bid_fields` | Each row of Q41.1592 that is sent | draft |
| `delete_draft` | Each of the three kinds; what becomes of the children | tidy-up |
| `tie` | A tie with a rule is accepted, also twice; the rule then lists the LinkedIn campaign | draft |
| `group_total` | A total and an end can be set, moved and lowered | `--group-total <amount>`, below |
| `page_names`, `member_row`, `lead_right` | Names; the member in a row; the text of a 401 without the right to leads | reads |
| `wire_<operation>` | The 11 unconfirmed notes of `WIRE_NOTES` and the list of `docs/HUMAN_TODO.md` 41-TADL-1 | each once |

Two entries of this platform stand on the closed list of Q41.1511:
- `--start-ahead <amount>` allows `setStatus` `active` for one group and one LinkedIn campaign made in this
  run. The amount is the daily budget, at most 20 units of the account's currency; the start, read back from
  LinkedIn just before, is at least 20 days ahead; the last day is the first day. Before `start` the tool
  prints both ids and the day by which they must be gone. At the end, also after an error or `Ctrl-C`, the
  group is paused and both are removed; the next run tidies up first. A case kills it with `SIGKILL` right
  after `start`: the ids were printed, the next run removes both; if nobody runs it, one day at that budget is
  what can be spent.
- `--group-total <amount>` allows `setGroupTotal` only on a `DRAFT` group made in this run, which the tool
  never switches on afterwards.

Starting a `COMPLETED` LinkedIn campaign again is not in the tool, because it would spend. It stays open until
the first real case, and so does a total below what is spent.

### B3. Every point of NOTES section 8, answered
| Point | Answer |
| --- | --- |
| A group only `ACTIVE` or `DRAFT`; may an active campaign sit under a draft | No: 400. Q41.1588; confirmed by `draft_holds` |
| `setEndDay` lacks the start day | `setRun`, Q41.1591 |
| `setBid` lacks the goal | Q41.1592 |
| No operation ties later campaigns to a rule (200) | `tieConversion`, Q41.1597 |
| No operation subscribes to notifications; the challenge | Polled: TADI. Out |
| No manager account: our member's id; zone `UTC`; no payment call, no cap | Q41.1598, Q41.1595 |
| `group-budget.ts` is TADL2's | Built, not used: Q41.1595 |
| No consent field for results; 401 as `permission` at leads | TADC decides; Q41.1597 with TADI Q41.1625 |
| Two texts for advertisers | TADS's terms; Q41.1598, 4 |
| TADK, TADS: twice the budget every day; days times budget is no limit | Q41.1590, 2 |
| TADS: `GuardItem.id` is the group's id; one change per campaign for end days | TADS; Q41.1590, Q41.1591 |
| TADS: the raising request is always last | Kept, with the one exception of Q41.1588 |
| TADL closing (1): a lead id is reused | TADI Q41.1602; case in Q41.1597 |
| TADL closing (3), (4): no redirects for `uploadImage`; bodies over 262,144 bytes | The door [branch tadh], `maxRequestBytes`; Q41.1594 |
| TADL closing (5): `DATE_TOO_EARLY`; the member in `identityState` | Q41.1593; Q41.1598, 2 |
| TADL: a picture's id comes from `startImageUpload`, not from the address | Q41.1594 |
| TADL: an ad in review cannot be paused; drafts cannot be `removed` | Q41.1589; Q41.1596 |
| TADH: PKCE is off; a second 401 comes back as `answered`; vendor words | TADH; the class table of the wire decides; Q41.1598, 5 |
| `maxResults` 250 | 300 in the code: Q41.1597 |
| TADA: LinkedIn from tomorrow, one ad group | Q41.1593, Q41.1590 |

### B4. KPIs only this track has
None beyond A3. KAD29 also counts, for LinkedIn, **groups that are active at LinkedIn without a counted item:
0**. Three planted faults of its own run in the KAD28 cases of this platform and must be found:
`empty_ours_costless` (a group of ours without a LinkedIn campaign has no cost), `open_with_active` (the group
is opened as setup although its LinkedIn campaign is active) and `half_start_applied` (the read-back looks at
the group only).

**KAD30, our own estimate, to be replaced by the measured number.** Per account and day; three groups with one
LinkedIn campaign each, nine ads:

| What | Requests a day |
| --- | --- |
| Figures for the watchdog, every 60 minutes, as the kernel asks from half of a limit on (8 when every 180) | 24 |
| Structure, 4 times: account, groups, LinkedIn campaigns, ads | 16 |
| Daily figures of 4 days: campaign 1, ad group 1, ad 4 (one day a request) | 6 |
| Weekly correction of 28 days: 4 + 4 + 28, by 7 | 5 |
| **Reading** | **51**, over the 34 that 5,000 accounts allow |
| Leads every 10 minutes, one page | 144 |
| One change a day with its reads, end days | 6 |

The pace is 432,000 requests a day; TADH holds a fifth back for safety, so 345,600 are left. Half of them for
reading carry about 3,400 accounts; the other half **about 1,150** accounts with lead forms and a running
campaign, because polling alone takes 144. That is just over the 1,000 that KAD30 wants and far under 5,000.
**1,150 is the default of the staff setting of Q41.1514** until TADL2S20 puts the measured number there; it
also goes to `docs/RUNBOOK.md`, and `TADL2-3` asks LinkedIn for a higher limit. Raising the interval would
break KAD10 (15 minutes), so it stays.

## What changes for people using the app
Nothing yet. No page changes, and LinkedIn stays off. Once staff have run the live check and switched it on, a
tenant can connect a LinkedIn account and choose its Page by name, and the planner can use LinkedIn. Because
the guard counts twice the budget every day, the same money carries a smaller daily budget at LinkedIn than
elsewhere: the price of never going over.

## Frozen clauses changed
None in `test/contract`. The contract file `wire.ts` is not touched.
`packages/ads-wire-linkedin/test/surface.test.ts` gets added lines; no line goes. One line changes: line 51 lists the
names the package exports and grows by `LINKEDIN_NOTES` and `linkedinAds`.

## Lines this track adds to lists another track keeps
TADS builds Q41.1519, the exception of Q41.1588 (TADSS09a), the stops read again and the mirror from
`keep().object` (TADSS16); TADR builds the shared ground. This track edits nothing in `claim.ts`, `record.ts`,
`read-back.ts` or `structure.ts`. It builds the lines below, each behind the name `linkedin` and with a case
that another platform behaves as before; what is there already is only checked:

| File | Line | Step |
| --- | --- | --- |
| `advertising/changes/{effect,apply-job}.ts` | `partial` before `open_group` is sent; `settlePartial` writes the group as `active` and its pause, also when `open_group` was sent and not recorded | S07 |
| `advertising/limits/guard-input.ts`, `changes/outside.ts` | the empty group (Q41.1590, 3); a LinkedIn campaign alone is judged with its group's item | S08 |
| `advertising/changes/pause-job.ts` | a pause refused with `invalid` is read back | S08 |
| `advertising/changes/refused.ts`, its call in `apply-job.ts` | the two codes of Q41.1590, 4: a pause instead of the cut, for every basis | S08 |
| `advertising/transport/{reach,request}.ts` and their tests | the entries of Q41.1586 | S09 |
| `test/advertising/sim/linkedin.ts`, `test/advertising/managed/sim/` | the word and schedule on `getObject`, drafts, 400 for an active one under a draft group, `COMPLETED` (S07); the empty group, a row of another member (S08) | S07, S08 |
| `packages/ads-wire-linkedin/src/` | Q41.1586, Q41.1598 | S02, S03 |

**Asked, and what happens without it.** TADS: `facts.conversions`, and `tieConversion` in `callWire`. TADC: one
rule per kind and account, and the tie before the first result of a pair. Without them ties are fewer and
results may not be counted; nothing else changes.

`docs/HUMAN_TODO.md`: `TADL2-1` (staff) run `node tools/ads/live-linkedin.mjs --account <id> --page <id>
--yes-this-account <id> --start-ahead 11 --group-total 100 --spent <day>=<amount> --send` in an account of our
own that has spent before, and commit `live.json`; `TADL2-2` (staff) at the first campaign that ends and gets a
new end day, look in Campaign Manager whether it runs again, and note it; the same for the first
campaign that is started after its first day has passed (does LinkedIn take the start); `TADL2-4` (**owner, early**, weeks
before the live check): "Run one small advertisement on LinkedIn by hand from our own company's account, for
about 10 dollars. We then compare what we read about its cost with what LinkedIn shows. Without an account that
has already spent, LinkedIn cannot be switched on."; `TADL2-3` (**owner**, with LinkedIn's access of 41-9) ask
for higher day limits for the app and for our member, naming the number of KAD30. The lines 41-TADL-1 and
41-TADL-2 stay; the first gets "run by TADL2-1".

## Out of scope
- LinkedIn's lead notifications and its challenge; audiences as a target; video, text and message ads.
- A total per campaign in the kernel (`group_total` first), and closing an account by interface (design A24).
- Asking for the right to a Page, payment methods, invoices: TADM. When an old ad is paused: TADA.
- Which results are sent and with what consent: TADC.
- Moving the wire to a new version: `docs/HOWTO.md`, "Move the LinkedIn wire to a new monthly version".

## Decisions taken by default
1. The group is opened before the LinkedIn campaign, with one written exception in the core. The other way, a
   group made active from the start, would put an active object into the account at creation.
2. A half-done start is counted in full and paused when its change ends, never left open. The core checks the
   exception, not the binding, so that no binding can declare a raise harmless. The binding adds no member to
   TADS's contract.
3. A second LinkedIn campaign in our group stops the start, also when it is a draft or paused.
4. The pause goes to the group; the LinkedIn campaign stays active under it. One that somebody paused by hand
   stays paused when the group goes on.
5. `setRun` with the whole schedule replaces the wire's `setEndDay`: one more read per end day, and the only
   form LinkedIn shows. A campaign that ended starts again through it; no new one is made.
6. Creatives are made active. Should LinkedIn refuse that under a draft (`ad_in_draft`), the repair is to make
   them paused and to switch them on before `start`.
7. LinkedIn's total is built and not used. It would be a second net; the guard may not count on it.
8. Left-over drafts are deleted only when they are a second copy or the live check's own.
9. One rule per kind and account; every LinkedIn campaign is tied to it, when it is made or before its first
   result. A tie that fails does not fail the campaign. A Page's name is only shown.
10. The upload address is lost on purpose when a run is killed.
11. A target cost for goals other than leads cannot be changed on a running campaign.
12. LinkedIn's own empty group counts as costing nothing after a complete read.
13. Polling stays at 10 minutes although it sets the number of accounts the pace carries.

## Not verified
- Whether a tie must stand before the click to count, or only before the result is sent.
- Whether `COMPLETED` hides that a LinkedIn campaign was paused before its end; whether it starts again as the
  page says.
- Nothing was sent to LinkedIn. The seven new operations are built from its pages; `confirmed` stays false.
- What LinkedIn answers to `start` when the start day of a draft that waited has passed. Any refusal is settled as a half
  start: the group is paused and the change ends `failed` with LinkedIn's code.
- What a pause of a `DRAFT` group answers; whether an active creative is taken under a draft LinkedIn campaign
  (the page calls the two independent and shows no sample).
- Whether a running LinkedIn campaign takes `runSchedule` with its old start; the page shows it for a
  `COMPLETED` one only.
- Whether the end of a group can be changed; the smallest total, and one below the spent amount.
- Whether a creative can use a picture that is still `PROCESSING`; what `DELETE` on a draft group does to
  drafts below it.
- LinkedIn's day limits per app and per member: shown only in its developer portal.
- LinkedIn's two pages disagree on the most a day can cost (150 % and 200 % of the budget); the higher is used.
- TADS, TADM, TADI and TADC are not in `main`; their names here are from specs and briefs. TADC's spec was read
  at `a3d461274`, the door at `783d0a829`, TADS's briefs at `e9f327121`, which do not name the exception yet.
- No vendor page was blocked.

## Screens for later
| Screen | What it needs |
| --- | --- |
| Choosing the Page | the name with its number; a Page without a name shows the number |
| The account's page | "a campaign of yours stands in our campaign group" (`changed_outside`), with what to do |

## Step outline
| Step | Title | Kind | Produces, proven by | Build | Review | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| TADL2S01 | [free] Cases first | test | Expected order of requests per action of Q41.1587, the two tables of Q41.1589, bid rows, attack and error cases as JSON with their reader; the owner's early line `TADL2-4` into `docs/HUMAN_TODO.md`. `pnpm test packages/server/test/advertising/platforms/linkedin` | Opus high | Opus high | – |
| TADL2S02 | [free] The wire: state, schedule, total (money) | build | `readState`, `setRun`, `setGroupTotal`; fixtures first. `pnpm test packages/ads-wire-linkedin` | Opus high | Opus high | – |
| TADL2S03 | [free] The wire: drafts, picture, tie, names, member | build | `deleteDraft` with `DELETE` in `request.ts`, `imageState`, `tieConversion`, `pageNames`, `identityState`; fixtures first. The same command | Sonnet medium | Opus high | S02 |
| TADL2S04 | [free] The speaker | build | `speaker.ts` with a local check against all fixtures, Q41.1504; the two dependency lines of A1; four planted faults. The command of S01 | Opus high | Opus high | S03 |
| TADL2S05 | Check what was merged | docs | Names in `docs/DECISIONS.md`; what TADS builds (list above) and what is asked; the speaker in TADR's frame. `--only check` | Opus high | Opus high | S04; TADM and TADR in `main` |
| TADL2S06 | Registration, `live.json`, `raising.ts`, readiness | build | Q41.1501, 1502, 1508, 1512. The command of S01 | Opus high | Opus high | S05 |
| TADL2S07 | The half-done start (money) | build | `partial` after `open_group`, `settlePartial`, the cases of Q41.1588, those of the exception against TADS's code. `pnpm test packages/server/test/advertising`, KAD2, KAD3 in full | Opus high | Opus high | S05 |
| TADL2S08 | The empty group, and what LinkedIn refuses to lower (money) | build | The lines of S08 in the list above, each with its broken form. The same | Opus high | Opus high | S07 |
| TADL2S09 | The door's entries | build | Q41.1586, "The door's entries", one attack test each. `pnpm test packages/server/test/advertising/transport` | Opus high | Opus high | S05 |
| TADL2S10 | The order of requests: making | build | `nextStep` for the four creates, pictures, ties, `start_day`. The command of S01 | Opus high | Opus high | S06, S08, S09 |
| TADL2S11 | The order of requests: starting, changing, stopping | build | `nextStep` for the rest; Q41.1588 to 1592, 1596. The same | Opus high | Opus high | S10 |
| TADL2S12 | Connected accounts, Pages, managed accounts | build | Q41.1505, 1506, 1598 with the real wire. The same; `pnpm kpi:k1 --gate` | Opus high | Opus high | S06, S08, S09 |
| TADL2S13 | Conformance run | test | KAD26, KAD28 with all plants. `node tools/kpi/ads-bindings.mjs --platform linkedin --only <KPI> --gate` | Opus high | Opus high | S11, S12 |
| TADL2S14 | Pace, errors, size, kills | test | KAD29, KAD30, KAD31, KAD43; both tables of Q41.1589 with `SIGKILL`. The same tool | Opus high | Opus high | S13 |
| TADL2S15 | Leads and results | test | Q41.1513, 1597; or the lines "waits for TADI", "waits for TADC". The command of S01 | Opus high | Opus high | S13 |
| TADL2S16 | The live check command | build | `tools/ads/live-linkedin.mjs`, Q41.1511, 1599, against the speaker only | Opus high | Opus high | S11 |
| TADL2S17 | Break it | harden | An agent that did not see the work; own attack cases; KAD27 | Opus high | Opus high | S14, S15, S16 |
| TADL2S18 | Fable review 1: isolation | review | What A4 names; the Page and member of Q41.1598; `deleteDraft`; pictures; ties; `transport/reach.ts` and `request.ts` with the entries of S09 | – | Fable high | S17 |
| TADL2S19 | Fable review 2: money | review | **First the exception of Q41.1588**; the tables of Q41.1589; `setRun` and `startAgain`; `partial` and the pause after it; the empty group; `--start-ahead`; the reviewer plants a fault. KAD28 | – | Fable high | S18 |
| TADL2S20 | Documents | docs | Q41.1518, `TADL2-1` to `-3` (`-4` stands since S01); KAD30's number as the default of the setting. `--only check` | Sonnet medium | Opus high | S19 |
| TADL2S21 | Licences and acceptance | accept | `pnpm check:licences`; all KPIs; full `pnpm verify` | Opus high | Opus high | S20 |

**Order.** S01 may run beside S02. S07 and S08, in turn, may run beside S06 and S09; S12 beside S10 and S11;
S15 beside S14 and S16. At most two agents at a time. Findings of S18 and S19 are repaired before S20, and the
repair of a money finding is read by Fable again.

**Free steps.** S01 to S04: they need only the wire, which is in `main`, and the types quoted in part A.
**Number of steps.** 21, against 8 in the design. The design counts no wire extras, no lines in TADS's files,
no speaker, no separate reviews and no step that tries to break the work.

**Covered.** Q41.1501, 1502, 1508, 1512: S06. 1503: S05 (TADR builds it). 1504: S04. 1519: S05 (it is there),
used in S06 to S12. 1505, 1506, 1598: S12. 1507: S13. 1509: S01, S17, S18. 1510, 1514, 1515, 1516, 1599 (pace,
version): S14. 1511, 1599 (live check): S16. 1513, 1597: S15. 1517: S14. 1518: S20. 1586: S02, S03, S09. 1587,
1593, 1594: S10. 1588 to 1592, 1596: S07, S08 and S11. 1595: S03, S06.

**Deploy:** no migration and no variable; nothing new runs: LinkedIn is not registered outside local
environments until `live.json` says `everPassed: true`, and `opening.linkedin` is false.
