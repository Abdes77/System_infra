STATUS: DONE

# TBLK2, merge of main: `views.inbox.leads` beside its changed twin

## Changed

1. **`lastInboundAt` by the text of messages.** The `join` of `recordView` has a new option, `hiddenIf`: by joined column, a function that says whether it is hidden from this person. It is asked once per call, and not for a column `hiddenWith` hides already. A name that is no joined column, or no function, ends the start of the server. `inbox.leads` asks the inbox's own `hidesText`. The column is then in `hidden` on every page, an empty one too, and in no row.
2. **Merged leads: a second difference, which no test showed.** Main made the twin leave out leads merged into another one; the view still gave them. New option `except` of `recordView`: records that hold a value in a field are left out by the store. From a person who does not see that field the store takes no such question, so for them the page is held against what the inbox knows, as the twin does. That page can be short.
3. **Docs**: one line in `docs/DECISIONS.md`, the row of `views.inbox` in `docs/ARCHITECTURE.md`.

`mergedAmong` in `procedures/views/inbox.ts` repeats one statement of `inbox/leads.ts`, where it is not exported and which this repair may not change. Export it there and drop the copy when that file is free. `twins.test.ts` holds the two together until then.

## A time the customer wrote, without a `lastMessageAt`

It can happen. What arrives (`inbox/ingest.ts`) and a merge write both. But `last_message_at` is an ordinary field of the lead: whoever may edit the lead can empty it, and the inbox can be bound to another field. So the seed keeps such leads.

The view does not copy the rule that depends on the page. `twinRows` in `twins.test.ts` names this one difference: on a page where no lead has a `lastMessageAt` the twin must give null, and the view must give exactly the seeded time to who may know it. Every other value is compared as before. The test also holds that the case is met, and that the times both give are more than 20 times as many. If the coming repair of the twin changes this, the test goes red there and the difference can be taken out.

## Tests

- **New people in the seed**: `textless` (reads messages, their text hidden) and `messageless` (may read none). The other roles of the seed had no right on messages at all; they now read them, so what was expected of them is unchanged. `blind` also does not see the status of a lead.
- **`twins.test.ts`**: both new people in all random rounds, a test of their own with an empty page, and merged leads for everybody.
- **`records.test.ts`**: `hidden`, rows and cursors of both people, `hiddenIf`, `except`, and wrong uses of `hiddenIf` at the start.
- **Red without the repair**: without `hiddenIf` 5 tests fail, without `except` 1. Both were put back.

## The other twins

Compared from the merge base to `origin/main`. Nothing makes one of these views give more than its twin, so nothing was repaired.

- `audit.list`, `people.list`, `plans.list`, `tenants.list`: neither the procedures nor the functions behind them changed.
- `members.list`: the procedure did not change. `scim/mapping.ts` and `delegation.ts`, which it imports, changed only for writes.
- `config.resolved` (roles): only two feature keys were added to `packages/config/src`.
- No new migration touches the audit log's view or the platform's tables of customers and plans.

## Commands

- `pnpm test packages/server/test/module-views packages/server/test/procedures/inbox.test.ts packages/server/test/isolation/inbox.test.ts packages/server/test/assistant`: exit 0, 40 files, 1,826 tests passed
- `node tools/verify.mjs --only typecheck`: exit 0
- `node tools/verify.mjs --only lint`: exit 0
- `node tools/verify.mjs --only check`: exit 0

`pnpm verify` was not run, as asked. Nothing was committed; the merge is still open.

Deviations: point 2 under "Changed" was not named in the task. It is what the view gave beyond its twin.

Skipped: none.
