# TWS5S02 · Every fact says who may know it: columns, store and origins

## Outcome

Each row of `tenant.knowledge_items` says whom it is for and when it was read (Q45.501). Facts that exist, and facts written without
naming an audience, are `public`: they are used in replies to leads today. Two migrations, the Drizzle definition, the store. Procedures
come in TWS5S08, reading by audience in TWS5S05.

1. **`packages/db/migrations/tenant/4540_knowledge_items_audience.sql`** on a live table, next to app code that does not know the columns:
   - `add column audience text not null default 'public'` and `add column taken_at timestamptz` (a constant default: no rewrite);
   - `knowledge_items_audience_check check (audience in ('public', 'internal')) not valid`;
   - drop `knowledge_items_origin_check` and add it again, `not valid`, with `manual, website, import, file, public, answer`.
   `not valid` checks every new row and scans nothing, so the file holds its lock for a moment only. No index here.
2. **`packages/db/migrations/tenant/4543_knowledge_items_validate.sql`**: `validate constraint` for both. A file of its own, because each
   file is one transaction: inside 4540 the scan would run under 4540's exclusive lock (as `3723` does on a small table); alone it blocks
   neither reads nor writes. The numbers 4541 and 4542 belong to the next step; the migrator applies any file not yet applied.
   Old app code inserts rows without the columns and gets `public` and null: prove it with a case.
3. **Drizzle**, `knowledgeItems` in `packages/db/src/schema/tenant.ts`: the two columns and the two checks as the migrations leave them.
   The table exists already: `TENANT_TABLES`, the row factory and `client-role.extras.json` need nothing.
4. **Store**, `packages/server/src/knowledge/items.ts`:
   - `export const KNOWLEDGE_AUDIENCES = ['public', 'internal'] as const; export type KnowledgeAudience`; `KnowledgeItem` gains `audience`
     and `takenAt: Date | null`; `KnowledgeOrigin` gains `file`, `public`, `answer`.
   - `CreateItemInput.audience?` (default `public`) and `UpdateItemInput.audience?` (left out: unchanged). Anything else is refused:
     `{ path: 'audience', code: 'knowledge_invalid_audience' }`, before a row is written.
   - A change of the audience goes through `updateItem`, so it counts as a person's edit (`edited_by`): no crawl touches the fact again.
     `changed` in the audit detail then holds `'audience'`.
   - The audit detail of a create or an update that named an audience also holds `audience: <the value in force>`; without it the
     details stay exactly as today (existing cases compare them whole). TWS5S09 reads this value after a restore: do not rename it.
5. **Lists that name the origins**: `knowledgeOriginSchema` in `packages/api-contract/src/contract/knowledge.ts` (an answer that may name more
   values passes `pnpm check:contract`) and the labels `knowledge.origin.*` in the catalog ("From a file", "From a public page",
   "Answered by the business"); the text of `knowledge.error.knowledge_invalid_audience`.

## Read

- `autobuild/steps/TWS5-common.md`
- `packages/db/migrations/tenant/3701_knowledge_items.sql`, `3723_schedule_connector_calls_source.sql`; `packages/db/src/schema/tenant.ts` lines 1652 to 1710
- `packages/server/src/knowledge/items.ts`; `packages/server/test/knowledge/items.test.ts` lines 60 to 260; `packages/db/test/knowledge-tables.test.ts`
- `docs/HOWTO.md` "Add a migration"

## Owns

- the two migrations; `knowledgeItems` in `schema/tenant.ts`; `packages/server/src/knowledge/items.ts`; `knowledgeOriginSchema`; the catalog keys above
- added cases in `packages/db/test/knowledge-tables.test.ts` and `packages/server/test/knowledge/items.test.ts`

## Do not change

- `extract.ts`, `model.ts` (another track rewrites them; a website fact gets the defaults), `retrieve.ts`, every applied migration, the recorded answers.

## Interfaces

- Provides the columns, `KnowledgeAudience`, `KnowledgeItem.audience` and `.takenAt` to TWS5S05 and TWS5S08, the audit detail to TWS5S09.

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm db:migrate && pnpm db:migrate` and `pnpm check:migrations` pass
- `pnpm test packages/db/test/knowledge-tables.test.ts packages/server/test/knowledge packages/server/test/procedures/knowledge.test.ts` passes: an insert without the columns is `public`; a wrong audience and an unknown origin are refused by the database; both constraints are validated (`pg_constraint.convalidated`); create, update and refusal through the store; the audit detail with and without an audience
- `pnpm check:contract` passes

## Out of scope

- The profile and pictures (TWS5S03); `audience` in the procedures (TWS5S08); any index (TWS5S12 measures first).
