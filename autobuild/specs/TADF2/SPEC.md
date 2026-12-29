# Spec of track TADF2: Binding: Meta

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). The session reads of
`docs/design/part-41.md` only sections 3.1, 4.8, 10.1 and, of section 11, the points 12, 15, 17 and 21 with the
two tables under "Notes for tracks". Where the design and this spec differ, this spec wins. Steps `TADF2S01` to
`TADF2S21`. No migration. Branch `claude/final-build-tadf2`.

**Needs.** `packages/ads-wire-meta` is in `main` (TADF). TADR ("Bindings: shared ground") must be in `main` for
every step that is not marked [free], and with it TADS, TADM, TADH and TADK. TADI and TADC are needed for one
step only (`TADF2S14`), in either order; TINB2 for one test of that step. Chain rules: `autobuild/CHAIN.md` with
the differences of `autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md` wins over both.

**What the track makes.** The server's core can use Meta (Facebook and Instagram): it registers the wire, says
which requests a change needs and in which order, and proves with a simulated Meta that nothing is made twice,
that no request reaches another tenant and that no limit is passed. It adds two small files to the wire package:
the payor and beneficiary that Europe asks for, and the hidden Instagram account of a Page. It sets Meta's own
spending limit on accounts we pay for, and reads it back. What all five bindings share comes from TADR
(Q41.1503), what the core must carry from TADS (Q41.1519).

It calls no platform, spends nothing, builds no screen and switches nothing on.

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

## Part B: what differs for Meta

"The wire" is `packages/ads-wire-meta` [main]. `P` is `packages/server/src/advertising/platforms/meta/`, `PT` is
`packages/server/test/advertising/platforms/meta/`. An "ad set" is Meta's ad group.

### B1. Where this platform starts

| Fact | Where | What follows |
| --- | --- | --- |
| 27 operations and 4 of the manager. Absent: keywords, reports by job, search terms, balances, `closeAccount` | `src/registry.ts` [main] | Those change kinds never reach the wire (Q41.1545) |
| The budget stands on the campaign only. `createAdGroup` with `dailyMinor` throws, `setBudget` on an ad group throws | `src/ad-group.ts`, `src/change.ts` [main] | One `set_budget` step |
| A campaign has no end of its own. Each ad set has one; `setEndDay` takes exactly one id. A campaign's `endDay` is Meta's `stop_time`, and the guard would take it for the end | `src/change.ts`, `src/notes.ts` [main] | Q41.1546 |
| Payor and beneficiary: no operation, no field; not in `ACCOUNT_FIELDS` | `src/accounts.ts`, `src/ad-group.ts` [main] | Q41.1544, Q41.1547 |
| `spend_cap` is read in the smallest unit and written as text in whole units. Without a cap `getAccount` gives `cap: null` and says nothing about spending | `src/change.ts`, `src/accounts.ts` [main] | Q41.1548 |
| `listLeadForms`, `createLeadForm`, `subscribeLeads` need the Page's token (`PAGE_TOKEN_OPERATIONS`); the wire asks for no token | `src/constants.ts`, `src/request.ts` [main] | Q41.1551 |
| One headline, one text, one picture; at most one description and one video; a video needs a picture too. With a lead form the landing address is not sent | `src/ad.ts` [main] | Q41.1550 |
| `accountOf` is null for a request that names only an object | `src/account-of.ts` [main] | Q41.1552 |
| The door refuses a request that names an **identity** (`page_id`, `instagram_user_id`) without `objects`, also when it names the account (`objects_missing`) | `transport/accounts.ts`, `checkTenant` [branch tadh] | The core passes `objects` whenever `objectIds` is not empty (Q41.1519, 1; Q41.1552) |
| For a **managed** account the door has a second look: `META_PATH` is a closed list of paths, `fields` holds plain names, and only `creative{…}` may be opened. The own sign-in of a connected account passes without it | `transport/reach.ts`, `staysInAccount` [branch tadh, 783d0a829] | Every request of the wire and of `metaAds` passes; no edit of the door (Q41.1552, 3) |
| `WireContext` says nothing about managed or connected | `src/wire.ts` [main] | `facts.account.origin` (Q41.1519) |
| 613/1487632 and 613/4841018 are limits of one object | `src/errors.ts` [main]; `perObjectRate` [plan TADSS10b] | Q41.1553 |
| 26 of 31 operations have a point no page of Meta confirms | `src/notes.ts` [main] | Q41.1557 |

### B2. Requirements

**Q41.1544 Two files in the wire package.** Fixtures first, in the form of `test/fixtures/<operation>/`, each
with page, day read and `confirmed`. Notes stand in the same file as `META_EXTRA_NOTES`, in the shape of
`WIRE_NOTES`. `src/wire.ts` and `src/registry.ts` do not change; `src/index.ts` exports the two objects and the
notes, and `test/entry.test.ts`, which holds the exact list of exports, names them.
- `src/dsa.ts`, `metaAds`:
  - `readDsaDefaults`: `effect: 'read'`, input `{}`, `GET /act_<id>` with
    `fields=default_dsa_payor,default_dsa_beneficiary`. Output `{ payor: string | null, beneficiary: string |
    null }`; absent and empty read as null.
  - `setDsaDefaults`: `effect: 'change'`, input `{ payor, beneficiary }`, `POST /act_<id>` with
    `default_dsa_payor` and `default_dsa_beneficiary`, **always both**. Empty, only spaces, over 512 characters,
    or with a control character: `TypeError`. Two empty texts would delete both at Meta, so they can never be
    sent. Proof: `success`.
  - Confirmed on Meta's page of the ad account (read 22 December 2026): both fields can be read and set, and
    "The API does not allow only one of them to exist". The answer to the change stands on no page: `confirmed:
    false`.
- `src/instagram.ts`, `metaInstagram`: `readPageInstagram { pageId }` and `createPageInstagram { pageId }`
  (`GET` and `POST /<page>/page_backed_instagram_accounts`; the second returns the one that exists, so a repeat
  makes no second), and `createAdOnInstagram`: the input of `createAd` and `instagramUserId`. Its request is
  that of `createAd` with `instagram_user_id` beside `page_id`. All `confirmed: false`: the page names no kind
  of token.
- `accountOf` answers the account for the two of `metaAds` and `createAdOnInstagram`, and null for the two that
  name a Page. A test proves it for each; `src/account-of.ts` is not changed.

**Q41.1545 The order of requests.** `P/steps.ts` exports `nextStep`. It uses `defaultStep` (TADS) where the
table says so and adds only what is different. It defines no member of the contract: what goes beyond TADS's
Q41.1103 is Q41.1519's.

