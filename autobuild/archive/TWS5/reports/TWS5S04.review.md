# TWS5S04: review

No changes needed.

## Checked

- **Readers.** The seven constants, keys, `speaksTo` and `toModel` are those of the brief. The check is by identity: text, a hand-written object,
  a spread copy, a JSON copy, `Object.create`, a proxy, `null` and `undefined` throw, and the error names no input. The list closes at the end of
  the file, readers and array are frozen, and nothing finds a reader by its key.
- **The refusals of `defineKnowledgeReader`** (key taken or malformed, another `speaksTo`, `toModel` no boolean) cannot be reached by a test, since
  the list is closed once the file is loaded. Tried by hand on a scratch copy without the closing line: eleven bad definitions refused, a good
  one copied and frozen.
- **`mayLeaveAt`** against the brief's table, all seven readers at three settings, and a public reader without a model.
- **The row.** `AI_SENDS_SQL` takes the tenant as a bound parameter; module and key are constants of the code. No row and a tombstone are `public`;
  a live row with anything but the three words, a JSON null too, is `off` with one warning that carries tenant, module and key but no value.
  The table's constraint makes an empty value without `cleared_at` impossible. The sub-select can stand in a larger query, as TWS5S05 needs.
- **The setting.** Tenant layer only, editable by the tenant, default `public`, texts in the catalog and the test language, `docs/SETTINGS.md`
  current. Written by an administrator through `settings.module.set`, 403 for a member, and one tenant's row not used for another.
- **`registry.test.ts`**: the import list grew by the new file, which is itself checked; nothing loosened.
- No frozen contract file changed, nothing copied, no new package, no stub, no scope of TWS5S05 or TWS5S07 taken.

## For later steps

- `mayLeaveAt` is pure and does not check its reader: an object without `toModel` would be treated as a screen. TWS5S05 calls it directly, so
  `assertKnowledgeReader` must come first there, as its brief says.
- `settings.module.set` needs the feature `settings.module`. A tenant without it stays at `public` and cannot choose `off` itself; to be
  considered when `knowledge.core` is switched on for a tenant.

## Run

- The step's `pnpm test` command: 7 files, 64 tests passed. `node tools/checks/settings-docs.mjs`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- The full `pnpm verify` was not run again, since no code changed (`TWS5-common.md`); the step's log ends with `exit 0 in 1931 s`.
