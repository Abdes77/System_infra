STATUS: DONE

About this report: the orchestrator deletes a step's report when it issues a new attempt, so the text of attempt 2 was gone when attempt 3 began. This one is written anew from what is in the working tree: the code, the tests, `docs/DECISIONS.md`, `autobuild/handoff/TWS8/NOTES.md` and the saved output of the runs of 31 December 2026 (`.tmp/TWS8S01a-*.out`). Attempt 3 ran no test and changed nothing but this file. The last change to code or tests was at 22:41:05 UTC; each run below says when it began, and where it is older than that.

## Done when

1. **The new tests pass.** `pnpm test packages/server/test/sites/entries packages/server/test/isolation/site-entries.test.ts packages/db/test/sites-tables.test.ts packages/db/test/tenant-tables.test.ts` (22:41:22, final code): `Test Files 6 passed (6)`, `Tests 144 passed (144)`. Where each part is proven:
   - Each check of the table: `sites-tables.test.ts`, as the owner, as `erp_client` and as `erp_admin`. Each refusal of the guard as `erp_client` and as `erp_admin`, with `on conflict do update` among them: `store.test.ts`, "the guard of the table".
   - 20 at once with one command are one row, 20 with 20 commands are 20 rows; a killed transaction (`pg_terminate_backend`) leaves nothing and the command stays free: `store.test.ts`, "storeEntry".
   - With `fakeVisitors()`: a withdrawal before, during (two connections, both orders) and after `storeEntry`, the last in each of the four states; `closeEntry` of a granted entry ends `denied` and empty; the table refuses a `failed` row that says `granted`: `store.test.ts`. With `all` nothing is left of visitor and landing address. Without `all` the entry is `denied`, its landing address is cut by `cutLanding` and the visitor's id stays, as `clearOutcomeVisitor` does for outcomes.
   - 200 rounds of a withdrawal against a release and a close at the same time: no deadlock.
2. **`phoneForms`:** `keys.test.ts`, in the same run: the three ways of writing +46 70 123 45 67 give one key and one form to write, the two of 070-123 45 67 another one, a text with letters gives null.
3. **A marked value is in `answers` and `landing` alone:** `store.test.ts`, "what a stranger wrote", in the same run. It looks through every tenant table, the audit, the outbox, the console and the errors, one of them a failed check of the database.
4. **Isolation:** `packages/server/test/isolation/site-entries.test.ts`, in the same run: another tenant and another site of the same tenant reach no entry; one command id in two tenants is two entries.
5. **`pnpm test packages/db/test packages/config packages/server/test/sites`** (22:48:05, final code): `Test Files 355 passed (355)`, `Tests 8104 passed (8104)`.
6. **`pnpm kpi:k1 --gate`** (ended 23:07:23, final code): `K1: 0 leaks (5100 cases, 0 failed; tenant tables covered 172 of 172; tenant procedures covered 378 of 378; tenant jobs covered 85 of 85)`, exit 0. It wrote `autobuild/kpi.json`.

Also run:

- `pnpm typecheck` (ended 22:44): `65 successful, 65 total`. `pnpm lint` (ended 22:45): no error, 61 warnings and 45 infos. `pnpm check` (ended 22:47): `check ok`.
- Tests that name a changed file, first run (22:09:35, before the last changes of the code): 110 files, one red, `packages/server/test/export/export-secrets.test.ts`, whose list of left-out columns lacked the two new ones. The two lines were added.
- The second run (22:57:52, final code; `export-secrets.test.ts` among its 67 files): `Tests 3 failed | 1046 passed (1049)`. The three are in `packages/server-admin/test/lifecycle/archive.test.ts`, which this step did not touch. That file alone was red twice more (23:07:40 and 23:07:48, 3 of 18 each) and then green (18 of 18) in a run whose own clock said 18:08:09 while the file was written at 23:08:16 UTC. So it was green with another clock or time zone and the same code. The cause was not established; see "For the chain session:".
- Not run by this step: the whole `pnpm verify` and the ten parts of the package tests, which belong to the track session and the gate.

Measured as `NOTES.md` asks, recorded in `docs/DECISIONS.md`: a look by `person_keys` as `erp_client` over 365,000 entries of one tenant takes 62 to 126 ms with two parallel workers, 132 to 272 ms in one process, by the length of the messages. The saved output of that measurement no longer exists.

Used: existing code only, no new package and no copied file. `visitorNow` and `cutLanding` (sites/visitor.ts); `normalizeEmailKey` and `normalizePhoneKey` (inbox/leads-resolve.ts, which rests on `libphonenumber-js`, MIT, and loads nothing of auth/ or billing/); `normalizeValue` (`@erp/records/model`) for phone and date; `sha256Hex` (server/src/hash.ts); `newId` and `writeEvent` (`@erp/db`); `tenant_fn.protect`; `limitOr` (`@erp/config`). Models: migration 4506 for the table, 4504 for the guard, `clearOutcomeVisitor` for `clearEntryVisitor`, `SiteOutcomeError` for `EntryError`.

Deviations:
- `personKeys` uses no secret: SHA-256 over a label, the tenant, the kind and the value, instead of `mac(counterKey(), …)`. Decided in `autobuild/handoff/TWS8/NOTES.md`, "Decided for TWS8S01a", point 1.
- No GIN index on `person_keys` (the same, point 2): row security keeps the operators of arrays out of an index for the app's role.
- One check more than the brief lists, `site_entries_keys_answers`: no keys without answers (the same, point 1). The local databases that had applied 4510 got the same change and the new checksum; 4510 is merged nowhere.
- `releaseEntry` refuses an outcome of another website, and `storeEntry` a command that made an entry of another website of the tenant (both `invalid`).
- An error of the database leaves the writer as its code and the name of the constraint, because the driver's error carries the row.
- Changed outside "Owns", each because a list names every limit, key or column: `packages/i18n/locales/en.json` and `ar-XB.json` (the name of the new limit in the staff app), `packages/api-contract/test/contract.test.ts` (the new feature key), `packages/server/test/export/export-secrets.test.ts` (the two columns left out of the export).

Skipped: none. The step has no live check.

Refused: none in attempt 3. Attempts 1 and 2 left no record of a refused command that attempt 3 could find; their own reports are deleted.

Other tracks' files: all of TWS1.
- `packages/server/src/sites/register.ts`: the import of `clearEntryVisitor` and `onConsentBack('entries', clearEntryVisitor)`, before `outcomes`.
- `packages/server/src/sites/index.ts`: one export statement with the names of `entries/index.ts`.
- `packages/server/test/sites/register.test.ts` and `seams.test.ts`: the expected key `consent:entries`. `packages/server/test/sites/store.test.ts`: the expected limit `sites.entries_day`.

For the chain session:
- The look by `person_keys` can take more than 200 ms in one process (up to 272 ms, above). `NOTES.md` accepts it and names the way out, two ordinary indexes in a migration 4511 (0.1 ms). It points to this report for their text, and that text was lost with the report of attempt 2. Most likely they are one B-tree index on `(tenant_id, (person_keys[1]))` and one on `(tenant_id, (person_keys[2]))`, asked with `=`; this was not measured again, so measure it as `erp_client` before 4511 is written.
- `packages/server-admin/test/lifecycle/archive.test.ts` is not in the brief's list of tests that are red now and then. To repeat it: `pnpm test packages/server-admin/test/lifecycle/archive.test.ts`; it was red at 22:57 and 23:07 UTC on 31 December 2026. Whether it is red at other times was not tried.
- `node autobuild/ab.mjs next` deletes the report of the attempt before. A retry that is only to correct a report needs a copy of it kept elsewhere.
