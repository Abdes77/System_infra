# T18Lorder: order and dates in the ledger tests (reading review, nothing run)
Read: branch t18l-stack at 6e3bc9b796, diff against 4c3b6c7be1. Nothing was changed in /home/user/wt-int.
Verdict: the correction is right and as strict as before. One more real fault (New Year), two weak spots.
## 1. balancesOf (packages/server/test/isolation/part-18.test.ts:194)
- Total order: month, account number, account id; one entity, and a balance is one row per entity, account and month.
- Left join on tenant and id (at most one match): no balance is lost or doubled. One without an account
  shows, last in its month (null number). The compared columns are the same.
- All callers expect 1930 before 3001, which is the new order: lines 298 (empty), 310, 315, 399.
## 2. Findings
### F1, medium: kept-kinds.test.ts:184 (packages/server-admin/test/lifecycle) is red across New Year UTC
The year is read after the deletion. The chart's years count from the start of the pass, those of the three
ads tables from `created_at`. A 1 January between any of these gives another year. Any other day it passes.
Repair, two places. Before `const { state } = await quietly(() => runToEnd(id, { runner: runnerOf({ pageSize: 1 }) }));` add:
    const from = new Date().getUTCFullYear();
Old, lines 184-190:
    const year = new Date().getUTCFullYear();
    expect(new Set(files.map((f) => `${f.kind} ${f.expires_at}`))).toEqual(
      new Set([
        `ledgeraccounts ${year + 10}-01-01T00:00:00Z`,
        ...BEFORE.map((t) => `${t.kind} ${year + 9}-01-01T00:00:00Z`),
      ]),
    );
New:
    // A year may end while this runs: the chart counts from the deletion, the others from their rows.
    const booked = BEFORE.map((t) => {
      const [row] = held[t.kind]?.values() ?? [];
      return `${t.kind} ${new Date(String(row?.created_at)).getUTCFullYear() + 9}-01-01T00:00:00Z`;
    });
    expect(
      [from, new Date().getUTCFullYear()].map(
        (year) => new Set([`ledgeraccounts ${year + 10}-01-01T00:00:00Z`, ...booked]),
      ),
    ).toContainEqual(new Set(files.map((f) => `${f.kind} ${f.expires_at}`)));
### F2, low: packages/server/test/ledger/harden.test.ts:705 and :740 compare rows without `order by`
Two lines, before and after refused writes; the order holds only while the query plan does. Repair, both places:
old `where entry_id = $1::uuid'`, new `where entry_id = $1::uuid order by id'` (only in these two `select *`).
### F3, low: packages/server/test/ledger/accounts.test.ts:221-222 (`trace`), same reason
old `json_agg(s)`, new `json_agg(s order by s.legal_entity_id)`;
old `json_agg(p)`, new `json_agg(p order by p.legal_entity_id)`.
## 3. Looked at and sound
- `newId()` (packages/db/src/id.ts) rises inside one process, also in one millisecond or when the clock steps back;
  not between processes. accounts.test.ts:826 (outbox `order by id`) relies on it, rightly.
- `balances` in db support.ts orders by account id and month. journal.test.ts sorts its hand-written list by id
  (:100); elsewhere it is compared with itself, with `summedLines`, as equal values (:177) or sorted.
- Results of postings at once are sorted, counted or kept by id. Totals are ordered by their group keys.
- Dates: template.test.ts:334 takes both days; ledger-accounts.test.ts:532 fixes its year first and passes the
  database's time. Entry dates are fixed and the ledger code compares none with today.