| Change | Step keys, in order | Operation | `after` | Raising? |
| --- | --- | --- | --- | --- |
| `create_campaign` | `defaultStep`: finds what is missing, then `create_campaign` | `findTargets`, `createCampaign` | repeat; marker | no, always paused |
| `create_ad_group` | `dsa_read:<n>`, `dsa_set`, `dsa_check` (Q41.1547), then as `defaultStep`: finds, `create_ad_group` | `readDsaDefaults`, `setDsaDefaults`, `readDsaDefaults`, `findTargets`, `createAdGroup` | repeat, repeat, repeat, repeat, marker | no |
| `create_ad` | `defaultStep`: `upload_image`, `upload_video`, `video_state`, `create_ad`; the wait and the second upload of Q41.1550 | `uploadImage`, `uploadVideo`, `videoState`, `createAd` | repeat; repeat; repeat; marker | no |
| `create_lead_form` | the steps of TADI's Q41.1611, with `pageId` | `createLeadForm` | TADI's read-back with `listLeadForms` | no |
| `set_status` `active` of a campaign | `defaultStep` with `checksBeforeStart`: `check_end_days`, `check_cap` (managed only), then `set_status` | `listObjects`, `getAccount`, `setStatus` | repeat, repeat, value | **the last** |
| `set_status` `active` of an ad set or ad | `set_status` | `setStatus` | value | **the last** |
| `set_status` `paused`, `removed` | `set_status` | `setStatus` | repeat; value | no |
| `set_budget` | `set_budget` | `setBudget` | value | **the last** |
| `set_end_day` | `end_day:<our id of the ad set>`, one per ad set that is not removed | `setEndDay` | value | **each**; the last ends it |
| `set_bid` | `bid:<our id of the ad set>`, or `set_bid` on the campaign when the cap goes (Q41.1549) | `setBid` | repeat: no read shows a bid | no |
| `set_account_cap` | `cap_before`, `cap`, `cap_after`, `cap_again`, `cap_check` (Q41.1548) | `getAccount`, `setAccountCap`, `getAccount`, `setAccountCap`, `getAccount` | repeat, value, repeat, value, repeat | `cap`; `cap_again` only lowers it |
| `create_keywords`, `add_negative_keywords` | refused, `keywords_not_supported`, nothing sent | – | – | – |

- `setEndDay` and `setBudget` count as raising also when they lower: `raising.ts` judges the operation. The
  kernel's guard judges the amount.
- A refusal of our own is `refuse(code)` (Q41.1519, 4); its error passes `onError` like Meta's own.
- Each step with an extra carries its `name`, as in `raising.ts`, and a changing one `raises`: `dsa_set`
  `raises: false`. The steps of `set_account_cap` say `raises: false` too (Q41.1519, 4).
- `P/raising.ts` for the extras: `readDsaDefaults` `read`; `setDsaDefaults` `setup` (two names, no money);
  `readPageInstagram` `read`; `createPageInstagram`, `createAdOnInstagram` `setup`. `subscribeLeads` and
  `sendResults` are `setup`; `setAccountCap` is `raises`, with the exception of Q41.1508, 2.
- An operation of `metaInstagram` is in `raising.ts` and is never returned by `nextStep` (a test): see B2,
  Q41.1550, last point.

**Q41.1546 The end day is per ad set.**
1. `set_end_day` sends one request for each ad set of the campaign that is not `removed`, each with one id,
   keyed by **our id of the ad set**, never by a position. It is finished when every ad set that is not removed
   **now** has its entry; until then it is in flight. Case: three ad sets A, B, C; A is done and archived
   between two runs: B and C still get theirs. No ad set at all: `no_ad_group`.
2. No read follows. Each answer's `success` is the proof and is recorded on that ad set's row; a lost answer is
   cleared up by `getObject` of that ad set.
3. **What the guard is told.** The wire gives Meta's `stop_time` as a campaign's `endDay` (`src/objects.ts`
   [main]), which proves nothing. TADS builds the campaign's end day from its ad sets that are not removed:
   **the latest; null when one has none**; without any ad set the day our own create stored (TADS, asked:
   TADSS13, and the same day in `changes/outside.ts` and `facts.campaignRow.endDay`). S05 looks whether `main`
   has it; if not, the track stops and reports. A case with the real wire: `stop_time` right, one ad set without
   an end: the guard gets `endDay: null`.
4. Before **every** start of a campaign, `check_end_days` (from `checksBeforeStart`, read in the same run) reads
   its ad sets: each that is not removed has an end day, none later than `facts.campaignRow.endDay`, and there
   is no further page (a campaign of ours has at most 20). Else `failed`, `not_confirmed`. That day null:
   `end_day_unknown`, nothing sent.
5. A **new ad set in a campaign that exists** gets the earliest end day of its ad sets in the mirror, or the
   change's own when that is earlier or there is no ad set. None known: `end_day_unknown`. So it cannot outlive
   the money.
6. An ad set without an end that a person added to a campaign of ours makes the guard's end day null and stops a
   start. Staff see its id. `end-days.ts` treats a null end day as due, and `set_end_day` gives this ad set its
   end like all others (point 1).

**Q41.1547 Payor and beneficiary.** Meta refuses an ad set shown in the European places without both names
(100/3858079, 100/3858081; on the ad 3858152).
1. **When.** `P/countries.ts` holds `EUROPE` = AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT
   RO SK SI ES SE AX GF GP MF MQ RE YT, and `NEAR_EUROPE` = countries with land within 80 km of one of them: AD
   AI AL BA BR BY CH DM GB GG GI IM JE KM KN LC LI MA MC MD ME MK MS NO RS RU SM SR SX TN TR UA VA XK AG BL BQ
   DZ. The steps run when a place of the campaign (`facts.campaign.targeting.places[].country`) is in `EUROPE`,
   or is a **radius** place in `NEAR_EUROPE`: a circle of 80 km around Basel shows ads in France and Germany.
   Else none is sent.
2. **Managed.** Payor = `facts.advertiser.payerName`, our company's legal name; beneficiary =
   `facts.advertiser.legalName`, from TADM's `advertiserDetails(db)`. Missing or different: `dsa_set`. Same: no
   change. `dsa_set` leaves only when the last `dsa_read` is under 60 seconds old by `ctx.now`; else it is read
   again (`dsa_read:2` and on), so that names a person wrote meanwhile are not overwritten.
3. **Connected.** Both stand there: nothing is changed, whatever they say. Both missing: both become the
   tenant's legal name, from what the tenant or staff saved, else its default legal entity (`defaultEntity`,
   `packages/records/src/store/entities.ts` [main]); never from Stripe. Exactly one stands: `dsa_unclear`,
   nothing sent.
