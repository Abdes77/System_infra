# TWS5S04 · The list of readers, the setting `ai.sends` and `mayLeave`

## Outcome

Who asks decides what is given, and that is written in code: a closed list of readers (Q45.504), one setting of the tenant's administrator
about what leaves for an AI provider, and one function that puts the two together (Q45.505). TWS5S05 reads facts with it.

1. **`packages/server/src/knowledge/readers.ts`**, the list. Seven readers, one exported constant each, and `KNOWLEDGE_READERS` (a frozen array):

| Constant, key | speaksTo | toModel | Who |
| --- | --- | --- | --- |
| `websiteReader`, `website` | public | true | the automation that builds a site |
| `replyReader`, `reply` | public | true | replies to leads; also `coreFacts`, `retrieveKnowledge`, `lookUpFactsTool` |
| `advertisingReader`, `advertising` | public | true | advertising |
| `finderReader`, `finder` | public | true | letters of lead finding |
| `assistantReader`, `assistant` | members | true | the assistant of a signed-in member |
| `searchReader`, `search` | members | false | `knowledge.search`, whose answer a person reads on a screen |
| `extractReader`, `extract` | public | true | turning pages into facts (what it makes is public) |

   **A reader is an object of this file, not a shape.** `KnowledgeReader` is an interface, so TypeScript accepts any object of that shape;
   the check is therefore at run time and by identity:
   - `defineKnowledgeReader(r)` copies the three fields, freezes, records the object, refuses a key that is taken or not `^[a-z][a-z_]{0,31}$`,
     another `speaksTo` or a `toModel` that is no boolean. The list is closed at the end of the file: a later call throws, so no
     request, setting or row can add a reader. It is exported for the type of the contract; other tracks add one line to this file.
   - `assertKnowledgeReader(reader: unknown)` throws `UnknownKnowledgeReaderError` (new in `errors.ts`, `code 'knowledge_unknown_reader'`)
     unless this very object is in the list: a key as text, an object written by hand, a spread copy with another `speaksTo`,
     `JSON.parse(JSON.stringify(r))`, `Object.create(r)` and `undefined` all throw. The error names no input.
   - There is no function that finds a reader by a key: nobody can take one from data. Say so in the file's header.
   - The header also says: **`searchReader` is for a person's screen; what it gives never enters a prompt.** An assistant that answers with facts uses
     `assistantReader`, also when its action is called like the procedure. An automation that turns files marked internal into facts registers a reader of its
     own (`members`, `toModel: true`): `extractReader` is for public pages only.
2. **`packages/server/src/knowledge/settings.ts`** (imports only `@erp/settings-registry`, as `shell/settings.ts`): module `knowledge`, key `ai.sends`,
   `f.choice` of `off`, `public`, `all`, default `public`, `scopes: ['tenant']` (no staff preset or plan decides what leaves a company),
   `tenantEditable: true`, labels and a help text in the catalog. The help says: off = no fact goes to the AI and the website is not turned into
   facts; public = facts for everyone; all = internal facts too, only for the assistant your own people use. Add it to `MODULE_SETTINGS`
   (`settings-module/modules.ts`), to the list of `modules.ts` imports in `test/settings-module/registry.test.ts` (a list that grows; each
   declaration file is checked there), and run `pnpm settings:docs`.
   An administrator sets it with the existing `settings.module.set`; no new procedure.
3. **`packages/server/src/knowledge/may-leave.ts`**, the one place that decides:

```ts
export type MayLeave = 'nothing' | 'public' | 'all';
/** What this reader may be given at this setting. Pure. */
export function mayLeaveAt(sends: AiSends, reader: KnowledgeReader): MayLeave;
/** The setting in force, read in the caller's transaction (one query, so it can also be a sub-select of a larger one). */
export function readAiSends(tx: TenantReadTx): Promise<AiSends>;
export function mayLeave(db: TenantDb, reader: KnowledgeReader): Promise<MayLeave>;
```
   | | `off` | `public` | `all` |
   | --- | --- | --- | --- |
   | public, to a model | nothing | public | public |
   | members, to a model | nothing | public | all |
   | public, no model | public | public | public |
   | members, no model | all | all | all |

   - The row is `tenant.module_settings` (`module 'knowledge'`, `key 'ai.sends'`), read directly and not through the settings reader, whose preset
     layer costs two platform calls and does not apply here. No row or a tombstone (`cleared_at`): `public`.
   - **A live row that is not one of the three words is `off`**, with one `console.warn` naming tenant and key: when it is not clear
     what may leave, nothing leaves. (The settings screen shows the default with an issue in that case; say so in the header.)
   - `mayLeave` calls `assertKnowledgeReader` first. The feature key is not its matter: `readKnowledge` checks that.

## Read

- `autobuild/steps/TWS5-common.md`; `docs/HOWTO.md` "Declare a module setting"
- `packages/server/src/shell/settings.ts`; `packages/server/src/settings-module/{modules,store}.ts`; `packages/server/test/settings-module/{registry.test,fixtures}.ts`
- `packages/server/src/knowledge/errors.ts`; `grep -n -A8 '"navigation": {' packages/i18n/locales/en.json` (the shape of labels and help)

## Owns

- the three new files, `errors.ts` (one class), the lines named in item 2, `docs/SETTINGS.md` (generated), catalog keys `knowledge.settings.*`
- new tests `packages/server/test/knowledge/{readers,may-leave}.test.ts`

## Do not change

- `resolver.ts` and `store.ts` of the module settings; `retrieve.ts`; the recorded answers.

## Interfaces

- Provides `assertKnowledgeReader`, the constants, `mayLeaveAt` and the SQL of the setting to TWS5S05; `mayLeave(db, extractReader)` to TWS5S07 and later to TWS11 and TWS16.

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server/test/knowledge/readers.test.ts packages/server/test/knowledge/may-leave.test.ts packages/server/test/settings-module packages/server/test/procedures/settings-module.test.ts` passes: every forged reader of item 1, the closed list, all 7 readers by 3 settings plus no row, tombstone and a broken row, tenant A's setting never used for tenant B, the setting written through `settings.module.set` by an administrator and refused to a member
- `node tools/checks/settings-docs.mjs` passes (docs/SETTINGS.md is the generated text)

## Out of scope

- Reading facts (TWS5S05); calling `mayLeave` before the extraction (TWS5S07); the text of playbooks (track TKNW2 has its own key).
