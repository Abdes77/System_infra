STATUS: DONE

# TWS5S03: the business profile and its pictures

- `4541_knowledge_profile.sql`, `4542_knowledge_images.sql`; both tables in `TENANT_TABLES` (`restore`), the counts (55 `restore`), the
  Drizzle definitions, the row factories and `client-role.extras.json`, each directly after `knowledge_items`.
- `packages/knowledge/src/profile/fields.ts`: the types, `PROFILE_FIELDS`, `parseProfileValue`; exported at the end of the package's index.
- `packages/server/src/knowledge/profile.ts`: `saveProfile` (the only writer), `readProfile`, `readImages`, `KnowledgeImage`.
- The text `knowledge_profile_invalid`; `ar-XB.json` written by its script.

## Done when

1. `Verify: exit 0`: see the last section.

2. `pnpm db:migrate && pnpm db:migrate`: first run `applied tenant/4541_knowledge_profile.sql`, `applied tenant/4542_knowledge_images.sql`,
   `migrate: ok, 2 file(s) applied`; second run `migrate: ok, 0 file(s) applied`. `pnpm check:migrations`: `migrations ok: 150 migration
   files`. `pnpm check:db-access`: `db-access ok: 4237 files outside packages/db`.

3. `pnpm test packages/knowledge/test packages/server/test/knowledge/profile.test.ts packages/db/test`: `Test Files  118 passed (118)`,
   `Tests  3233 passed (3233)`. In `profile.test.ts`:
   - every pair of origins, 4 by 4, with a value and with null: "a value from %s over one from %s follows the order of origins", "null from
     %s over a value from %s"; a field cleared before anything filled it, then a value from each origin
   - two first writes at once: "merges two first writes at one moment into one row", "lets one of two first writes at one moment pass when
     both expect no profile", "meets a row that was inserted after it looked ...". With the branch for a lost insert replaced by a throw
     (put back afterwards) exactly these three failed, so they do reach it
   - a stale version: "refuses a stale version, also when nothing would change"
   - another tenant: "never reads or writes the row of another tenant" (row, audit rows and events of the other tenant compared)
   - no value in the audit row or the event: the first case compares whole audit details and payloads and searches them for the values

4. `Rule 14:` looked for a language tag check, an e-mail check and an address check. All exist: `Intl.getCanonicalLocales`, `zod`
   (`z.email`, `z.url`, `z.uuid`, `z.iso.datetime`). Nothing was written, copied or added for them; no new package.

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended with `verify: ok`.

Reused: `commitChange`; the pattern "nothing to write" and `sameValue` of the settings store; `cleanLine`; `KnowledgeConflictError`; the
test support of the knowledge store.

Deviations:
- `saveProfile` answers `kept` beside `version` and `profile`, as the brief's text asks (its signature line leaves it out). `version` is null
  when nothing was written and there is no profile.
- Also exported by `@erp/knowledge`: `ProfileFieldName`, `PROFILE_ORIGINS`, `PROFILE_INVALID` (the store needs them).
- Limits the brief leaves open, and what counts as "nothing changed" (the time alone does not), are three lines in `docs/DECISIONS.md`.
- The audit detail's `from` is a map from field to origin, since one save can hold fields of several origins.

For later steps: `logoId` is not checked against `knowledge_images` on writing (TWS5S05 leaves out a logo that is hidden or gone).
`readImages` has no limit and orders by age; the limit of 100 and the order for readers are TWS5S05's.

Skipped: nothing.

## Verify

Verify: exit 0 in 1932 s

One full run (62,570 tests passed, 48 skipped, 0 failed).
