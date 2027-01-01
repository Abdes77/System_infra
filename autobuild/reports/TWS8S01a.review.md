# Review of TWS8S01a: the table of entries and its one writer

Outside `autobuild/` and `docs/` I changed: `packages/db/migrations/tenant/4510_site_entries.sql` (the guard and one check, on the track session's order) with its definition in `packages/db/src/schema/tenant.ts` and its rows in `packages/db/test/sites-tables.test.ts`; `packages/server/src/sites/entries/keys.ts`, `packages/server/src/sites/entries/store.ts` and their tests `packages/server/test/sites/entries/keys.test.ts` and `store.test.ts`. No path of "Do not change" and no frozen contract file.

## Found and repaired

1. **Should: one phone number could have two keys** (`phoneForms`). `(0046) 70 123 45 67` was read as a number without a country code, so its key and the form to write were `0046701234567`. The same number read back from a record has the key of `+46701234567`. S05 starts an erasure from the record's own phone, so it would have missed the entry without an error. `(+46) 70 …` had the right key, but its `search` lacked the form with `00`. Now the number is also read as the record store keeps it. Tests: both ways of writing, and "a number read back from a record has the key it had as typed" for nine numbers.
2. **Should: the guard of 4510 did not keep a withdrawal.** It refused only `consent` back to `granted`, as the brief lists. `denied` could become `unknown`, and a visitor and a whole landing address could be written again into an entry whose consent was withdrawn. No code of the product did so. The guard now also refuses, to `erp_client` and `erp_admin`:
   - any change of `consent` away from `denied`;
   - a `visitor_id` other than the row's own, also a first one on a stored row;
   - in a row that is or becomes `denied`, a `landing` where there was none; and where it was `denied` before, one that is not a beginning of the old one.

   And a new check of the table, `site_entries_denied_landing`, holds for everybody, at every insert and update, also when the statement does not name `landing`: a `denied` row has no `landing`, or one of the cut form.
3. **Minor: an error could still carry what the sender wrote.** When the connection is lost during the insert, the driver fails the whole change with its own error, past the one `ask` throws, and that error holds the parameters in properties that are not enumerable. `ask` now takes `parameters`, `args` and `detail` off it. Test: a second sending of one command waits, its connection is ended, the error is searched for the marked value.

Three lines were added to `docs/DECISIONS.md`.

## About the guard and the check

- **What the functions change in a stored row:** `storeEntry` nothing (it inserts, and on a conflict does nothing); `releaseEntry` state, suspect and outcome; `closeEntry` and `endWithoutLead` consent to `denied`, visitor and landing to null; `clearEntryVisitor` consent to `denied`, and landing to the cut form or null, visitor to null. None is refused. What `storeEntry` inserts as `denied` has passed `cutLanding` in `visitorNow`.
- **The cut form is told by its shape,** a path and `utm_` values alone. That it is a part of the old address cannot be asked: cutting writes some characters anew (`å` becomes `%C3%A5`), and a withdrawal would then fail. About 1.46 million cut addresses, made from random pieces, were put to the same pattern in JavaScript: it took every one. Cutting a second time changed 80 of them, each to a beginning of itself; hence "only shorter".
- **Tests** (`store.test.ts`): each refusal and each change that must pass, as both roles, in all four states, as an `update` and as `on conflict do update` by both unique keys; `denied` beside a whole address that stays as it was, and a new row of that kind; nine landings the check refuses, as the owner and as both roles, and four it takes, as the owner (`sites-tables.test.ts`); and a withdrawal, three times over, of entries with seven odd addresses. In a `failed` row the guard now answers before the check `site_entries_failed_trace`, so the older test expects the guard there, and the check is proven with new rows and with an entry that fails while it holds a trace.
- **Planted faults, in the final form:** the check taken out (13 tests red), the rule "only shorter" taken out (2), made "never another" (3), the rule on a first landing taken out (4). In the form before it, which had the shape in the trigger: the rules on `consent` and `visitor_id` taken out (4 each). All are taken out again.
- **Local databases:** nothing was dropped. `erp_test`, `erp_dev`, `erp_multi_a`, `erp_multi_b` and `erp_moved_tenant` got the new function, the new check and the new checksum, one transaction each. Functions and checks are equal in all five. The tests' setup built a new template database from all migrations, the final 4510 among them.

With repairs 1 and 3 taken out, three tests are red. The repairs are back in.

## Tried, and it held

In scratch test files that are deleted again, on `erp_test`, before the guard was changed: `merge`, `update … from`, emptied answers written again, null in `person_keys` and `consent`, `truncate`, switching the trigger off, `session_replication_role`: all refused to both roles. Delete and insert anew is allowed, as the brief allows a delete. A failed check as either role has no `Failing row contains …`. 150 rounds of a withdrawal at the same time as every function, in both orders of starting, with and without `all`: no deadlock, no `granted`, no whole landing address. The step's own 200 rounds passed with the new guard.

## Runs, on the final code

- `pnpm test packages/db/test/sites-tables.test.ts packages/db/test/tenant-tables.test.ts packages/server/test/sites/entries packages/server/test/isolation/site-entries.test.ts`: 6 files, 159 tests, all passed.
- `pnpm typecheck`: 65 of 65. `pnpm lint`: no error, 61 warnings and 45 infos, as in the builder's report. `pnpm check`: ok.

Before the check of the table was added, and not again since (the gate runs them): all of `packages/db/test` (232 files, 5,461 tests), all of `packages/server/test/sites` with the isolation file (40 files, 669 tests), `pnpm kpi:k1 --gate` (0 leaks, 5,100 cases). `packages/config` passed after repairs 1 and 3; nothing of it changed since.

- Not run: a whole `pnpm verify` (as ordered), and the measurement with 365,000 entries, whose figures were only read.

## Only read

- The diff, migrations 4504 and 4506, `outcomes.ts`, `visitor.ts`, `testing.ts`, the Drizzle definition, the export's columns, the restore kind, the feature key and the limit.
- Callers: `clearEntryVisitor` is called through `register.ts` alone. The other functions have no caller in the product yet; I read what the briefs of S03 and S05 ask of them.
- `afterStored` is called for a `held` entry too: S03 must look at the state before it queues its job.

Refused: none.
