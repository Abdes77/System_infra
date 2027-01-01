STATUS: IN WORK (the repairs of the review are being tested)

# TOF1S07b · Amounts that hold for one company, and the exact number of records

An offer can say that its amounts are limits: with `limits.enforce_quotas` 1 this company is refused when an amount is used up, while everyone else stays in the mode of the installation. A limit on records of at most 5,000 is held against the records there are at the moment, for every way a record is made.

## What was built

- **The switch:** `limits.enforce_quotas` in `FAIR_USE`, read in one place (`amountsHold` of `limits/quota.ts`). It serves every quota and both ceilings. Rates, the cap on database work and the size of a direct import ask `limitsMode` as before.
- **The number:** `countLiveUpTo` in `@erp/records`, one statement over the record types of the published configuration, never more than asked for; `liveRecordsOf` (`limits/record-count.ts`) gives it to `quotaRefusal` as `count`. It is asked only where the limit refuses and is at most 5,000.
- **A create that is sent again** with the command that carried it out is answered, not refused, at the last place too (`commandRan`): for a member, an API key, the assistant, the portal, the inbox and the schedule.
- **The job of an import** asks again before each record under a small limit; a full company's import ends `quota_exceeded`, the rows written before stay, and the dialog says so in words.
- **The seven sites pass the number**, and the inbox and the schedule ask before each record they create (`limits/record-room.ts`): `inbox/{ingest,sweep,outbound}.ts`, `schedule/{book,calendly-events,booking-callers}.ts`.
- **The customer's usage page** answers the mode `enforce` and the number of the moment for such a company; staff's page of a plan names the switch.
- **The check `quota-count`** with six fixtures, its tests and one line in `docs/HOWTO.md`.
- **`tools/kpi/plans.mjs`** runs KOF1 and KOF2 in a database of its own that it drops; what they are and their verdicts stand apart in `tools/kpi/offer-cost.mjs`. In `autobuild/kpi.json` and `docs/KPI_LOG.md` they are `TOF1-KOF1` and `TOF1-KOF2`, because KOF1 to KOF5 there are the KPIs of the offline track.

## What a company notices

- **A received message** waits `staged` until there is room for all it becomes, and is then filed as any other. Nobody is told meanwhile.
- **An answer of a member to a customer** is refused before anything is written. The AI hands the conversation over to a person, without asking a model; a conversation it would not have answered it leaves alone.
- **A booking** is refused and its time stays free. A new booking of Calendly is refused before its time is held; Calendly sends it again for a day. A visitor is told that no time can be booked now, never a number.
- **An existing company on `limits.enforce`** now meets its limit of records in the inbox and the schedule too; before, those two asked nothing. A limit of at most 5,000 is exact for it from now on.

## At one moment

Single creates that run together each count before the others have saved. The bound that `exact-count.test.ts` and KOF2 hold: at most one less than run together end above the limit, and the next one is refused. No lock per company was taken; `docs/DECISIONS.md` says why, and that no reading of one was taken.

KOF_LINES

Readings of KOF2 on the way, each alone on the machine: 4.01 ms, then 5.47 ms after the repairs of the review (**missed**). The count then asked the version of the configuration and the number in two transactions; it does so in one now: 4.83 ms. The machine was slower in the later runs (the list of KOF1, which this does not touch, went from 23 to 32 ms). **The reading is close to its target of 5 ms**; most of it is the count of 5,000 entries itself, and a smaller limit costs less.

## Runs

| Run | Result |
|---|---|
RUN_ROWS

**Not run:** the six parts of `tof1-gate.mjs` (once, with TOF1S07a, after the reviewed TOF1S06aa is joined), and no whole `pnpm verify`.

## Existing tests that changed

The brief: "`quotaRefusal` then uses that number instead of the measured one"; "A larger limit … cost[s] nothing new". These tests gave a company a small limit and a made-up measured number. They now give a limit and a measured number above 5,000, where the measured number still decides. What they expect is the same but for the two numbers:

- `packages/server/test/limits/{import-start,quota,beyond}.test.ts`, `packages/server/test/isolation/limits.test.ts`
- `packages/server/test/assistant/{gate,parity,run}.test.ts`, `packages/server/test/ai/actions.test.ts` (two cases)
- `packages/server/test/api-keys/{leak,stage}.test.ts`, `packages/server/test/workflows/limit-records.test.ts`

The others:

- `packages/server/test/import-schedules/fire.test.ts` (F8-08): its limits are the records there are plus 1 and plus 2, no longer 1 and 2.
- `packages/config/test/{fair-use,limits-zero}.test.ts`: the third switch is in their lists ("a switch like `limits.enforce`").
- `apps/admin/test/plans.test.tsx`: the switch is in its two lists.
- `packages/records/test/count-live.test.ts`, `packages/blocks/test/list/import-dialog.test.tsx`, `packages/server/test/schedule/booking-callers.test.ts`, `packages/server/test/inbox/ai/reply.test.ts`: cases added, none changed.

Whole run: owed until TOF1S08b

Deploy: nothing of its own; no migration and no new variable. With TOF1S07a: `pnpm db:migrate` before the new server.

## Left as it is, known

- **An import that ended full** answers `created` 0, as every import that ends `failed` does, and the dialog does not say at which row it stopped.
- **The sweep of the inbox** starts a waiting message only when there is room for three records, so with one or two places an older message can wait while a new one is filed. It looks for messages whose record is saved among the 200 oldest waiting ones.
- **The confirmation of a stop word** is tried a finite number of times when there is no room. The stop itself holds from the first moment.
- **The limits of the inbox, the schedule and the import job** are up to 30 seconds old, so they follow a payment by that much.

## Deviations

- **Files beyond "Owns"**, for the repairs of the review: `middleware/{rpc,context}.ts`, `assistant/run.ts`, `procedures/records.ts` (the repeated create), `jobs/records-import.ts`, `packages/blocks/src/blocks/list/import-model.ts` and one text (the import), `inbox/ai/reply/generate.ts`.
- **One source file** (`limits/record-room.ts`) was written whole from the shell once, not with the editor.
- **Three looks of the review** instead of two: the second found a must that a repair had opened.
- **`docs/contracts/records.md` is unchanged:** no clause lists what `@erp/records` gives.
- **The usage page in the mode `enforce`** does not say that only the amounts refuse; its contract has one mode for the whole page.

Existing code (rule 14): not searched; the limits are specific to this platform.

Skipped: none. Nothing needed an account or a key.

## Closing block

For S08a, S08b and S09b.

```ts
// limits of an offer, a plan or a company
'limits.enforce_quotas': 1                 // the amounts refuse; anything else: the installation's mode
// packages/server/src/limits/
amountsHold(limits): boolean
quotaRefusal(ctx: { …, count?: liveRecordsOf(tenantId) }, 'records.count', add)
askForRecords(tenantId, commandId?): Promise<void>   // before one record; throws QUOTA_EXCEEDED
roomForRecords(tenantId, add?): Promise<boolean>
```

- **Who adds a place that makes records** asks `records.count` and passes `count`; the check `quota-count` says so.
- **S08b:** the values of the free version work with this step as they stand (`packages/server/test/offers/small-plan.test.ts` uses values of its own).
