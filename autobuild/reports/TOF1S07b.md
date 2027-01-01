STATUS: IN WORK (the repairs of the review are being tested)

# TOF1S07b · Amounts that hold for one company, and the exact number of records

An offer can say that its amounts are limits: with `limits.enforce_quotas` 1 this company is refused when an amount is used up, while everyone else stays in the mode of the installation. A limit on records of at most 5,000 is held against the records there are at the moment, for every way a record is made.

## What was built

- **The switch:** `limits.enforce_quotas` in `FAIR_USE`, read in one place (`amountsHold` of `limits/quota.ts`). It serves every quota and both ceilings. Rates, the cap on database work and the size of a direct import ask `limitsMode` as before.
- **The number:** `countLiveUpTo` in `@erp/records`, one statement over the record types of the published configuration, never more than asked for; `liveRecordsOf` (`limits/record-count.ts`) gives it to `quotaRefusal` as `count`. It is asked only where the limit refuses and is at most 5,000.
- **The seven sites pass it**, and the inbox and the schedule ask before each record they create (`limits/record-room.ts`): `inbox/{ingest,sweep,outbound}.ts`, `schedule/{book,calendly-events,booking-callers}.ts`.
- **The customer's usage page** answers the mode `enforce` and the number of the moment for such a company; staff's page of a plan names the switch.
- **The check `quota-count`** with six fixtures, its tests and one line in `docs/HOWTO.md`.
- **`tools/kpi/plans.mjs`:** KOF1 and KOF2, in a database of its own that it drops.

## What a company notices

- **A received message** waits `staged` until there is room for all it becomes, and is then filed as any other. Nobody is told meanwhile.
- **An answer to a customer** is refused before anything is written.
- **A booking** is refused and its time stays free. A new booking of Calendly is refused before its time is held; Calendly sends it again for a day. A visitor is told that no time can be booked now, never a number.
- **An existing company on `limits.enforce`** now meets its limit of records in the inbox and the schedule too; before, those two asked nothing. A limit of at most 5,000 is exact for it from now on.

## At one moment

Requests that run together each count before the others have saved. The bound that `exact-count.test.ts` and KOF2 hold: at most one less than run together, and the next one is refused. No lock per company was taken: the number is asked before the write's own transaction, so the lock would have to stay over both, on a second connection, for every create.

KOF1: exit 0, records.list p95 23.83 ms with kinds and 23.37 ms without (0.46 ms more, at most 1); reading the kinds p95 0.69 ms at 5,000 companies (at most 2)
KOF2: exit 0, the count at 5,000 records p95 4.01 ms (at most 5); 50 creates at once at 499 of 500: 7 made, 43 refused, 506 records (at most 549), the next one refused

Both with `--gate`, alone on the machine. An earlier start of the same command broke off before it measured anything: the sign-ins of its workspaces shared one count. The command now names its environment a test, as the other measurements do.

## Runs

| Run | Result |
|---|---|
| RUNS |

**Not run:** the six parts of `tof1-gate.mjs` (once, with TOF1S07a, after the reviewed TOF1S06aa is joined), and no whole `pnpm verify`.

## Existing tests that changed

The brief: "`quotaRefusal` then uses that number instead of the measured one"; "A larger limit … cost[s] nothing new". These tests gave a company a small limit and a made-up measured number. They now give a limit and a measured number above 5,000, where the measured number still decides. What they expect is the same but for the two numbers:

- `packages/server/test/limits/{import-start,quota,beyond}.test.ts`, `packages/server/test/isolation/limits.test.ts`
- `packages/server/test/assistant/{gate,parity,run}.test.ts`, `packages/server/test/ai/actions.test.ts` (two cases)
- `packages/server/test/api-keys/{leak,stage}.test.ts`, `packages/server/test/workflows/limit-records.test.ts`

Three more:

- `packages/server/test/import-schedules/fire.test.ts` (F8-08): its limits are the records there are plus 1 and plus 2, no longer 1 and 2.
- `packages/config/test/{fair-use,limits-zero}.test.ts`: the third switch is in their lists ("a switch like `limits.enforce`").
- `packages/records/test/count-live.test.ts`: cases added, none changed.

Whole run: owed until TOF1S08b

Deploy: nothing of its own; no migration and no new variable. With TOF1S07a: `pnpm db:migrate` before the new server.

## Deviations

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
askForRecords(tenantId, add?): Promise<void>      // throws QUOTA_EXCEEDED
roomForRecords(tenantId, add?): Promise<boolean>
```

- **Who adds a place that makes records** asks `records.count` and passes `count`; the check `quota-count` says so.
- **S08b:** the values of the free version work with this step as they stand (`packages/server/test/offers/small-plan.test.ts` uses values of its own).