4. **Read back.** `dsa_check` expects both names as sent, compared after trimming. Else `not_confirmed`, and no
   ad set is made. The ad set comes only after it.
5. **No name known**, or longer than 512 characters: `dsa_name_missing` or `dsa_name_too_long`, before anything
   is changed. Connected, or the customer's name: need `legal_name` for the tenant. Our own name:
   `our_name_missing`, for staff. It is never a guess: no display name, no workspace name, no domain. A missing
   name makes the change wait, not fail (Q41.1553, 4).
6. The journal keeps `{ state: 'same' | 'missing' | 'other' | 'half' }` and no name.
7. Our company's legal name is `ourLegalName` of TADM's staff settings (TADM, asked: TADMS06a), null until staff
   set it. Until then `bindingReadiness('meta')`, which reads this setting, holds `our_name_missing` in
   `openPoints`.

**Q41.1548 The account's own limit (`spend_cap`).** `capAvailable` answers true; TADS asks it for managed
accounts only (Q41.1164), and in a connected account `nextStep` refuses `set_account_cap` with `not_ours`.
1. **First cap** (`cap_before` reads `cap: null`): `spentMinor` = `facts.account.spentMinor`, our own figures.
   Null: `spent_unknown`, nothing sent. A null from `getAccount` is never taken as 0.
2. **Later caps:** `spentMinor` is the one `cap_before` read in this same change.
3. **After each cap** `cap_after` reads the account. No cap there, or one that is higher than asked or lower by
   more than one whole unit: `not_confirmed`. "Asked" is the amount, or Meta's smallest unit when the amount is
   0: the wire then writes `0.01` (1 without decimals), because 0 would mean no cap. If `spentMinor` is now
   lower than the one used, Meta started counting anew: `cap_again` sets the cap from the new number (this
   lowers it), and `cap_check` reads once more. Still lower, or unclear: `cap_unclear`. There is no third try in
   this change. A lost answer to `cap` or `cap_again` is cleared up by `readBack`: `getAccount`, whose `expect`
   wants the cap just asked for, by the same measure.
4. Never is more asked for than the spent amount just read plus the change's `moreMinor`. The journal keeps the
   two amounts of each read, no other text.
5. Every `set_account_cap` that ends `failed` raises the alarm `cap_failed`. A failed cap never raises a budget
   and never stops a pause. A cap below what is spent, an account on prepaid funds and the daily limit
   (17/1885172, class `quota`) are cases.
6. **At most 10 changes a day** at Meta. TADS asks once a day and once with a launch, one change sends at most
   two: at most four. A test counts them over 30 days with money arriving daily.
7. **Only the newest counts.** `changes/claim.ts` claims only the newest open `set_account_cap` of an account. A
   new one cancels the older ones that were not sent; one that is older than 24 hours is cancelled. One in
   `sending` or `unknown` is never cancelled; the new one waits for it.
8. **No managed campaign starts without a cap.** At Meta only (`platform === 'meta'` in both files; a case shows
   that a waiting cap at Google or Microsoft holds no start). `plans/launch.ts` proposes one with the launch
   when none was applied yet. `changes/order.ts` lets a `set_status` `active` wait (`parent`) while one is open,
   and after the account's **first** cap until 15 minutes have passed: the wire's note says that a cap works
   only then. Later caps need no wait; the guard holds those minutes. TADS may have these already; else this
   track adds them.
9. `check_cap` (from `checksBeforeStart`, at every start) expects a cap, and that cap less spent is not above
   the account's share of the funds left by 5 % or more: below that, TADS does not renew (Q41.1164). The binding
   does not compute the share. It stands in `facts.account.shareLeftMinor` (Q41.1519; TADSS13 computes it,
   TADSS16 fills the fact). Null in a managed account: `not_confirmed`, no start.
10. **Monthly reset.** An account can be set by hand to start its count anew on the 1st, and the cap then allows
    the spent amount once more. We never switch that on; the runbook has staff look when an account is made. No
    table stores the cap, so at Meta the daily job (`plans/end-days.ts`) reads `getAccount` of a managed account
    before it compares: such an account gets a lower cap within a day. A case: spent falls to 0 on the 1st.

**Q41.1549 Amounts whose unit no page confirms.** The ids stand in `live.json`. A money point that is open or
`differs`, or was confirmed for another API version, also holds every raise in accounts that run (Q41.1502):

| Id | The point | In `money`? | Until it is confirmed |
| --- | --- | --- | --- |
| `cap_unit` | `spend_cap` and `amount_spent` are read in the smallest unit | yes | not registered outside a local environment |
| `cap_restart` | after the first cap the account counts on or anew, and in both cases Q41.1548 leaves exactly `moreMinor` to spend | yes | same |
| `cap_smallest` | the smallest cap Meta takes is not above one day's smallest budget (5.00 US dollars) | yes | same |
| `cap_text` | a cap written as text (`"23.50"`) is taken | yes | same |
| `budget_unit` | a budget reads back in the unit it was set in, and Meta's own page shows the same amount | yes | same |
| `bid_unit` | `bid_amount` counts one click or result, or 1,000 impressions | **no**: it shows only in a running ad and costs money | every bid with an amount is refused, `bid_not_confirmed` |

So Meta can go live with the bid "lowest cost without a cap" (`max_clicks`, `max_conversions` without
`maxClickMinor`), and no amount of unknown meaning is ever sent. A change that only takes a cap away (`setBid`
on the campaign, no amount) is allowed. Putting a cap back on a campaign without one is refused with
`bid_no_way_back`: Meta wants the amounts of all ad sets in one request. `nextStep` takes the points as an
argument with the file as default, so that tests cover both states. A refused bid pauses nothing: `isLowering`
never names a bid (Q41.1519, 4), and a case shows it for a lower one.

**How `bid_unit` is ever answered.** Staff run one ad with a bid amount by hand in Meta's own Ads Manager and
write the answer with `node tools/ads/live-meta.mjs --record bid_unit=confirmed` (or `=differs`), which sends
nothing and changes only that point and its day (TADF2-2). `confirmed` means one click or result. Then the file
is committed. Until then every bid with an amount stays refused, for good if nobody asks for it.

**Q41.1550 Texts, pictures, videos, lead ads.**
1. One ad per variant is TADA's and TADX's work. A `PlanAd` with two headlines, texts, descriptions or pictures
   ends with `one_text_per_ad`, before an upload; nothing is chosen or dropped for the plan.
