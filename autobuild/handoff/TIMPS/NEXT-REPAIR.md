# TIMPS: the small repair to do first (written 1 January 2027, not begun)

From the review on Fable of the repairs of S12a (at 62c187dab8): no MUST. Its finding 1 (an edit between two passes) and finding 6 are done already in S12a's review. Left, for ONE builder (Opus, high), commits named `TIMPS: …` (no step), before S13a is issued:

1. **A load gives up too early** (`packages/server/src/intake/room.ts`, `hand-over.ts` where it ends `quota_exceeded`). `roomFor` counts the waiting rows of other imports as records. Rule, agreed with the chain session: a load ends `quota_exceeded` only when records that EXIST, with the batch, pass the limit. When only rows that wait take the room, the turn ends with `again` after some seconds, a bounded number of times; say in the report what happens after the last one. Rows already written stay. Test: `QC` below, red today.
2. With that in place, the waiting rows may also be counted more strictly, since an over-count costs a wait and not a failed load: see `mode = 'create'` in `room.ts`.
3. **A value left out of a new record is not told when its field has a default** (`held.ts:55`, `:116`): the history entry of a create names the default, so the field counts as set. For an entry whose action is `create`, every field that still differs was left out. Test: `L1` below, red today.
4. **Cost of a batch where limits are enforced** (`room.ts:75`): `measureTenantUsage` is the daily measurement (seats, all types, bytes, three writes to the platform database). Count the records alone (`countRecords`) and write nothing, if the same number comes out.
5. **The patch `s12a-owed.patch`** in this folder, `patch -p1`: `preview.get` of an outdated preview reads its counts by the plan of then (S12a's F2, with its test), `LOAD_SECONDS_FIXED`, and `KIMP4_SEED`. It was written before S12a's review changed `review-load.test.ts`; the reviewer says it still applies. `.env.example` needs, after `ERP_SLOW_TESTS=`:

   ```
   # none: tests only: a seed of the stops in packages/server/test/intake/load-once.slow.test.ts; set, only that one runs; empty runs 1, 2 and 3.
   KIMP4_SEED=
   ```

Do not touch `middleware/gate.ts`, `limits/quota.ts` or `procedures/csv.ts`: they are chain E's repairs 20 (IMP-Q1).
The tests go into `packages/server/test/intake/review-load.test.ts` with its helpers. Then: the intake folder, the gate's `cases` and `matrix`, typecheck, lint, check; then a short review on Fable, high, of the diff since the head of S12a's review (`known.ts`, `held.ts`, `room.ts`, `preview-read.ts`: what a person may see or may not write).

## The two red tests, as the reviewer wrote them

`note(…)` only wrote a trace: leave it out. `L1` uses the helpers of `load.test.ts` (`betweenBatches`, `turn`, `write`, `toEnd`) and roles of its own: `levelless` is the role with everything but write on `x_level`.

```ts
describe('fable2: a value the store left out of a new record', () => {
  it('L1: a field with a default, read-only only while the import writes: is the person told?', async () => {
    const people = [['1', 'Person one', '3', '', '1']];
    const load = await betweenBatches({ ...TWO, people });
    await turn(load); // settles the firms, hands the person over with every right
    await hold();
    await giveRole('levelless');
    resetLoaderCaches();
    await write(load);
    await hold();
    await giveRole('all');
    resetLoaderCaches();
    await toEnd(load);
    const record = (await peopleOf(load))['Person one'];
    const { counts } = await runOf(load.runId);
    note('L1 record', record, 'counts', counts.objects.people);
    note('L1 staged', await outcomesOf(load));
    // Main: the store leaves the 3 of the file out and gives the default.
    expect(record).toMatchObject({ x_level: 7 });
    // The link says nothing false: the next import writes the 3.
    await previewed(load);
    const next = (await outcomesOf(load)).find(({ o }) => o === 'people');
    note('L1 next preview', next);
    expect(next?.outcome).toBe('update');
    // THE FAULT (low): the report of this load counts the row as created whole. `held.ts` tells a field
    // only when the write's own entry of the history does not name it, and a create names the default.
    expect(counts.objects.people, 'the report names no value that was left out').toMatchObject({
      created: 1,
      issues: { field_not_writable: 1 },
    });
  }, 120_000);
});

  it('QC: an import of new rows that waits and will write none', async () => {
    const d = await limited(5);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    // Four rows the store refuses: a name may have 500 characters.
    const long = 'long '.repeat(120);
    const started = await d.call('other', 'records.importStart', {
      ...{ typeId: d.ids.types.firm, mode: 'create' },
      csv: `x_name\r\n${[1, 2, 3, 4].map((n) => `${long}${n}`).join('\r\n')}\r\n`,
    });
    note('QC importStart', started.status, started.data);
    await d.runJobs();
    const report = await reportOf(d, 'me', load);
    note('QC', 'held', await held(d), 'load', report.state, report.errorCode, await importsOf(d));
    // Two records would have fitted under 5: the load ended for rows that were never written.
    expect([report.state, report.errorCode]).toEqual(['done', null]);
  }, 120_000);
```
