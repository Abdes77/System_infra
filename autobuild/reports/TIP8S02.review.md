# TIP8S02: review

One problem found and repaired. The migration, its triggers, both functions and their grants needed no change.

## Found

1. **Low, repaired: the wrapper `layer_versions` could answer with an error that repeats the input.** An id with a zero character or half a surrogate pair failed in the cast `$1::text::jsonb`, before the function ran. The caller got PostgreSQL's own error (`22P05` or `22P02`) with the text of the pins in its `where`, not `INVALID_PINS`; seen with a test of my own on the local database. The brief and tenancy section 3 ask for a fixed text that repeats nothing of the input.
   - `packages/db/src/platform-api.ts`: an id that is no uuid is sent as null, which the function refuses with `INVALID_PINS`. The order of the refusals stays: 41 entries are `TOO_MANY_PINS` whatever they hold.
   - `packages/db/test/layers.test.ts`: one case more, `layer_versions: an id no JSON text of the database can hold is refused with the same fixed text`.
   - `docs/DECISIONS.md`: one line in the section of track TIP8.

## Read and found right

- **Triggers.** The guard of 0002 compares no columns and runs before the new trigger (by name), so a published row keeps its `23001` for `manifest` and `pack`. `for share` on the template's row conflicts with a change of `kind` in both directions. The writers I found by a search of `packages/server-admin/src` (`template-store.ts`, `change-sets.ts`) and `tools/seed/templates.mjs` take the template's row `for update`, or an advisory lock, before they write a version; I saw no new deadlock there.
- **Functions.** Definer, stable, `pg_temp` last, types with their schema. In the catalog of `erp_test` the grants of both equal those of `template_version` (`erp_client`, `erp_admin`, nothing for public). Published versions only; `offered_to`, `archived_at` and drafts do not leave them; no tenant id goes in or comes out.
- **Allow list.** The two entries in `client-role.allow.json` alone are enough: `client-role.test.ts` joins that list with `client-role.extras.json`.
- **Tests.** None was weakened; the changes to existing test files only add. The threat model row says what the functions reach.

## Changed frozen files of the step

The builder changed these three; I read each change and changed none of them myself. Each only adds, and each has its record line in `docs/DECISIONS.md`.

- `docs/contracts/tenancy.md`: two rows in section 3; they say what the functions do.
- `packages/db/test/contract/client-role.allow.json`: two `EXECUTE` entries.
- `packages/db/test/contract/platform-api.test.ts`: both names in the list of functions and one case for each.

No path under `protect` was changed by the review.

## Run after the repair

- `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: 0, 0, 0; `pnpm check` once more after the line in `docs/DECISIONS.md`: 0.
- One vitest run of `layers.test.ts`, `contract/platform-api.test.ts`, `contract/client-role.test.ts`, `packages/db/test/security`, `platform/tables.test.ts` and the isolation tests `platform-api.test.ts` and `client-functions.test.ts`: 2118 passed, 0 failed. By title over all these files: `layer_versions:` 11, `latest_layer:` 5, `kept apart:` 7, `existing rows:` 2. Slowest test of `layers.test.ts`: 122 ms.
- `pnpm db:migrate` on the three targets: 0 files applied on each. `migrations ok: 284 migration files`; `frozen ok: 59 frozen files match the manifest`.
- Not run, as the brief says: a whole `pnpm verify`. The builder's exit 0 is from before this repair. `pnpm kpi:k1` was not run again either; no SQL function changed.