2. A picture goes as bytes. Over 4,718,000 bytes (the whole request may have 6,291,456 and base64 adds a third):
   `media_too_large`, nothing sent. Other than JPEG or PNG: `media_type`.
3. A video goes by link and needs its still picture. The link lives one hour (TADS Q41.1105). `video_state` has
   `waitWhen`: 60 seconds while Meta says `running`. From **3 hours** after the upload (`StepDone.at` against
   `ctx.now`) it answers null, and `expect` then refuses `running`: the change ends `failed`, `not_confirmed`.
   `failed` from Meta: uploaded once more (`upload_video:2`, a fresh link, then `video_state:2`), then
   `video_refused`.
4. A lead ad carries no landing address; only the name holds the marker. The mirror's `finalUrl` of such an ad
   reads `https://fb.me/` and is no change by somebody else. The origin of a lead comes from its `adId`.
5. `businessName` is not sent: people see the Page's name. `sales` runs as `visits`. Both stand in the change's
   note for staff.
6. **Instagram.** The creative of `createAd` has no member for an Instagram account, and `CreateAdInput` has
   none either. The binding sends none and makes no hidden account: making one changes the customer's Page, and
   no page of Meta says that it is needed. The live point `instagram` asks an ad without it and one with it.
   Only if Meta refuses the first, or leaves Instagram out, a small later step lets `nextStep` use
   `metaInstagram`; its operations and speaker are then there.

**Q41.1551 Pages and managed accounts.**
1. **Token.** Every step or call of an operation in `PAGE_TOKEN_OPERATIONS`, and `listLeads`, carries `pageId =
   ctx.identityId`, and the Page stands in `objectIds`. `P/pages.ts` holds that list, built from the wire's
   constant, for TADI's calls too. An operation of the list without `pageId` is refused, `page_missing`.
2. The speaker answers a Page operation that comes without its Page's token (`asPage`, Q41.1503), or with
   another Page's, as Meta does: 190 or 200.
3. **Access is TADM's** (Q41.1230 to Q41.1234): `requestIdentity`, `identityState`, proof. Here they run with
   the real wire: 3944 is read as "we have it already" and `identityState` is asked, not the owner;
   `list_truncated` says nothing, so nobody is asked again and no access counts as lost.
