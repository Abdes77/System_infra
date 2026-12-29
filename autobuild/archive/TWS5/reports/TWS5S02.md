STATUS: DONE

# TWS5S02: every fact says who may know it

- `packages/db/migrations/tenant/4540_knowledge_items_audience.sql`: `audience` (default `public`), `taken_at`, the check on the
  audience and the wider check on the origin, both `not valid`. `4543_knowledge_items_validate.sql` validates both.
- `knowledgeItems` in `packages/db/src/schema/tenant.ts`: the two columns and the two checks.
- `packages/server/src/knowledge/items.ts`: `KNOWLEDGE_AUDIENCES`, `KnowledgeAudience`, `KnowledgeItem.audience` and `.takenAt`,
  the origins `file`, `public`, `answer`, `audience?` in create and update, the refusal `knowledge_invalid_audience`, the audit detail.
- `knowledgeOriginSchema`, the labels `knowledge.origin.{file,public,answer}`, the text of `knowledge_invalid_audience`; `ar-XB.json`
  written by its script.

## Done when

1. `Verify: exit 0`: see the last section.

2. `pnpm db:migrate && pnpm db:migrate`: first run `applied tenant/4540_knowledge_items_audience.sql`,
   `applied tenant/4543_knowledge_items_validate.sql`, `migrate: ok, 2 file(s) applied`; second run `migrate: ok, 0 file(s) applied`.
   `pnpm check:migrations`: `migrations ok: 148 migration files`.

3. `pnpm test packages/db/test/knowledge-tables.test.ts packages/server/test/knowledge packages/server/test/procedures/knowledge.test.ts`:
   `Test Files  9 passed (9)`, `Tests  269 passed (269)`. The cases:
   - an insert without the columns is `public` and null: "give the defaults of the design" (the factory row names neither column)
   - a wrong audience and an unknown origin refused by the database (23514): "knowledge_items refuses an unknown audience",
     "... an empty audience", "... an unknown origin"; a null audience is refused too (23502); every valid value is accepted
   - both constraints validated (`pg_constraint.convalidated`): "are validated by 4543"
   - create, update and refusal through the store, and the audit detail with and without an audience: "createItem stores the
     audience ...", "updateItem changes the audience as an edit of a person ...", "refuses an unknown audience before anything is written"
   The existing cases that compare whole audit details, and the 126 recorded answers of TWS5S01, pass unchanged.

4. `pnpm check:contract`: `contract ok: 10 exports in range ..., 660 procedures compared`.

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended with `verify: ok`.

Reused: `commitChange`, the validators and the test support of the knowledge store; the pattern `not valid` then `validate` of 3723.
Nothing generic was needed, so no package was searched for (rule 14).

Deviations: none. One line in `docs/DECISIONS.md`: naming the audience a fact already has is still an edit; `null` is refused.
`docs/ARCHITECTURE.md` (the "Tables" paragraph of the knowledge base) still lists the three old origins; it is outside this step's
"Owns" and was left as it is.

Skipped: nothing.

## Verify

Verify: exit 0 in 1861 s

This was the second full run (62,389 tests passed, 48 skipped, 0 failed). The first ended with `exit 1 in 2084 s`: two cases
outside the track went over their time limits (`request-path.test.ts` 5,009 ms of 5,000; `inbox/ai/kpi.test.ts` p95 8,040 ms of
8,000). Both files pass alone; they are rows TWS5-02-1 and TWS5-02-2 of `autobuild/FINDINGS.md`. No code changed between the two runs.
