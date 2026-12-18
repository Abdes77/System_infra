# TKNWS04 review · Feature keys, catalog, items store

## Problems found

1. **The cap test did not prove the cap (honest tests; medium).** The case "two parallel creates:
   one wins" still passed when I removed `lockActiveItems` from the create path (`roomForOne`).
   The two short transactions ran one after the other, so the test never raced. The store
   itself is correct: under READ COMMITTED, the count runs after the advisory lock, so it sees
   whatever the lock holder committed. But no test caught a regression.
   **Change:** I added the test "a create waits for a write that holds the knowledge lock and
   counts what it committed" to `packages/server/test/knowledge/items.test.ts`. It seeds 499
   facts. One transaction takes the lock, inserts the 500th fact and waits. A `createItem`
   started meanwhile must still be pending after 300 ms. Once the holder commits, the create is
   refused with `{ path: 'items', code: 'knowledge_item_limit' }`, and the tenant holds exactly
   500 facts. With the lock removed this test fails (`expected true to be false`); with it,
   it passes. I kept the original parallel case.

## Checked, no change needed

- **Every write is one `commitChange`.** Each change runs on `getTenantDb` and writes one audit
  row (`knowledge.item.create|update|archive|pin`) and one `knowledge.item.changed` event with
  `{ id }` only.
- **Refusals come before any write.** Input is checked before the transaction starts. The
  version check, the not-found check and the cap count run in `validate`, before `apply`.
- **Lock order cannot deadlock.** Create and restore take the advisory lock first, and restore
  then takes the row lock. Update, pin and archive take only the row lock.
- **Restore counts against the cap.** The fact being restored is still archived when counting,
  so the count does not include it.
- **`edited_by`** is set on a person's update or archive, also on a website fact. A pin does not
  set it. A staff or system actor keeps the earlier value (recorded in DECISIONS).
- **Audit details hold no fact text** (category, origin and pin for a create; names of changed
  fields for an update). The answer is the row in camelCase without `search`, as the brief asks.
- **Tenant boundary.** Every query has `tenant_id = tx.tenantId`, and another tenant's id
  answers not found (tested). There is no join across schemas.
- **No duplicate code (rule 15).** `knowledge_items` has no other store on main. Text and order
  functions come from `@erp/knowledge`. The errors follow the channel store's errors, as the
  brief asks. The test support reuses `grantFeatures`, `inChange` and `unique`.
- **Catalog.** The `knowledge` namespace has the 14 categories, `origin`, `sourceStatus`, the
  six `pageState` values of 3702, and every error code of item 2 (including the 13 gate codes),
  plus the five validation codes. `ar-XB.json` is regenerated, and the namespace was added to
  the i18n test.
- **Feature keys** `knowledge.core` and `knowledge.crawl` start off. The wiring in
  `testing.ts`, `billing/support.ts` and `api-contract/test/contract.test.ts` adds them and
  loosens nothing. That last file is not under `test/contract/`, so it is not frozen. **No
  frozen contract file was changed.**
- **DECISIONS and licences.** `docs/DECISIONS.md` has the brief's two lines, appended at the end.
  `THIRD_PARTY.md` has the row for `items.ts` (owner's own code). Nothing was copied from a
  forbidden source.

## Commands run

- `pnpm test packages/server/test/knowledge/items.test.ts`: 10 passed, about 4 s.
- `pnpm verify`: exit 0. It reports `Test Files 898 passed | 17 skipped`,
  `Tests 32560 passed | 30 skipped` and `verify: ok in 649.0 s`.