4. `list_truncated` comes when we hold more than 100 Pages. The wire's answer is `listIdentities`, but `GET
   /me/accounts` has no row in `MANAGER_CALLS` and the tenants' door refuses it. It is not opened now: only 5
   accounts can be made by interface. TADM then leaves a Page it cannot find as "not granted", which is safe.
   `docs/HUMAN_TODO.md` TADF2-7 names 80 Pages as the moment to build a paged read of `client_pages`.
5. **Right of our own user.** Meta's guide gives our system user a task at each new account and Page
   (`assigned_users`); no operation does it. Decided: **staff do it by hand**, once per account and Page. For
   the account TADM waits for `usable` and opens the staff task `not_usable` after 5 days; the runbook tells
   staff to do it when an account is `made`. For a Page, 10 and 200 to 299 are answered by `onError` (Q41.1553,
   4): no step toward `lost_access`; the door's `not_sent` `no_account` ends the change with TADS's alarm. An
   operation is built only if live point `assigned_access` shows that every account needs it; it wants the id of
   our system user, a row in `MANAGER_CALLS` and a review of its own.
6. **Managed creation**, with TADM's machine and the real wire: 5 accounts, the sixth 3979 (`quota`):
   `open_by_hand`, asked again after 24 hours; 3980 (`permission`): task `manager_access` and an alarm, no other
   account is tried until staff answer; an answer lost: `findAccounts` over all pages by the marker; an account
   not listed at once. An account is **never** removed from our business: no wire operation can, and
   `raising.ts` names none.
7. `ManagedExtras` for Meta: none is registered. None of its members exists at Meta.

**Q41.1552 Which ids a request names.** An ad, and an ad set for leads or calls, name the Page beside the
account. The core gives the door every id of `objectIds` (Q41.1519, 1), so `namesAlways` stays false and one
forgotten id means that nothing is sent. A test leaves out each in turn.
1. `objectIds` holds: the Page (`createAd`, `createAdGroup` for `leads` and `calls`, all Page operations); the
   Page **and** the form (`listLeads`); the campaign (`createAdGroup`, lists under it); the ad set, picture,
   video and lead form (`createAd`); the object itself (status, budget, end day, bid, `getObject`,
   `videoState`); the dataset (`sendResults`). Empty for `createCampaign`, the account's own requests and
   `findTargets`.
2. Datasets become known with `noteAsset` kind `dataset`, only from an answer of `listConversions` or
   `createConversion` for that account; TADC calls it. Leads are not made known: `getLead` is not used (TADI
   Q41.1632). `P` exports no way to note one.
3. **`fields` and paths.** Checked on 23 December 2026 against 783d0a829: each account operation of the wire,
   with every `build` fixture, and the two of `metaAds` pass `META_PATH` and the rules for `fields`.
   `listAccounts` and `listIdentities` go through discovery, the four of the manager through `MANAGER_CALLS`. So
   **no entry is added to the door**; S05 runs the same over the merged code. The path
   `page_backed_instagram_accounts` is not in the list and stays out: only the live check sends it, and that
   does not pass the door. Whoever gives it to `nextStep` adds the entry with its attack test and a Fable
   review. The door does not look at the `fields` of a connected account, and a list there could show an
   agency's other clients. So `PT/fields.json` stays as the second net for both: the exact `fields` of each
   operation and extra; one test builds every operation with every fixture and compares, one reads the package's
   sources for the word `fields` elsewhere, one gives hostile texts in every input. Part of Fable review 1.
4. `sameId` is not set: Meta's ids are equal text.

**Q41.1553 Limits of one object, waits, and codes a person must settle.**
1. `perObjectRate('meta', code)` holds `613/1487632` (one hour) and `613/4841018` (30 seconds). Cases: the
   budget of campaign A is changed a fifth time within an hour; at once a pause of A, a lower budget of B and
   the watchdog's pause of the account still leave. The same with `cap_again` 5 seconds after `cap`: it waits 30
   seconds and goes on. This track adds a code to that list only if it is missing.
2. One object is changed once in 30 seconds. The kernel's edit rule (`gapSeconds: 30`, 4 budgets in 60 minutes)
   holds the plan back; Meta's code is the second net.
3. 80004 has no time of its own: the header `x-business-use-case-usage` gives it, else the door's default. It
   holds the account, pauses too, because Meta would refuse them as well; the end days and the cap still end the
   spending.
4. `P/errors.ts` holds `onError` (Q41.1519); it is asked for `invalid`, `permission`, `policy` and `notFound`
   only. It compares the number after `100/` or alone. Each row is `{ kind: 'person', who, need, then, holds:
   'change' }`; every other error: null. `refuse(…)` passes it too (Q41.1519, 7), so a refusal of our own can
   wait. `wait`: tried again when the need ends, else once in 24 hours, and the campaign's start waits with it.
   `fail`: staff or the next plan version set the change back.

| Code | `who` | `need` | `then` |
| --- | --- | --- | --- |
| `dsa_name_missing` | `tenant` | `legal_name` | `wait` |
| `our_name_missing` | `staff` | `our_name` | `wait` |
| `dsa_name_too_long`, `dsa_unclear`, 3858079, 3858081, 3858152 | `tenant` | `legal_name` | `fail` |
| 3858634, 3858636 | managed `staff`, connected `tenant` | `verify_advertiser` | `fail` |
| 10, 200 to 299, on every operation of `P/pages.ts`, `listLeads` included; in a managed account also on `createAd` and `createAdGroup` | managed `staff`, connected `tenant` | `page_access` | `wait` (for a read it means nothing) |

5. Every row of the wire's error table (`src/errors.ts`) goes through the run once with the state it leaves
   behind.

**Q41.1554 Restricted categories, and countries that verify by hand.**
1. `housing`, `employment` and `credit` go to `createCampaign` **and** to every `createAdGroup`: the wire sees
   none on an ad set and would forbid nothing. The categories come from `facts.campaign`. Left out in a planted
   fault, the run finds it. `political` never leaves (`checkPlan`; the wire throws).
2. SG, TW, TH, AU, MY, BR: Meta verifies the persons by hand and may refuse the ad set with 3858634 or 3858636.
   We do not refuse such a plan beforehand, because in most of these countries only some advertisers are asked.
   The campaign exists and stays paused, `set_status` ends as `nothing_to_show`, nothing is spent. Staff open
   TADM's task `verification` (`tasks.add`) with Meta's link and enter the verified persons as defaults in the
   account's settings; then they set the change back. The wire sends no `regional_regulation_identities`.

**Q41.1555 Figures.** `figureDays` 30.
1. Money is counted at level `account`: it holds archived and deleted objects, lower levels lose deleted ones.
   The core reads it beside `campaign` (TADSS22b, "wherever the wire offers it"); a case deletes a campaign by
   hand with 40.00 spent, and the guard still counts them.
2. `100/1487534` halves the days, down to one; then `too_large`. 2/1504038 is `transient`. 100/1504018, a read
   that took Meta too long, halves too: a code added to TADS's list.
3. A day is final after 28 days. A correction of 27 days ago is taken in; none is asked for later. A missing row
   is no proof of 0: the core's rule for complete reads decides (TADS Q41.1171).
4. A start day more than 37 months ago is never asked for (3018).

**Q41.1556 Leads and results, and the inbox.** The code of the bell is TADI's (`/api/advertising/hooks/meta`,
app of `OAUTH_META_ADS_ID`). TINB2's inbox has `/api/inbox/hooks/meta` and the app of `META_APP_ID` [branch
tinb2].
1. `subscribeLeads` through `callWire` with `pageId`: conformance as in Q41.1551. It names only `leadgen`.
   Meta's page (read 22 December 2026) lists the fields **per app** (`GET /<page>/subscribed_apps` gives each
   app its own `subscribed_fields`), so our app cannot take the inbox's messages away. Whether a second `POST`
   of the *same* app replaces its fields is said nowhere.
2. **One app for both** (`OAUTH_META_ADS_ID` equals `META_APP_ID`): an app has one address for `page`. If it is
   the inbox's, leads arrive there and are dropped; polling every 5 minutes still brings them. If it is ours,
   customers' messages would be lost to the inbox. So with equal ids the binding registers the wire **without**
   `subscribeLeads`, TADI polls, and `openPoints` holds `one_app_for_both`. `docs/HUMAN_TODO.md` TADF2-3 asks
   for two apps.
3. Tests with real bodies: a signed `leadgen` body at TINB2's route answers 200, stages nothing and writes
   nothing; a signed `messaging` body at TADI's route answers 200 and rings no bell; a body with both kinds
   gives each route only its own; each route refuses the other app's signature.
4. **Any order of merging.** TINB2, TADI or both not in `main`: the test of that route prints `inbox: waits for
   TINB2` or `leads: waits for TADI` and passes; the rest runs. `HOOKED` of TADI names `meta` already; nothing
   is added there.
5. A managed Page gives us only `ADVERTISE` and `ANALYZE`; Meta's reference wants `CREATE_CONTENT`, `MANAGE` or
   `MODERATE` for the subscription, its guide on leads `ADVERTISE`. Refused: polling goes on, no alarm for the
   tenant.
6. Results: 250 in one request; the click id as `fb.1.<ms>.<fbclid>` from TADC; a repeat with the same key
   counts once within 48 hours, and TADC sends again within 40 (Q41.1513); when every result is refused nothing
   is sent.

**Q41.1557 The live check.** `node tools/ads/live-meta.mjs`. `P/live.json` has the money points of Q41.1549 and
these, with the number of TADF-1: `ad_switches` (5), `destination_spec` (6), `music` (7), `blank_description`
(8), `city_no_radius` (9), `page_token_ads` (10), `figure_filters` (11), `figure_value` (12), `stop_time` (13),
`page_lists` (14), `test_lead` (15), `form_status` (16), `page_tasks` (17), `lead_dataset` (18),
`assigned_access` (19), `page_again` (20); and new: `operations` (every operation with `confirmed: false`
answered in the form of its fixture), `dsa_defaults`, `instagram`, `subscribe_right`, `subscribe_repeat`,
`repeat_key`, `result_repeat`, `bid_unit`.
- **The cap needs a flag:** `--cap <amount>`, in the account's currency, at most 100.00. Only then may
  `setAccountCap` leave, and only for more than is spent. Nothing spends by it: without a cap an account has no
  limit at all. No operation takes a cap away; the tool prints how staff do it by hand.
- `cap_restart` is a money point and needs an account of our own company that **has already spent** and never
  had a limit; with another one the tool says so and leaves it open. Without it Meta cannot go live: the owner
  is told early (TADF2-8).
- `cap_unit` and `budget_unit`: reading back proves only that we read as we wrote. So staff type what Meta's own
  page shows (`--seen-spent`, `--seen-budget`), and the tool compares.
- `page_again` asks for `--page`, a Page of our own company; a customer's Page is never asked. `bid_unit` is
  printed as "costs money, not part of this check" and stays `open`; only `--record` writes it (Q41.1549).
- `dsa_defaults` notes the two names first and puts them back afterwards; when both were empty it leaves our own
  company's name and prints it. A lead form cannot be deleted, so `--only form_status` is asked for by name.
- A repeat after a wrong answer uses a new `requestId` only after `findByMarker` found nothing.

**The two-tier route is not built.** `packages/ads-wire-meta/src/two-tier.ts` of the design (a child business
per customer) needs an approval that only a Meta representative gives and a credit line. Without them no call
can be tried, not even by a live check; it changes TADM's states (a child business, a sign-in of the customer,
our credit shared) and moves credit. Untested code for credit is worse than none. **What starts it:** Meta
grants the route in writing and names the credit line (`docs/HUMAN_TODO.md` TADF2-4). Then it is a track of its
own with a spec, after TADM. Until then route A with 5 accounts, and accounts made by hand (TADM Q41.1226).

### B3. Every point of NOTES section 8, answered

| Point | Requirement, or who does it |
| --- | --- |
| TADF: pictures as bytes, video by link; the larger body | Q41.1550; the body: TADH |
| TADF: `PAGE_TOKEN_OPERATIONS`; TADH: they go through `sendWireAsPage` | Q41.1551 |
| TADF: `spend_cap`, 0 means none, `amount_spent` may restart | Q41.1548 |
| TADF: `setEndDay` one ad set, `listLeads` one form per call | Q41.1546; forms: TADI |
| TADF: one headline, one text, one ad per variant | Q41.1550; the variants: TADA, TADX |
| TADF: `sales` as traffic; `removed` is archived | Q41.1550; figures of archived ones: Q41.1555 |
| TADF: `UNFOUND`, no trade field, `billingId` | In the wire; TADM Q41.1203 |
| TADF: `accountOf` null for `/search`, `/me`, Pages, forms, leads, datasets | Q41.1552; `owned`: TADS |
| TADF closing (1): the first cap from TADS's figures | Q41.1548, 1 |
| TADF closing (2): the open question's label `Message` | TADI |
| TADF closing (3): a bare `fbclid` gets the time of the result | TADC gives `landed_at` (TADI Q41.1603) |
| TADF closing (4): no secret name for a Page's token | TADH `sendWireAsPage`; Q41.1551 |
| TADF closing (5): both European names before the first ad set | Q41.1544, Q41.1547 |
| TADF closing: 26 of 31 not confirmed; no managed money before TADF-1 | Q41.1502, Q41.1549, Q41.1557; `opening.meta` is false (TADM) |
| TADF, `notes.ts`: 100/33 is no proof of absence | TADS keeps the object; case in Q41.1553, 5: `getAccount` decides about rights |
| TADH: 613/1487632 and 613/4841018 | Q41.1553; `perObjectRate`: TADSS10b |
| TADH review of TADHS12: `fields` is not looked at | TADH's `reach.ts` for managed accounts; Q41.1552, 3 |
| TADH: a second 401 is `answered`; PKCE off | The door; one case in Q41.1553, 5 |
| TADH: `owned` knows Pages, forms, leads, datasets | Q41.1552, 2 |
| TADK: `set_end_day` is one change per campaign, looped | Q41.1545, Q41.1546 |
| TADK: Meta starts the rest of the week anew at a budget change; 7.25 times with an end day | `@erp/ads` (`itemAfter`, `worstCase`), with the end day of Q41.1546, 3 (TADS); KAD28 runs it with the real wire |
| TADK: `checkPlan` agrees with the wire's refusals; `sales` warns | KAD26 case: a plan that `checkPlan` passes is refused by no `build`, but for the codes of Q41.1547 to Q41.1550 |
| TADS: `nextStep`, `checksBeforeStart`, `capAvailable`, `figureDays` | Q41.1545, Q41.1546, Q41.1548, Q41.1552, Q41.1555; `joins`, `sameId`, `namesAlways`, `prepare` not used |
| TADS: `callWire` and `noteAsset` | Q41.1552, Q41.1556 |
| TADS: "too much data" `100/1487534` | Q41.1555 |
| TADM: requests for a Page, proof, `requestIdentity` stays with the manager's door | TADM; Q41.1551 runs it |
| TADM: `opening` false until staff set it | TADM; no step sets it |
| TADI: `getLead` is not used; bells; proof of the Page by time | TADI; Q41.1552, 2; Q41.1556 |
| TADI: whichever of TADI and TADM merges second connects the proof | They; not this track |
| TADP: at most 20 % in 48 hours, once a day per campaign | TADP; stays below Meta's 4 an hour |
| TADA: plans start as search at Google and Microsoft only, until staff name photos | TADA; nothing here depends on it |
| Design 11, point 12: 5 accounts by interface | Q41.1551, 6 |

### B4. KPIs only this track has

| KPI | Target | How it is measured |
| --- | --- | --- |
| Planted faults of Meta in KAD26, KAD27 and KAD28 | each found: `one_ad_set_ends` (only the first ad set gets the end day), `end_day_by_position`, `stop_time_believed`, `old_cap_sent`, `cap_not_read_back`, `cap_null_as_zero`, `dsa_swapped`, `dsa_of_other_tenant`, `page_token_missing`, `wrong_page_token`, `category_left_out`, `object_rate_holds_account` | `node tools/kpi/ads-bindings.mjs --platform meta --plant all --gate` |

**Numbers for KAD30** (this writer's **estimate**, no measurement), requests of one account and day:

| Work | Requests |
| --- | --- |
| Watchdog, 8 to 24 looks, two levels each | 16 to 48 |
| Daily figures (4 levels) and the weekly correction | 5 |
| Structure, 4 times: account, campaigns, ad sets, ads | 16 |
| One change with its fresh reads | 4 |
| The cap with its reads, end days, the checks before a start | 6 |
| **Sum** | **47 to 79**, below the 138 allowed at 5,000 accounts |
| Beside it, in the half kept for leads: one form by the Page's token (each call costs 2) | 576 when polled every 5 minutes, 56 when bells ring |

20 requests a second are 1,728,000 a day; without TADH's fifth for `safety`, and half of the rest kept,
691,200. The accounts alone: 8,700 to 14,700 tenants. **Lead forms without bells: about 1,200 tenants with
a running form.** So bells matter for size as well as for speed: the number goes to `docs/RUNBOOK.md`, and
TADF2-3 says why. KAD30 measures both states; its gate is the shared one.

## What changes for people using the app

Nothing on the day of the merge: the keys are off, `everPassed` is false, and no request leaves. Later, for a
tenant with the key `advertising.meta`:
- In an account of its own that shows ads in the European Union, we fill in payor and beneficiary when they are
  empty, with the tenant's legal name. **People see these names on the ad at Meta.** Names that stand there are
  never changed. A tenant without a legal name is asked for it.
- In accounts we pay for, people see our company as the payor and the customer as the beneficiary.
- Staff get readiness and new needs in the list; no screen.

## Frozen clauses changed

None in `test/contract`. The additions of Q41.1519 are optional; `AdsBinding` is no frozen contract. If the
contract of `advertising.status` lists needs as a closed list, `legal_name`, `verify_advertiser` and
`page_access` are added lines, recorded in `docs/DECISIONS.md` and reviewed.

## Lines this track adds to lists another track keeps

| File | Line | Reason, and who reviews |
| --- | --- | --- |
| `packages/ads-wire-meta/src/index.ts`, `test/entry.test.ts` (TADF) | exports of `metaAds`, `metaInstagram`, `META_EXTRA_NOTES` | Q41.1544 |
| `advertising/core/facts.ts` (TADS) | where `advertiser` comes from: `advertiserDetails`, `defaultEntity`, `ourLegalName` | Q41.1547; Fable review 1 |
| `advertising/plans/{launch,end-days}.ts`, `changes/{order,claim}.ts` (TADS) | what is missing of: a cap with the first launch, the start that waits, only the newest cap, the read before the daily comparison | Q41.1548, 7, 8 and 10; Fable review 2; KAD2 and KAD3 in full |
| `advertising/sync/figures.ts` (TADS) | the code `100/1504018` beside `100/1487534` | Q41.1555 |
| `advertising/locales/en.json` | texts of `legal_name`, `verify_advertiser`, `our_name`, `page_access` | |
| `docs/HUMAN_TODO.md` | TADF2-1: run the live check of TADF-1 with the new points and `--cap`. TADF2-2: the paid check of a bid's unit, only when amounts in bids are wanted. TADF2-3: two Meta apps, one for the inbox and one for advertising; the `leadgen` address in the second. TADF2-4: tell the chain session when Meta grants the two-tier route. TADF2-5: give our system user access to each new account and Page. TADF2-6: set `ourLegalName`. TADF2-7: at 80 customers' Pages, ask for the paged list. **TADF2-8, for the owner, now:** "Before Meta can be switched on we need one advertising account of your own company at Meta in which at least a few dollars were already spent and in which nobody ever set a spending limit. If there is none, let a small ad run for a few days. We use it once for a check; the check itself spends nothing." Written into the file in S02, not at the end | B2 |

The additions of Q41.1519 and the end day are TADS's, the start calls and the test fake TADR's, `ourLegalName`
is TADM's. No line in `transport/`, in `MANAGER_CALLS`, none in TADI's `HOOKED`, no new alarm code.

## Out of scope

- Asking for a Page, its proof, creating and leaving an account, tasks: TADM. Lead forms, reading leads, the
  open route, `HOOKED`: TADI. When results are sent, to which dataset, with which consent: TADC.
- The two-tier route; giving tasks with `assigned_users`; a paged list of our business's Pages.
- Removing a cap, resetting `amount_spent` (`spend_cap_action`), naming verified persons
  (`regional_regulation_identities`), datasets for results of leads that somebody converts by hand.
- An Instagram account in the ad, before the live point `instagram` asks for it. Placements by choice.
- Bids with an amount, before `bid_unit` is confirmed. Sales campaigns with a dataset and an event.
- Moving Meta to a newer version (TADF-2 and `docs/HOWTO.md`).

## Decisions taken by default

1. Payor and beneficiary are set as defaults of the account, not on each ad set: `createAdGroup` stays as it is.
2. They are checked before every ad set with a European place and are not remembered: one read, no table, no
   migration.
3. A radius place in a neighbouring country counts as European. Two names too many do no harm; a refused ad set
   does.
4. In a connected account names that stand there are kept, also when they differ from ours.
5. Our company's name is a staff setting, not a constant in code: the repository has none today.
6. The cap is read before and after in the same change, and set at most twice; the second time only lower. A
   newer cap replaces an unsent one.
7. A managed campaign does not start without a cap. A cap that Meta refuses therefore stops new managed
   campaigns at Meta until staff look; running ones are held by the guard.
8. `bid_unit` is not a money point, because it can be answered only with money. Instead every bid with an amount
   is refused. Else Meta could never go live without spending first.
9. A video gets 3 hours and one second upload.
10. Staff give our system user its rights by hand.
11. No hidden Instagram account is made without a proven need.
12. `two-tier.ts` is not built, `docs/HUMAN_TODO.md` holds the trigger.
13. With one app for inbox and advertising the bell is off and leads are polled.
14. Plans for SG, TW, TH, AU, MY and BR are sent and may be refused; nothing is refused beforehand.
15. The smallest cap is not stored before the live check knows it. If it differs, the constant is a commit after
    the check.
16. The guard gets the latest end day of the ad sets, a new ad set the earliest: each is the safe side.
17. A missing name lets the change wait, because the need ends by itself; a wrong one fails.

## Not verified

- **By no page of Meta:** everything of Q41.1549; the answer to `POST /act_<id>` with the two names; whether an
  ad without an Instagram account is shown on Instagram; the kind of token for `page_backed_instagram_accounts`
  (https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/pages-ig-account.md, read
  22 December 2026: it asks for the role advertiser on the Page and names no kind); whether a second `POST` to
  `subscribed_apps` replaces the fields of the same app
  (https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/, read the same day).
- The reference of `object_story_spec`
  (https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative-object-story-spec)
  came back without its table. That `instagram_user_id` stands beside `page_id` comes from a search
  extract; step 2 reads the page again.
- Only planned, not merged: every name of TADS and TADM; `perObjectRate` has its brief (TADSS10b) and no code.
- `NEAR_EUROPE` was made from general knowledge of the map, not measured. Step 1 checks every country of the
  world against `EUROPE` at 80 km, islands and enclaves included.
- Meta's own limit of calls for an account (80004) against the numbers of KAD30.
- No host was blocked.

## Screens for later

| Screen | Who | What |
| --- | --- | --- |
| Advertising settings, legal name for ads in Europe | tenant | why it is asked, that people see it at Meta, a link to the legal entity |
| Staff settings of managed accounts | staff | `ourLegalName` beside `ourAddress` |

## Step outline

`T` is `pnpm test packages/server/test/advertising/platforms/meta`. `B` is `node tools/kpi/ads-bindings.mjs
--platform meta`. Every step also runs the three `verify --only` commands of A4.

| Step | Title | Kind | Produces, proven by | Build | Review | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| TADF2S01 | [free] Cases first | test | `PT/cases/*.json`: the order of requests for each row of Q41.1545, attack cases for 31 operations and 5 extras, error cases, `fields.json`, `countries.json` with every country of the world, checked on the map; a test that reads and counts them | Opus high | Opus high | – |
| TADF2S02 | [free] Wire extras, fixtures first | build | `src/dsa.ts`, `src/instagram.ts`, `test/entry.test.ts`, fixtures, notes, `accountOf` cases (Q41.1544); the `fields` tests of Q41.1552; TADF2-8 in `docs/HUMAN_TODO.md`. `pnpm test packages/ads-wire-meta` | Sonnet medium | Opus high | – |
| TADF2S03 | [free] The speaker: accounts, objects, changes, media, extras | build | The dependency lines of the wire in `packages/server` (first import); `PT/speaker.ts` and its half of the check against the fixtures (local file). `T` | Opus high | Opus high | S02 |
| TADF2S04 | [free] The speaker: figures, leads, results, manager | build | the other half, error forms, planted faults of Q41.1504. `T` | Opus high | Opus high | S03 |
| TADF2S05 | Check what was merged | docs | `docs/DECISIONS.md`, "TADF2: names that differ from the specs"; that TADS built Q41.1519, `shareLeftMinor` and the end day from ad sets, TADM `ourLegalName`; both looks of the door over every fixture (Q41.1552, 3); which lines of the list above `main` has. A missing behaviour: stop and report | Opus high | Opus high | TADR |
| TADF2S06 | Names, needs and the figures' code | build | The sources of `advertiser` in `core/facts.ts`, needs and texts, `100/1504018` (Q41.1547, Q41.1555, 2). `pnpm test packages/server/test/advertising` | Opus high | Opus high | S05 |
| TADF2S07 | The cap in the core | build | `changes/{order,claim}.ts`, `plans/{launch,end-days}.ts` (Q41.1548, 7, 8 and 10), cases first; `pnpm test packages/server/test/advertising`, then `node tools/kpi/ads-server.mjs --only KAD2 --gate` and `--only KAD3 --gate` in full | Opus high | Opus high | S06 |
| TADF2S08 | Registration, `live.json`, `raising.ts`, readiness | build | `P/{index,raising,pages,errors}.ts`, `P/live.json`, one app for both. `T` | Opus high | Opus high | S07 |
| TADF2S09 | The order of requests | build | `P/{steps,countries}.ts`: Q41.1545, Q41.1546, Q41.1547, Q41.1549, Q41.1550, Q41.1554; 2,000 states per kind. `T` | Opus high | Opus high | S08 |
| TADF2S10 | The account's cap and the checks before a start | build | Q41.1548 with `readBack`, `checksBeforeStart` (Q41.1546, 4, Q41.1548, 9). `T` | Opus high | Opus high | S09 |
| TADF2S11 | Connected accounts, Pages, managed accounts | test | Q41.1505, Q41.1506, Q41.1551 with the real wire. `T` | Opus high | Opus high | S10 |
| TADF2S12 | The conformance run | test | KAD26 and KAD28 with Meta's planted faults; figures of Q41.1555. `B --only KAD26 --gate`, `B --only KAD28 --gate` | Opus high | Opus high | S11 |
| TADF2S13 | Whose account | test | KAD27: all attack cases of S01, Q41.1552. `B --only KAD27 --gate` | Opus high | Opus high | S11 |
| TADF2S14 | Leads, results and the inbox | test | Q41.1513, Q41.1556, either order. `T` | Opus high | Opus high | S12; TADI, TADC, TINB2 if there |
| TADF2S15 | Pacing, errors, size, kills, switching off | test | Q41.1553, Q41.1517; KAD29, KAD30, KAD31, KAD43. `B --only KAD29 --gate` and so on | Opus high | Opus high | S12 |
| TADF2S16 | The live check command | build | `tools/ads/live-meta.mjs`, tests against the speaker only (Q41.1511, Q41.1557) | Opus high | Opus high | S10 |
| TADF2S17 | Break it | harden | An agent that did not see the work: a second cap, a circle over a border, a Page sold, two apps, a lost answer at each step; failing cases kept as tests | Opus high | Opus high | S13, S14, S15, S16 |
| TADF2S18 | Review 1: isolation | review | Reads `P/{steps,pages,index}.ts`, the wire's extras, `fields.json`, the sources of `advertiser`, the cases of KAD27, `reach.ts` against the wire's requests | Fable high | – | S17 |
| TADF2S19 | Review 2: money | review | Reads `raising.ts`, `steps.ts`, the cap, the checks, `errors.ts`, `launch.ts`, `end-days.ts`, `order.ts`, `claim.ts`, `live.json`, and that the guard's end day is TADS's (Q41.1546, 3) | Fable high | – | S17 |
| TADF2S20 | Repairs of both reviews | build | Each finding with a test that fails before the repair. `T`, KAD26 to KAD29 again | Opus high | Opus high | S18, S19 |
| TADF2S21 | Documents, licences, acceptance | docs | Q41.1518; TADF2-1 to TADF2-7; runbook: Meta refuses, a new account and Page, the cap failed, how many tenants the pace carries; the measured number of KAD30 into the capacity setting's default (Q41.1514); every KPI of A3 and B4 once more; K1, K2, K6; full `pnpm verify`; the "ready" message | Opus high | Opus high | S20 |

**Order.** S01 to S04 (free), then S05 to S12 one after another; S13, S14 and S15 two at a time; S16 beside any
of them after S10; S17; S18 and S19 side by side; S20, S21.

**Free steps:** S01 to S04. They need the wire, which is in `main`, and types quoted in this spec. Until TADR is
in `main` the track builds these and pauses.

**Number of steps:** 21; the design's estimate is 9. More, because: cases, the wire's extras and the check of
what was merged come first (3); the speaker did not exist in the design (2); what Meta needs in the core (2) and
the cap that is read back (1); two Fable reviews, their repairs and the attack (4); isolation is a step of its
own (1). Documents and acceptance are one step.

Q41.1501 to Q41.1519: 1501, 1502, 1512 in S08; 1503 and 1519 are used, not built; 1504 in S03, S04; 1505, 1506
in S11; 1507, 1508 in S12 (1508 also S08, S09); 1509 in S13; 1510, 1514 to 1517 in S15; 1511 in S16; 1513 in
S14; 1518 in S21.

**Deploy:** "No migration, no variable. Nothing changes: `everPassed` is false for Meta, the feature keys are
off, `opening.meta` is false. Before anything is switched on: TADF2-1, TADF2-3, TADF2-6."
