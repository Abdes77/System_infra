# TADS: Part A, what the core carries for the five bindings

Copied word for word on 23 December 2026 from `origin/claude/specs-bindings` at `f985cb64d` (autobuild/specs/TADR/SPEC.md, TADL2, TADF2,
TADT2), so that a builder needs no other branch. TADS builds all of Q41.1519. Written for the bindings' tracks: "this track" below
means the binding's. **The brief of your step wins over this text** where the two differ, and says so. Not taken: `linkBilling` in
`callWire`. Taken besides: `pauseAfterFailedCheck` and `tieConversion` (TADSS07b).

**Changed on 25 December 2026 (TADSS07b, "Replan"; it wins over the text below):** `objectIds` holds ids **with their kind** (`ObjectId`); `account` is in the
facts of every kind of change; new are `places` (every ad group of the campaign, with the platform's own country), `placeFound`, `countrySpend`;
`shareLeftMinor` is after the reserve for the platform's own fee (contract section 11). In table A1 what stands as [branch tadh] or [branch tadk] is in
`main` now.

## A. Q41.1519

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

## B. Table A1: what the bindings use, and which step gives it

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

## C. LinkedIn (TADL2)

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
- `open_group` sets `partial` true in the transaction that stores its step.
- When the change then ends `failed`, `refused` or `cancelled`, the same transaction (`settlePartial`,
  `changes/effect.ts`) writes the group's mirror row as `active`, so that its item counts in full, and writes a
  safety change that pauses the group.
- TADS (TADSS16) reads the stops again before every switch to active, `open_group` included. With a stop
  nothing more is sent, and after `open_group` the line above applies.
- Cases, each after `open_group`: `start` answers `billing`; `invalid`; the limit is lowered and the claim
  refuses; a stop; `again`, then all goes well. And `paced` after each of the five steps: the next run begins
  with `state_group`.

**A LinkedIn campaign alone.** `set_status` `active` of a LinkedIn campaign is refused with `changed_outside`
unless the row of its group is `active`. The guard is given the group's item with its real budget, never an
item without cost as for ads (TADS Q41.1135, 7): with the group running, this request starts the spending.

**Who builds it.** The exception: TADS, TADSS09a. `partial` after `open_group` and its settling: this track,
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
| `open_group` sent, answer lost | group `DRAFT` or `ACTIVE` | `unknown`, read back at the group; whatever it says, the change goes to `ready` with `partial` true, never to `applied` |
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
   decides nothing but `lost_access`, so these two codes are a line in `changes/refused.ts`.

## D. Meta (TADF2)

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

## E. TikTok (TADT2)

**Q41.1576 What raises, and what must be true before a start.** (Q41.5, Q41.6)
1. `raising.ts`: `raises`: `setStatus` active, `setBudget`, `setEndDay`, **`manager.moveBalance`** (its own
   judge is TADM's claim, never a change of the journal). `lowers`: `setStatus` paused and removed. `setup`:
   the three creates, `createAdWithCallToAction`, `createCallToAction`, `uploadImage`, `uploadVideo`, `setBid`,
   `createConversion`, `sendResults`, `manager.createAccount`, `closeAccount`. The rest is `read`,
   `listTransfers`, `transferRoom`, `listTrades` and `recommendCallToAction` among them.
2. `createAd` is on the list as `setup`, and a test fails when a step names it.
3. `checksBeforeStart`: `getObject` of the campaign: `status` `paused`, `dailyMinor` not null and not above the
   mirror's; then `getObject` of each ad group that is not removed: `endDay` not null and not later than the
   mirror's. One that differs ends the change `failed`, `not_confirmed`, and a structure read is made due. **At
   TikTok only, in the same transaction, the campaign gets a safety change `paused`**, whatever the mirror says
   (this track's edit in `changes/record.ts`): it was meant to be paused, and at TikTok it may be running.
4. **Budgets that TikTok raises by itself, and budgets nobody can read.**
   - *An upper bound, where TikTok's pages name one* (1843312818332930, 1843312852800706, read 23 December
     2026). `AUTO_BUDGET_INCREASE`: "increase by 20%, up to 10 times per day", back to the first value each
     day: `budget` × 1.2^10 = 6.1918, or `current_budget` if that is higher. `SCALE_BUDGET`: `budget` +
     `scale_budget_setting.increase_budget`. Rounded up. Today the wire gives null for both; `W/objects.ts`
     gives the bound instead, with fixtures first and `confirmed: false`: both settings are by approval only
     and were never seen. An amount missing: null. A campaign of ours is made with `UNSET`; with a bound above
     the mirror's budget it fails the check of point 3.
   - *Null for the rest:* `budget_auto_adjust_strategy` missing, or another value. While such a campaign is
     active, **the guard refuses raises in all accounts of the tenant, at every platform** (`unknown_budget`;
     `raisingReasons`, `packages/ads/src/guard.ts` [branch tadk]): no start, no higher budget, no later end day
     at Google or Meta either, so their campaigns end at their end days. Running ads, pauses and lower budgets
     go on. If TikTok never sends the word, no campaign starts at TikTok: the first money point.
   - *The raises wait.* TADS lets `no_figures` wait (`stale`, a read is queued) and makes every other refusal
     final (TADSS15c). `unknown_budget` needs the same line: `waiting`, `stale`, judged again after each
     complete structure or figures read.
   - *Nobody may have to guess why.* The need `budget_unknown` names the campaign and how to end it: a fixed
     daily budget, or a pause. It goes to the tenant for a person's campaign, and to staff as an alarm once a
     day for every one, **our own too**, where so far a failed check ended in silence. It ends with the first
     read that shows a budget.
   - The waiting and the need hold for every platform, so they are asked of TADS (TADSS15c, TADSS14). What
     `main` lacks TADT2S11 adds, one line in `changes/claim.ts` and one place in `sync/structure.ts`.
   - *Case:* the word vanishes after go-live, with campaigns of ours running at TikTok and Google: the raises
     of both wait, need and alarm come within one structure read, pauses work, and what waited goes on when the
     word returns.
5. The hard limit is the account's balance, kept by TADM. `capAvailable` is not defined, so `set_account_cap`
   is never proposed. An account with a payment portfolio, shared or not, has no such limit: `readBalance`
   answers class `billing` (`payment_portfolio`, `shared_portfolio`), TADM sends no deposit and opens the task
   `portfolio`. **That is not enough: the account can spend the portfolio's money without any deposit of
   ours.** So TADM reads the balance before `open` and daily, also while `deposits.on` is false, does not open
   such an account and stops one that is open (TADMS15b, 19b). TADT2S13 proves it with the real wire: before
   opening; with running campaigns; with `deposits.on` false; an unclear reading, which ends nothing.


**Q41.1577 Changes that are not what they seem.**
1. `setBudget` is read back always (`confirm`), also after a good answer. On an ad group it never succeeds in
   the wire; the binding never asks for it, because our budget stands on the campaign.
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
   (`operation_status`, `W/create-campaign.ts`). Therefore TADS builds (TADSS17): a campaign, ad group or ad
   whose create ended so, and every campaign found by its marker that does not read `paused`, becomes
   `applied`, `noted.differs` true, **and gets a safety change `paused` in the same transaction**, alarm
   `our_mistake`. Nothing is made under a campaign (reason `parent`) until that change is applied and the
   campaign reads back `paused`; until then it counts as active for the guard.
6. Cases: a campaign that comes back `ENABLE`, with a good answer lost and with a different one; its pause lost
   twice; an ad group and an ad waiting under it meanwhile. An answer that TikTok merely writes differently
   would pause good ads too: the live point `ad_echo` looks for that.
