# TWS5S08 · Procedures: the audience of a fact, and the profile

## Outcome

An administrator can mark a fact as internal and keep the business profile, through the API (Q45.501, Q45.502). No screen.

1. **Facts.** In `packages/api-contract/src/contract/knowledge.ts`: `knowledgeAudienceSchema = z.enum(['public', 'internal'])`; `knowledgeItemSchema` gains
   `audience` and `takenAt` (nullable text); the inputs of `knowledge.items.create` and `.update` gain `audience` (optional). `itemOut` answers both, so every
   answer repeats which audience the fact has. `knowledge.search` keeps its answer: four fields, no audience.
2. **Profile.** `knowledge.profile.get` (`effect: 'read'`) and `knowledge.profile.update` (`effect: 'change'`), meta like `itemAdmin`: feature `knowledge.core`, scope
   `tenant`, grant `customize`. The feature key `knowledge.profile` belongs to TWS11 and does not exist yet: do not create it.
   - `get` → `{ version: number | null, fields: { [name]: { value, from, url, at } } }`: fields that are there; `version` null before the first write.
   - `update` `{ expectedVersion: number | null, fields: { [name]: value | null } }` → the same as `get`. Every field is optional, null clears it. **The
     input has no `from`, `url` or `at`**: the handler sets `from: 'person'`, `url: null`, now. Errors: `VALIDATION` (`path` `fields.<name>`), `CONFLICT`.
   - The shapes are written with `z` in the contract file (it may import only `@erp/knowledge/categories`); a type-level check in the server's test holds
     them equal to `BusinessProfile`. `hours` is an object of the seven days.
   - Handlers thin, over `readProfile` and `saveProfile`, in the style of the file (`guarded`). No person's id in an answer.
3. **Where to add.** In the contract, in `procedures/knowledge.ts` and in `packages/server/test/isolation-inputs/knowledge.ts`: `profile` between `sources` and `items` (TKNW2 adds
   `playbook` behind `items` and behind `search`). In `reads` of `packages/server/test/billing-stage/matrix.test.ts`: `knowledge.profile.get` directly after `knowledge.search`.
4. **The lists other checks ask for.** `ADMIN_PROCEDURES` and `ITEM_KEYS` of `packages/server/test/procedures/knowledge.test.ts` (they grow); valid calls in `isolation-inputs/knowledge.ts` (no
   id, `swap: {}`; the valid `create` keeps its input); `TKNW attack 14` in `packages/server/test/isolation/knowledge.test.ts` lists the administrator's procedures: add the two there
   (a member without `customize` reaches neither).

## Read

- `autobuild/steps/TWS5-common.md`; `docs/HOWTO.md` "Set `effect` on a new procedure"
- `packages/api-contract/src/contract/knowledge.ts`; `packages/server/src/procedures/knowledge.ts`; `packages/server/src/knowledge/{items,profile}.ts`; `packages/knowledge/src/profile/fields.ts`
- `packages/server/test/procedures/knowledge.test.ts` lines 60 to 215 and 395 to 500; `packages/server/test/isolation-inputs/knowledge.ts`; `packages/server/test/billing-stage/matrix.test.ts` lines 126 to 170; `packages/server/test/isolation/knowledge.test.ts` lines 1034 to 1070

## Owns

- the contract file and the handlers named above, the lists of item 4, new test `packages/server/test/procedures/knowledge-profile.test.ts`

## Do not change

- The meta of existing procedures; `saveProfile`'s order of origins; the recorded answers; every frozen file; `features.ts`.

## Interfaces

- Provides the procedures to the later screens. Line for `autobuild/UI_DEFERRED.md` in the report (builder rule 16): a fact's audience beside its text; the profile
  field by field with where each value came from; what goes to the AI (`settings.module.get|set`, module `knowledge`).

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server/test/procedures/knowledge.test.ts packages/server/test/procedures/knowledge-profile.test.ts packages/server/test/isolation packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test` passes: each procedure and each refusal; feature off, a member without the grant, a stale version; an input naming `from`, `tenantId` or an unknown field changes nothing for it; a person's value stays when `saveProfile` is called with `from: 'website'`
- `pnpm check:contract` passes

## For the reviewer

Check feature, scope, grant and effect of both procedures, and that no input can say that a value came from elsewhere or name a tenant.

## Out of scope

- Public pages, questions and pictures (TWS11), files (TWS16).
