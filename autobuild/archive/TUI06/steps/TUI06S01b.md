Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI06S01b · Foundations 2: hook types, silent paths, limits text, dependency, seeded features

## Outcome

The additive types and small entries that the later steps build on; no page (`autobuild/SPEC.md` QU06.6, QU06.17, sections 2, 4 and 5).

1. **Hook types, additive** (`packages/blocks/src/hooks.ts`):
   - `MoneyRates.rates[code]` gains optional `day`; `RuntimeDataProvider.tsx` `useMoneyImpl` fills it from `rates.table`.
   - `BlockRuntime.hasMoneyRates?: boolean` and the hook `hasMoneyRates(): boolean` (named and built like `hasPeople`): true when
     the workspace has `money.currencies`. It asks nothing of the server. Without the member: false. The provider sets it from `features`.
     (Reason: `useMoney` always asks `money.context`, and a block cannot see features; QU06.6 needs to know before asking.)
   - `CsvImportResult.notices?: { field: string; code: string }[]`, `CsvExportResult.asOf?: string`, and
     `CsvTransfer.jobs?: CsvImportJobs` as under "Interfaces". The provider does not fill `jobs` yet (TUI06S07). Check that `notices` and `asOf` of the API's answer already pass through.
2. **QU06.17** `limits:quota.datasources.calls_month`: "This month's calls to outside systems are used up." with what to do. In
   `apps/client/src/api.ts` the shared interceptor reads `path` of its options (absent in tests: treat as unknown) and does not raise `limits-refused`
   for `QUOTA_EXCEEDED` of exactly `dataSources.rows` and `importSchedules.preview`; the error still reaches the caller; every other path and code
   stays as today, for `api` and the preview clients alike. Correct the comment there ("only a change carries a quota").
3. **Dependency** `@erp/money` in `apps/client/package.json` with the lockfile (`pnpm install`); the import rule already allows it.
4. **Seed**: the override block of the tenant `gallery` in `tools/seed/index.mjs` also turns on `money.entities`, `money.currencies`, `money.packs`,
   `datasources.core`, `imports.scheduled`, `connectors.core`, `connectors.http`, `records.csv` (keep `calendar.view`; one JSON constant used in both
   places of the statement). Check in the registry what each of these needs beside it, and say it in the report.
   The list is one exported constant `GALLERY_FEATURES` in `tools/seed/gallery.mjs`; `tools/seed/gallery.test.ts` asserts its **exact** list of keys (`calendar.view` and the eight above), so that a later change is seen. `connectors.oauth` is not in it.

## Interfaces (used by TUI06S07 and S08)

```ts
export interface CsvImportJob { importId: string; typeId: string; status: 'queued'|'running'|'done'|'failed'|'cancelled';
  rows: number; done: number; created: number; updated: number; failed: number;
  errors: { row: number; field: string | null; message: string }[]; /** the last read failed; reading goes on */ unreachable?: boolean }
export interface CsvImportJobs {
  start(input: { typeId: string; mode: 'create' | 'upsert'; csv: string }): Promise<CsvImportJob>; // rejects with BlockDataError
  cancel(typeId: string): Promise<void>;
  dismiss(typeId: string): void;               // forget a finished one
  current(typeId: string): CsvImportJob | null; // stable snapshot for useSyncExternalStore
  subscribe(listener: () => void): () => void;
}
```

## Read

- `autobuild/SPEC.md` sections 2, 3 (QU06.5, QU06.6, QU06.9, QU06.17), 4 (last paragraph), 5
- `apps/client/src/api.ts`, `apps/client/test/api-limits.test.ts`
- `packages/blocks/src/hooks.ts` 95-225, 590-720, `hasPeople`; `packages/runtime/src/data/RuntimeDataProvider.tsx` 440-480, 935-965, the runtime object
- `tools/seed/index.mjs` 455-480, `tools/seed/gallery.mjs`, `tools/seed/gallery.test.ts`; the feature registry in `packages/config` (what each key needs beside it)

## Owns

- Small entries: `packages/blocks/src/hooks.ts` (and `src/index.ts` for the exports), `RuntimeDataProvider.tsx`, `apps/client/src/api.ts`, `limits:*` in `en.json`, `ar-XB.json`,
  `apps/client/package.json`, `pnpm-lock.yaml`, `tools/seed/{index,gallery}.mjs`
- Tests: `apps/client/test/api-limits.test.ts`, `packages/runtime/test/money/queries.test.tsx` (the mapped rate now has its `day`: follow it), `packages/blocks/test/money/hook.test.tsx`, `tools/seed/gallery.test.ts`

## Do not change

- `packages/blocks/src/blocks/form/`, `packages/blocks/src/blocks/detail/`, `apps/client/src/views/shell.tsx`,
  `packages/ui/src/layout/`, `packages/ui/src/styles.css`, the design packs: other tracks own them.
- No contract, server procedure, permission rule, feature key, migration, frozen test or check. The plan's `protect`
  list restores such files and fails the attempt.

## Done when

- The two silent paths raise no event and still reject; `records.create` and an unknown path with `QUOTA_EXCEEDED` still raise it.
- `hasMoneyRates` is true and false by the feature and makes no call; a runtime without the new members works as before.
- `pnpm test tools/seed` passes with the exact list, and `pnpm seed` run twice leaves the overrides once; the features and what they need are in the report.
- Switching the features on in `gallery` breaks no standing test: `e2e/blocks-form`, `blocks-list`, `rtl` and `skeleton` pass (a check of the plan; about a minute of tests).
- The plan's checks and one full `pnpm verify` exit 0; the report has the `Verify:` line; `docs/DECISIONS.md` your `- TUI06S01b:` lines.

## Working notes

- `pg_ctlcluster 16 main start` before anything that needs the database. Narrow tests first; then one full
  `pnpm verify` in the background to its end (1,100 to 1,800 s here; the gate does not repeat it) and the report line
  `Verify: exit 0 in <seconds> s`. Never a raised limit, a skip, a retry or a loosened test: repair the cause.
- Search the code before writing a generic helper and say in the report what you searched (RULES 14).
- Every choice you make gets one line `- TUI06S01b: ...` at the end of `docs/DECISIONS.md`. No git. Under `autobuild/` you
  write only `autobuild/reports/TUI06S01b.md` (first line `STATUS: DONE`).
- Reviewer: run the plan's checks and the tests of the files you changed; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).

## Out of scope

- The shared screen parts (TUI06S01a); the polling behind `jobs` (TUI06S07); drawing converted amounts (TUI06S05).
