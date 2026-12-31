VERDICT: APPROVED

Read only: `git diff e2e/a11y/formulas.spec.ts` and the code below. No test, browser, server or database command was run, so the seven marks are judged by the code, not seen.

## 1. The cause: right, with one correction
- `readyCache` is keyed by the schema object (packages/records/src/store/computed.ts:112). Only `ready` is kept (:189-200) and a kept answer is not asked again (:156-168).
- `requestSchemaOf` keeps one frozen view per loaded stack when the schema has a computed field and a tagged field, else makes a new one (packages/config/src/server/loader.ts:388-399). `loadPublished` keeps the stack per version (:113-128).
- origin/main has no field tag in templates/crm/objects; this branch has `financial` there (invoice, invoice_line, invoice_tax, product, contact). Both have formulas in quote.json. loader.ts and computed.ts are the same as on main.
- The read in test 2: the record page shows `age` (mode `read`), so it asks `records.computed` WITHOUT field ids (packages/runtime/src/data/formulas.ts:92). `readComputed` then asks the state of every visible `job` field, `parts` included (computed.ts:1675-1690).
- Correction: that page does not show `parts` (its fields: formulas.spec.ts, RECORD_PAGE). So it draws no stale mark and no note; it only reads again every 5 s (same file, :96).

## 2. The new order: nothing less is checked, no new likely flake
- Test 2: no assertion names `parts`; `stored.values` holds none for "Shed", which has no parts. Test 3: all assertions stand. Test 4: `filling` is never kept, so its change to `ready` is seen.
- Nothing keeps `parts` as ready before the hold: `records.get` asks for `save` fields only (computed.ts:310, get.ts:318), the builder canvas has no data (packages/builder/src/puck/env.tsx:45), and the last publish (`showTotal`) is before test 2.
- Only `advanceRows` sets `ready` (computed.ts:1096-1103), called by `formula.recalc` alone. Saving and removing "Shed" starts `formula.recompute`, which writes values and never the state.
- `formula.recalc` is queued by a reconcile with a difference, by a slice, by `formulas.retry` and by the daily pass. The hash does not change and both fields are `ready` before the hold, so the first three do not come.
- Left over: the daily pass (packages/server/src/jobs/formula-reconcile.ts:46, :101) would finish a field held by hand. It runs at stack start and then once in 24 h. This was so before; the held time is now longer by test 2. Negligible.
- The 5 s reads change nothing on the page: `loading` is `isPending`, true for the first read only. The wait (30 s at most) now counts in test 2's 90 s; the jobs have normally ended by then.

## 3. A real product fault: yes, narrow, known, and this track widens it
- Not a way: `formulas.retry` takes `failed` rows only (packages/server/src/procedures/formulas.ts:433). A reconcile sets `filling` only where hash or type differs (computed.ts:1364-1377). A restore empties the hash and publishes a version above every live one in one transaction (server-admin/src/restore/deleted.ts:707, swap.ts:350-400), so each process gets a new object.
- The way that is left: publish B, roll back to A while a `formula.reconcile` that loaded B has not committed. A process reads A's version, finds the old row `ready` with hash A and keeps that. Then the reconcile commits `filling` with hash B, and the next one `filling` with hash A. That process now shows B's or half-calculated values without a mark, and sorts, filters and totals by them, until A's recalculation ends.
- If that recalculation fails for good (`failed`), the process goes on until the next version or its restart. The accepted text does not say this.
- It heals by itself otherwise, and gives nobody a record or a hidden field.
- Known and accepted at T12DS11 (docs/DECISIONS.md:6860; docs/THREAT_MODEL.md, "Added by T12DS13").
- Wider here: on main only workspaces that tagged a field themselves; with this track every workspace on the new CRM template, for its quote totals and all its own formulas.

## 4. The comment: true
- True for this workspace. It leaves out that this holds only for a schema with tags and formulas.

## Findings (none blocks this change)
1. Low, product: record in docs/DECISIONS.md that the accepted T12DS11 race now covers every CRM workspace, and the `failed` case. A repair, if wanted, belongs in computed.ts (for example, let a kept `ready` expire), as its own reviewed change.
2. Low, text: e2e/db.ts:293-296 (`setComputedState`) says to hold a field before it is "sorted, filtered or totalled by". Any list of the type and any `records.computed` counts too; that gap led to this failure.

Open: the T12DS11 race (rollback during a running reconcile) now reaches every CRM workspace; decide whether to repair it, and record it.
