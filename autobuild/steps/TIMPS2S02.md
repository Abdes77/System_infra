# TIMPS2S02 · Three questions about records, for jobs

## Outcome

`@erp/records` answers three questions the undo asks, none with a value of a record: does anything point at this record, who wrote it after a given version and which fields, and which of these ids are still live records.

## Read

- autobuild/SPEC.md Q40.160, Q40.163; docs/design/part-40-core.md C19 and the last paragraphs of 5.6
- packages/records/src/store/links.ts lines 1 to 262 (`LINK_TYPES`, `blockedBy`, `fieldsTargeting`); `tableOf` and `jsonRecordTable` in `store/get.ts`; `store/written.ts` whole (the form of a question for jobs); `changedSince` in `store/history.ts`
- packages/records/test/links/{delete-rules-fixture.ts,delete-rules.test.ts}; packages/records/test/written.test.ts (both layouts, both storages)

## Owns

- packages/records/src/store/{links.ts,written.ts} (new functions), packages/records/src/index.ts (their exports)
- packages/records/test/links-pointed.test.ts, packages/records/test/writes-since.test.ts (new)

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/{sources,documents}/**`, `packages/jobs/**`: other tracks'. No file
  `load.ts` or `preview.ts` in `packages/server/src/intake/`: track TIMPS, built at the same time.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED), `apps/**`, `docs/design/**`, `autobuild/UI_DEFERRED.md`.
- `blockedBy`, the delete rules, `changedSince`, `writtenBy` and `untouchedSince` keep their behaviour and their callers.

## Interfaces

All three are for jobs, never for a procedure's answer: they ask nothing about who may see the records. They use only `read` of `db`, so that a caller inside a transaction passes `{ read: (fn) => fn(tx) }`, as settle.ts does with `writtenBy`.

```ts
export async function isPointedAt(db: Pick<TenantDb, 'read'>, schema: SchemaView, typeId: string, recordId: string): Promise<boolean>
export async function liveAmong(db: Pick<TenantDb, 'read'>, schema: SchemaView, typeId: string, ids: readonly string[]): Promise<Set<string>>
/** A write of a record after a version: no value of it. */
export interface LaterWrite { version: number; action: 'create' | 'update' | 'delete'; cause: HistoryCause['kind'] | null; fields: string[] }
export const WRITES_SINCE_MAX = 1000;
export async function writesSince(db: Pick<TenantDb, 'read'>, typeId: string, recordId: string, version: number): Promise<LaterWrite[]>
```

**`isPointedAt`** (links.ts)
- As `blockedBy` without its test for `onDelete: 'block'`: fields of `LINK_TYPES` whose `targetTypeId` is the type, of every type of the published `schema`, over `tenant.record_links` joined with `tableOf(from)`, live rows only.
  Share the query with `blockedBy` (one private helper that takes the fields); do not write it twice.
- Itself is left out only for the **same type**: a record of another type may have the same id. An unknown type or a malformed id is `false`, without a query.

**`liveAmong`** (links.ts): the ids that are live records of the type, one query through `tableOf`; malformed ids and an unknown type give nothing. The store does not check the target of a reference when it is set, so the undo must ask before it writes an old one back.

**`writesSince`** (written.ts): the history rows of the record with `version` greater than the given one, oldest first, at most `WRITES_SINCE_MAX` (a caller that gets so many treats the record as changed).
- Field ids with `jsonb_object_keys` **in the statement**: no value leaves the database. Fields the person may not see, and fields that left the type, are in it: that is why `store.history` cannot answer this.
- `cause` is `link` (a delete rule), `number` (the fill of a numbered field, `store/numbering.ts`) or null. A restore raises the version and leaves no row: a gap is no write.

Traps: a pointing type or field that the schema no longer has does not count, although its link rows stand. `tableOf` throws outside a tenant transaction: resolve it inside `read`. Ids go as JSON (`jsonb_array_elements_text`), as in `blockedBy`. One query per pointing type, ended at the first hit.

**Tests**, each in both record layouts with a `json` and a typed type on each side.
`links-pointed.test.ts`: nothing points; one `reference` and one entry of a `multiReference`, each with `block`, `clear`, `cascade` and no rule: true; the pointing record deleted: false; the reference emptied: false; only itself: false; a record of another type with the same id: true; a field that left the schema: false;
another tenant's record: false; unknown type, malformed id: false; inside a transaction of the caller, which sees its own uncommitted pointer. `liveAmong`: live, deleted, another type's id, another tenant's, a malformed one, none.
`writes-since.test.ts`: a create, updates and a delete with their field ids; a hidden field is named and no value is; version 0 and the last version; a gap as a restore leaves it (raise the version by SQL as `written.test.ts` does); causes `link` and `number`; 230 versions; the cap; another tenant's, another type's record.

## Done when

- `node autobuild/steps/timps2-gate.mjs beside packages/records/test/links-pointed.test.ts packages/records/test/writes-since.test.ts packages/records/test/written.test.ts packages/records/test/links` exits 0
- `node autobuild/steps/timps2-gate.mjs fences` exits 0

## Out of scope

- Any caller (S03, S04). Any change of a frozen clause: `docs/contracts/records.md` stays as it is, the functions are added exports.

## Your checks and your full run

- `pg_ctlcluster 16 main start` first. `node autobuild/steps/timps2-gate.mjs beside <test files>` runs `pnpm test` of them **beside** one lane of typecheck, lint and check, as `pnpm verify` does. That is the only thing that runs side by side: never two
  vitest processes, and never anything beside `red`, `green`, `kpi:*` or a whole verify (4 CPUs, 15 GB, one test database). Leave out no test or check to save time.
- When all of "Done when" holds, start the whole verify detached as your **last command**:
  `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S02 > .tmp/timps2/start-TIMPS2S02.log 2>&1 &`
  Then write autobuild/reports/TIMPS2S02.md (first line `STATUS: DONE`) and end. **Do not wait for the run and do not write a `Verify:` line**: the gate waits for the run, judges it and writes the line. After the start change no file but your report: the run is judged
  by a hash of all files taken before and after it. A tree that already passed is not run again, so start it in every case.
- A red run is a red step. Before a test is called chance, its log and the database's (`/var/log/postgresql/`) are read; then the run may be started again on the same files, and the report says why.

## Note for the reviewer

You did not see the work being built. Run the step's own tests and try to break them: take a condition out, see a test fail, put it back; a condition no test holds gets a test.
Never wait for a whole `pnpm verify` and never read one. The review report lists what you ran, what you tried and what you only read. As your **last command**, before you write it, start the `run` of the section above (detached, the same command):
it does nothing when you changed nothing, and else the gate waits for it.
