# Spec of track TSHO13: one register of channels, sold in one, closed in all

Part 56 (`docs/design/part-56.md`; read D17, D23, D33 to D35, sections 3 (row 5610), 4.5, 5, 10, 11, 12 (A56-52-1, A56-52-2, A56-51-1) and 13.3 (screen 7)). A unit can be offered in several places at once: the company's own website, the market between companies, outside marketplaces. This track keeps one row per unit and place, and closes every place as soon as the unit is held for a sale, ordered online, reserved, sold or taken off sale. Needs: TSAL1 (one availability of a unit, `holdUnit`, `availabilityOf`, the event `unit.hold.changed`; brings TIP2 with `unitForSale`, `lockUnits` and the events of a unit) and TIP14 (panels on a record's page). Migration 5610 (5611 is spare). Feature key `units.channels`. Branch `claude/final-build-tsho13`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`; one full `pnpm verify` in the acceptance step. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker, listing). Nothing may stop a hosted app from starting when a variable is missing. The screen is part of the track. **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- `main` has no units yet. TIP2 brings `packages/server/src/units/index.ts` (`docs/design/part-48.md` 10.2): `unitForSale(ctx, unitId)` answers `{ forSale, arrived, reason: null | 'state' | 'on_hold' | 'not_ours' | 'not_found' }`; `lockUnits(tx, ids)`; `unitsJobCtx` and `unitsJobChange` for a job without a person; the events `unit.state.changed { unitId, from, to }`, `unit.holder.changed`, `unit.hold.opened` and `unit.hold.decided` (these two are a *check* that stops a unit, not a buyer's hold).
- TSAL1 (`docs/design/part-52.md` 4.1, 5.3, 6.1, 6.11): purposes `sale`, `offer`, `online_order`, `auction` (the four **claims**: somebody is to have the unit for good, one at a time), `rental`, `job`, `loan`, `visit`; a claim has no `to`, only `expiresAt`. `availabilityOf(ctx, { unitIds, from, to })`, at most 200 units and 400 days; a unit the caller may not read is absent (Q52.114). Event `unit.hold.changed { unitId, purpose, source, how }`, `how`: `held`, `changed`, `released`, `lapsed`; the last comes from a job and may be late or missing. TSAL1 writes no state of a unit.
- TSAL8, when the module `sales` is on, owns the moves to `reserved` and `sold` (`sale_has_owner`): nobody makes them by hand. Without it people do. This track works with both and needs neither.
- Jobs: `defineJob`, `defineSchedule`, `onEvent`, `enqueueJob(tx, job, payload, { runAt? })` of `@erp/jobs`. A job whose feature is off is skipped and marked as done.
- `registerRecordPanel` of `@erp/blocks` (TIP14).

## Reuse

The queue with its repeats, `notify`, the panel mechanism, the audit row of `commitChange` as the history of a channel. No package is needed: this is a table, a list in code and one job. Not built: a queue of our own, a second place that says whether a unit is free.

## Requirements

- **Q56.1301 The table.** `5610_unit_channels.sql`: `tenant.unit_channels`, primary key `(tenant_id, unit_id, channel)`; `channel` (`^[a-z][a-z0-9_.]{0,39}$`), `ref` (1 to 200 characters, the channel's own id of what it shows), `state` (`open`, `closing`, `closed`, `failed`), `rev` (rises with each opening), `tries`, `error_code` (at most 64 characters, a code, never a supplier's text), `since`, `why`, `opened_by`, `next_try_at`, `free_since`. Index on `(tenant_id, next_try_at)` where the state is `closing` or `failed`. Restore kind `keep`. No price, title or identifier is copied.
- **Q56.1302 The register.** `packages/server/src/units/channels.ts`:

  ```ts
  registerUnitChannel(def: { key: string; title: string /* catalog key */; keepsOn?: readonly { purpose: HoldPurpose; sourceType?: string; closeLater?: true }[];
    close(c: JobContext, i: { unitId: string; ref: string }): Promise<'closed' | 'again'>;
    state(c: JobContext, i: { unitId: string; ref: string }): Promise<'open' | 'closed' | 'unknown'>;
    place?(unitId: string): string } | { key: string; title: string; live: true; isOpen(ctx, unitIds: string[]): Promise<Set<string>> }): void;
  openUnitChannel(c, i: { unitId: string; channel: string; ref: string }): Promise<{ opened: true; rev: number } | { opened: false; why: CloseReason }>;
  closeUnitChannels(c, i: { unitId: string; why: CloseReason }): Promise<{ closing: number }>;   // in the caller's change; twice: 0
  unitChannels(ctx, unitId: string): Promise<UnitChannelView[]>;
  unitClosedFor(ctx, unitId: string): Promise<CloseReason | null>;   // the rule of Q56.1303
  ```

  The same key twice is an error at start. A channel of the kind `live` (the own website, D1) has no row and no job: it is read at each showing and is therefore closed at once. It is registered where the showroom and this track meet, in TSHO5S01, with the same function that tells the unit's page who has a claim (`registerShowroomClaims`, Q56.527); here a live stand-in proves the kind.
- **Q56.1303 When a unit is closed.** One function decides, `unitClosedFor`, from two answers only: `unitForSale` (part 48) and the live uses of `availabilityOf`, asked from now for 400 days, the most it takes, because a sale's hold may begin on a later delivery day; a unit that is absent from the answer is unknown and refuses an opening, never free. A channel never decides and is never asked.

  | What is true | Reason | Closes |
  | --- | --- | --- |
  | state `sold`, `delivered` or `archived` | `sold`, `gone` | all |
  | state `reserved` | `reserved` | all |
  | any other state than `for_sale` | `off_sale` | all |
  | a check stops it (`on_hold`) | `stopped` | all |
  | `not_ours`, `not_found` | `gone` | all |
  | a hold `sale` or `offer` | `held` | all but a channel that names it in `keepsOn`; **nothing by itself when a channel names its source with `closeLater: true`** (the market's accepting, Q56.718): the platform may still refuse, and nothing here opens again; who holds calls `closeUnitChannels` |
  | a hold `auction` | `held` | the same |
  | a hold `online_order` | none | nothing by itself; Q56.1313 |
  | a hold `job`, `loan`, `rental`, `visit` | none | nothing |

  `keepsOn` lets the market keep what it holds itself: an auction, and an accepted offer whose deal is still being written (named by purpose and type of the source); a state `reserved` or `sold` closes it too. The list of purposes is a `Record` over TSAL1's type, so a new purpose does not compile until somebody has decided about it.
- **Q56.1313 An online order closes when its money is here, not when somebody goes to pay or orders without paying.** The hold `online_order` begins on the payment page, and a stranger who never pays must not take the stock off every marketplace. So its event closes nothing, and TSHO5 calls `closeUnitChannels` (`why` `ordered`) in the change that moves a paid order to `waiting`; an order without payment closes nothing before the company says yes, and then the hold `sale` does. The check of Q56.1307 leaves such a unit alone and does not call it free either; TSHO5's own check calls again. The same for a hold with `closeLater`.
- **Q56.1304 Opening.** `openUnitChannel` runs in the caller's change, takes `lockUnits` first, asks Q56.1303 under the lock and refuses with the reason; here every claim refuses, `online_order` too, except one the channel names in `keepsOn` (the market holds for its auction first and opens then). Else it writes `open`, the new `ref`, `rev + 1`, `tries` 0. An open row with another `ref` is refused (`channel_open`); the same `ref` again answers the same. So an opening and a hold at the same moment end in one of two ways: the opening is refused, or it was first and the hold's event closes it.
- **Q56.1305 What it listens to.** Job `units.channels.look { unitId }`:

  | Event | Why |
  | --- | --- |
  | `unit.hold.changed` with purpose `sale`, `offer` or `auction` | the first sign of a sale, also of one made by an offer, in the change of the hold |
  | the same with `online_order`, `how` `released` or `lapsed` | the unit may be free again |
  | `unit.state.changed` | without the module `sales` the only sign; with it the second one: `reserved` and `sold` are written by the sale, `back` often later by its follower |
  | `unit.hold.opened`, `unit.hold.decided` | a check stops the unit, or lets it go |
  | `unit.holder.changed`, `record.deleted` of a unit | no longer ours |

  Holds `job`, `loan`, `rental`, `visit` queue nothing. No event is trusted for what it says: the job asks Q56.1303 anew, so two events about one sale close once, and a hold that ended while the unit is still `reserved` frees nothing until the state follows. The events of the sale (`sale.*`) are not needed.
- **Q56.1314 Closing.** The job, like `closeUnitChannels`, in one change sets every row that is `open` and concerned to `closing` with `why` and queues one `units.channels.close { unitId, channel, rev }` for each. One slow channel never holds up another. The close job reads the row, does nothing when `rev` differs or the row is closed, calls `close`, and writes the answer only if `rev` is still the same.
- **Q56.1306 Tried until it answers.** On `again` or an error the next try comes after 10 s, 30 s, 2 min, 10 min, then every hour, after 7 days once a day, without an end. From the fifth try the row is `failed`, with the code, and one notice (`units.channel_failed`) goes to who opened it, else to the tenant's admins; it is told once, and again when it was closed after all. **An account that closes takes its units off every place first** (56-N3). Jobs of a closed company are skipped (`packages/jobs/src/run.ts`), so this track gives `defineJob` the member `whenClosed?: 'runs'`: for such a job the runner goes on for a company that is `closed` and asks no feature; a test holds the list of these jobs with a reason each. `registerAccountClosing({ key, job })` in `packages/server/src/billing/closing.ts` (new) names the jobs that `tenants.close` queues after its commit, and `billing/advance-job.ts` for each company it closed; ours is `units.channels.closing`: every `open` row becomes `closing` with `why` `account_closed`, and `units.channels.close` (both `whenClosed`) goes on as always. Before a company is deleted what is still not closed is told to staff with place and `ref`; `docs/RUNBOOK.md` says so. Test: a close with two places open, one of them down for an hour: both closed, no other job ran. A close that answered but whose answer was lost is asked again: `close` must be repeatable, and a stand-in proves it.
- **Q56.1307 The net under it.** Every 15 minutes the schedule `units.channels.check` looks at the open rows of the tenant in pages of 500: Q56.1303 is asked again for each, so that a lost event, a hold that ended or a worker that stood still leaves nothing open. Once a day it asks `state` of rows closed in the last 30 days (at most 200 a run): `open` sets the row to `closing` again (`why` `opened_outside`) and tells a person.
- **Q56.1308 Free again.** When Q56.1303 answers null and no claim is live for a unit with rows closed by this track, also after a sale that was undone, the rows get `free_since` and who opened them gets one notice for the unit: "Free again: offer it again". **Nothing is opened again by itself**: a listing outside may cost money, and a listing on the market is what a person saw and released (D32).
- **Q56.1309 Reading and trying again.** `units.channels.list { unitId }` (read; feature `units.channels`; the caller must be able to read the unit; answers title, state, since, why, place, tries, nothing of `ref`) and `units.channels.retry { unitId, channel, commandId }` (always; `update` of the unit; only `closing` and `failed`): sets `next_try_at` to now. Nobody can set a row to closed by hand; a person who closed it at the other side is found by `state` before the next `close`.
- **Q56.1310 Off closes, never opens.** The jobs name the feature `core` and ask the key themselves: with `units.channels` off `openUnitChannel` refuses (`channels_off`) and closing goes on. There is no stop key for closing. An outside supplier has a stop of its own (`supplier.<key>`, TLST6); while it stops, the row stays `closing` and is tried later.
- **Q56.1311 Events and rows.** `unit.channel.changed { unitId, channel }` with each change of a state. The audit row holds channel, state and reason; no `ref`, no supplier's text.
- **Q56.1312 The panel.** `unit_channels` (order 47) on the place `unit`: each channel with its state in words, since when and why; `closing`: "Being closed"; `failed`: "Could not be closed yet, next try at 14:10", with *Try again*; closed and free again: the way to where it is offered. A `live` channel shows open or not open. *Empty*: "Not offered anywhere". Without `update` there is no button. States loading, error, not connected.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO6 from the hold for a sale, or the call for a paid order, to every channel closed, 1,000 units with four channels: a live one; a stand-in in our own database (the market's place); an outside one that is slow, silent, answers twice, fails 1 in 5 | live 0 s; own p95 at most 5 s; outside p95 at most 60 s; one that fails is shown in all cases | `node tools/kpi/showroom.mjs --only KSHO6 --gate` |
| 5,000 generated histories of opening, holding, releasing, selling and undoing, with events lost, swapped and double, kills between the steps, with the module `sales` on, off and switched on in between | 0 rows open for a closed unit after the next check; 0 closings by an old `rev`; 0 by the event of a hold `online_order`; 0 called free while a claim is live | `pnpm test packages/server/test/units/channels-histories.test.ts` |
| The check at 100,000 open rows in one tenant | at most 60 s in all, no transaction above 1 s | the same |
| K1 isolation | 0 leaks; the table, two procedures and three jobs covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

The live channel of KSHO6 is a stand-in here; TSHO5S01 measures it again with the real site. `tools/kpi/showroom.mjs` is made by whichever of TSHO1 and TSHO13 comes first; each KPI is a file in `tools/kpi/showroom/`. The figures hold with a worker; without one (`docs/RUNBOOK.md`, drain mode) work starts up to a minute late, and the page of the unit says "Being closed" meanwhile.

## What changes for people using the app

Nothing while the key is off. With it: the tab *Where it is offered* on a unit, and two notices.

## Independent review

TSHO13S07, on **Opus at high effort**: it moves no money and changes no right (`COORDINATION.md` section 13). The reviewer looks at: a unit that is sold and still open somewhere, for each way an event can be lost; an old job that closes a new listing; the table of Q56.1303 against the merged TSAL1; what a supplier's answer can write into our rows; whether a stranger can cause a closing; `keepsOn`.

## Frozen clauses changed

None expected: the jobs read units through `unitsJobCtx` of part 48 and import no system policy of their own. `packages/blocks/src/contract.ts` lies outside the frozen files (`tools/checks/frozen.mjs`); its optional member `unitChannels` gets a line in `docs/DECISIONS.md`.

## Owns and shared files

Owns `packages/server/src/units/channels.ts`, `units/channels/`, `units/ports/availability.ts`, `packages/api-contract/src/contract/unit-channels.ts`, the panel, `packages/server/src/billing/closing.ts`, migrations 5610 and 5611. Changed, their tests unchanged: `packages/jobs/src/{registry,run}.ts` (`whenClosed`), `packages/server/src/billing/advance-job.ts`, `packages/server-admin/src/procedures/tenants.ts`, `packages/server-admin/src/lifecycle/auto.ts` (what is not closed is told before deletion), `docs/RUNBOOK.md`. One line each, in the order of the key, in: `packages/config/src/features.ts`, `packages/server/src/jobs/index.ts`, `packages/server/src/units/index.ts`, `packages/db/src/tenant-tables.ts`, `packages/blocks/src/standard.ts`, `packages/server/src/notifications/kinds.ts`, `packages/i18n/locales/en.json` (`units.channels`).

## Browser time

One file, at most 15 seconds.

## Out of scope

What a channel shows and how it is published (TSHO1, TSHO7, part 51); any hold (TSAL1); any state of a unit; opening again by itself; taking orders from an outside marketplace; prices per channel.

## Decisions taken by default

- One row per unit and channel. A marketplace with two accounts registers two channels.
- An offer that holds the unit closes like a sale: nobody else could have it. Its end gives the notice of Q56.1308.
- Closing also happens when a person takes the unit off sale or a check stops it, not only at a sale: what cannot be sold is offered nowhere.
- Closed is closed for the register; what the channel does with it (delete, mark as sold) is the channel's.

## Screens

| Screen (design 13) | Procedures | Step | Test |
| --- | --- | --- | --- |
| 7. Where it is offered (`BlockDetail`), panel `unit_channels` on `unit` | `units.channels.list`, `.retry` | S05 | `e2e/unit-channels.spec.ts`, component tests for every state, `pnpm test:a11y` |

## Step outline

Order: S01, S02, S03, S04; S05 beside S04; S06, S07, S08.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO13S01 | Neighbours compared | check | the port against the merged TSAL1, TIP2, TIP14: purposes, answer of `availabilityOf` to a job, the event, the lock; differences in `docs/DECISIONS.md`. `pnpm test packages/server/test/units/channels-ports.test.ts` | opus, high | opus, high | Q56.1303 |
| TSHO13S02 | Table and key | build | 5610, factory, matrices, restore kind, feature key. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q56.1301 |
| TSHO13S03 | Register, rule and opening | build | `registerUnitChannel`, `unitClosedFor`, `openUnitChannel`, `closeUnitChannels`, `unitChannels`; stand-ins `live`, `own`, `outside`. `channels.test.ts` with an opening and a hold at once | opus, high | opus, high | Q56.1302, Q56.1303, Q56.1304, Q56.1310, Q56.1313 |
| TSHO13S04 | Closing | build | the three jobs, `whenClosed`, `registerAccountClosing`, the repeats, the check, free again, notices, `retry`. `channels-close.test.ts` | opus, high | opus, high | Q56.1305 to Q56.1311, Q56.1314 |
| TSHO13S05 | Screen: where it is offered | build | the panel, hook member, every state. `e2e/unit-channels.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.1309, Q56.1312 |
| TSHO13S06 | Attack and failure cases, KSHO6 | test | the 5,000 histories, kills at each point, another tenant's unit and channel, a hostile supplier's answer, the scale of the check. `node tools/kpi/showroom.mjs --only KSHO6 --gate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TSHO13S07 | Independent review | review | the list above; findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO13S07` | opus, high | opus, high | all |
| TSHO13S08 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,showroom,kpi:k1,kpi:k2,kpi:k4 --strict`, KSHO6; `docs/HOWTO.md` ("Add a place where units are offered"), `docs/RUNBOOK.md` (a channel that cannot be closed), `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
