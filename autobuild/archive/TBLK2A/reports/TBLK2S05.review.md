# Review of TBLK2S05 · recordView, with inbox.leads

Two problems found and fixed, one of them a way to learn a hidden field. One matter outside this step went to the chain session.

1. **High. The hidden time of the last message was in the rows under another name.** A person from whom the company hides `lastMessageAt` got `lastInboundAt` for every lead when they sorted by name. Where the customer wrote last, the two are the same time (`inbox/ingest.ts` writes one value to both). The builder's test looked for a time in the cursors only, and its helper expected `lastInboundAt` in this person's rows. Now a joined column can be tied to a column of the record (`hiddenWith` of `join`): it is in `hidden` and in no row when that one is hidden or not bound. `inbox.leads` ties `lastInboundAt` to `lastMessageAt`. A wrong name in `hiddenWith` ends the start of the server. Tests: no time in any row or cursor of this person (red before the fix), one for the maker, one for the wrong names.
2. **Low. A record's id could be answered as a person.** The maker compared classes of values, and `user`, `reference`, `orgUnit` and `legalEntity` are one class; so are `multiChoice`, `multiReference` and `attachment`. A `user` column bound to a `reference` was answered, against the step's own decision that another kind of value counts as not bound. `inbox.leads` was safe, as its binding checks the types; a later view might not be. For ids and lists of ids the types now have to be the same. New test.

Changed: `packages/server/src/module-views/record.ts`, `packages/server/src/procedures/views/inbox.ts`, `packages/server/test/module-views/{records.test.ts,inbox.ts,twins.test.ts}`, one row of `docs/ARCHITECTURE.md`, two lines in `docs/DECISIONS.md`.

In `twins.test.ts` the check "a hidden column has no value in the twin" now skips `lastInboundAt`: it is no field of the record, and the test adds it itself from the seeded state. The fields it held before are still held.

No frozen contract file, `tblk1.sh` or `tblk2.sh` is changed by the step or by this review. No file was copied from elsewhere.

## Checked by reading, no change needed

- **Reads of records beside the store**: none. One `ctx.store.list`; `leadStates` reads the inbox's own table, only for the ids of that page.
- **Filter and sort**: hidden, unbound, unmarked, joined and unknown names are refused by `readQuery` with the same words before the store is asked. The names are put into field ids only after that.
- **`where`** is joined by `and`; by a hidden column it is refused, never left out.
- **The cursor**: the view's fingerprint covers filter, sort and params; the store checks its own inside. It holds only values of the columns sorted by, which this person sees.
- **Hidden fields** come from the policy and the schema the store was made with, by the rule the store uses.
- **Errors**: no text of the store is passed on. `QUERY_LIMIT` carries the type and a field id, as in the twin; the store names only fields this person sees.
- **The binding** is kept per request context, so it does not outlive a call of the assistant or a request.
- **The assistant**: `tellRecords` is set anew in each `runAction`; a handler that told nothing is `overflow`.
- **The builder's deviations** are sound, `null` for a lead without channels among them.

## For later steps

- S09: `viewCases` should expect `lastInboundAt` in `hidden` together with `lastMessageAt`.
- S16: the HOWTO should say to set `hiddenWith` when a joined value repeats a field of the record.

## Commands

On the final code:

- `pnpm test packages/server/test/module-views`: 6 files, 202 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; 61 warnings and 45 infos in lint, as before
- `leads-unread`, `leads-resolve`, `inbox/records`, `isolation/inbox`, `isolation/procedures`, `isolation/procedures-2`, `billing-stage`, `tools/modules`, `packages/api-contract`: 29 files, 1,823 passed

Before the last run of the formatter, which changed line breaks only:

- `procedures/inbox.test.ts`, `packages/server/test/assistant`, `packages/module-registry`, the contract test, `isolation/procedures-valid`: 40 files, 1,901 passed

`pnpm verify` was not run, as the brief says.
