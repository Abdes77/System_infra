STATUS: DONE

# TINBS02: Record types (conversation, message, lead), the binding, the inbox system store and its frozen clause

## Done when

- `pnpm verify` exits 0. I ran it in full in the background: `verify: ok`, `Test Files 662 passed | 14 skipped (676)`, `Tests 25363 passed | 23 skipped`, exit 0.
- `pnpm test packages/config/test/templates packages/config/test/integration/crm-roles.test.ts packages/server/test/inbox/binding.test.ts packages/server/test/inbox/records.test.ts` gives `Test Files 5 passed (5)`, `Tests 43 passed (43)`. The tests cover:
  - The template parses and `stackIssues` is empty (`templates.test.ts` "parses and is sound as a layer"). The CRM type list now has the eight types (`templates.test.ts`, `crm-roles.test.ts`).
  - `crm-inbox-upgrade.test.ts` runs `planUpgrade` from the CRM doc without the three types (a tenant layer with its own field `x_source` on `deal`) to the full doc. It gets `issues: []`. The `added` items are exactly the three record types and their fields. The only other items are the three roles, as `changed`. The tenant's own field is kept and the upgraded stack is sound. The same file checks the fixed ids, keys, field types, options and label fields, and the role rights: note's rights on conversation and message, and deal's actions without a `fields` map on lead.
  - Binding cases in `binding.test.ts`:
    - `inbox_type_missing` with `inbox_message`, and `lead` named once.
    - `inbox_field_missing` with `inbox_message.sent_at`.
    - `inbox_field_type` with `lead.email` and `inbox_conversation.last_message_at`.
    - The reference target check: `inbox_conversation.lead` pointed at deal, and `inbox_message.conversation` pointed at lead or with no target.
    - A renamed label, published through the tenant's draft, still binds the same ids. Renamed keys change nothing (`staleKeys`).
    - A field removed from the published configuration (`op: 'remove'` of `lead.phone`, published) gives `inbox_binding_stale` with `lead.phone`.
    - `bindInbox` writes through `commitChange`: one audit row `inbox.settings.bind`, the outbox event, and the version goes up on a rebind. A refused bind writes nothing.
  - System store cases in `records.test.ts`:
    - Not bound gives `inbox_not_bound`.
    - The three types are written and read as the system (the audit row has a null user and `request_id` `inbox`).
    - All nine methods throw `InboxTypeNotBoundError` for the deal id, the note id, a random id, `''` and the upper-cased lead id. That covers `list`, `get`, `totals`, `labels`, `getMany`, `create`, `update`, `remove` and `history`, and no deal is written.
    - A query object whose getter shows one type id to the check and another to the store cannot reach another type.
    - The bindings are frozen.
    - A stale binding gives `inbox_binding_stale` with its key.
- `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts` gives `Test Files 1 passed (1)`, `Tests 10 passed (10)`.
- `node tools/checks/frozen.mjs` gives `frozen ok: 52 frozen files match the manifest` (exit 0). `docs/DECISIONS.md` ends with the three `CONTRACT 2026-12-10` record lines from `pnpm contract:record`. Each names its clause, its reason (jobs of the inbox write records as the system, as `usage-sweep.ts` does) and the review `autobuild/reports/TINBS02.review.md`.
- `pnpm check:no-crm-code` gives `no-crm-code ok: 768 files`.

## What was built

- Three new record types in `templates/crm/objects/`, each with the fixed ids of design 4.2 and 13 L1, labels as language maps, `json` storage, option ids equal to their keys, and field order `NN*10`:
  - `inbox_conversation.json`. Field id `...036110` is left free for TINB3's `ai_state`. `lead` is required, indexed, `onDelete: block`.
  - `inbox_message.json`. `conversation` is required, indexed, `onDelete: cascade`.
  - `lead.json`.
- `templates/crm/objects/roles.json`: additions only. Each role gets its note rule on types `...036001` and `...036002`, and on `...036003` its deal rule's four actions with their `when` conditions (no `fields` map). There is no page, navigation item or layout.
- `packages/server/src/inbox/binding.ts`:
  - `INBOX_TYPE_KEYS`.
  - `INBOX_FIELD_KEYS`: field type, plus `target` for references.
  - `resolveBinding(schema)` returns `{ bindings, issues }`.
  - `staleKeys(bindings, schema)` compares ids only.
  - `publishedSchema(tenantId)`.
  - `readBinding(db, schema?)` returns `{ bindings, stored, issues }`.
  - `bindInbox(db, actor, schema)` uses `commitChange` with action and topic `inbox.settings.bind`. On issues it raises `ValidationError` `{ path: key, code }` and writes nothing.
- `packages/server/src/inbox/records.ts`: `inboxRecords(tenantId, options?)` returns `{ store, bindings }`.
  - It opens `getTenantDb(tenantId)` itself and is the only inbox file that imports `@erp/records/system`.
  - It throws `InboxBindingError` (`inbox_not_bound` / `inbox_binding_stale`) when there is no usable binding.
  - Its frozen store wraps all nine methods and throws `InboxTypeNotBoundError` for any type id other than the three bound ids, before the record store is called. Queries are copied with the checked id.
- Frozen clause:
  - `docs/contracts/permissions.md` §6.1 has the path added, and the §6.2 count goes from six to seven.
  - `packages/permissions/test/contract/system-importers.allow.json` has the path.
  - `packages/permissions/test/contract/system-importers.test.ts` has the exact list and the title's count.
  - `tools/contract-frozen.json` was rebuilt by `pnpm contract:record`.

Changed frozen files (full paths):
- /home/user/System_infra/docs/contracts/permissions.md
- /home/user/System_infra/packages/permissions/test/contract/system-importers.allow.json
- /home/user/System_infra/packages/permissions/test/contract/system-importers.test.ts

## Deviations

- **permissions.md §6.2.** Its sentence "holds exactly these six entries" now says seven, as the test title's count follows. The record line names §6.1 and §6.2. The brief names only §6.1, but leaving "six" would make the contract contradict itself.
- **`packages/api-contract/src/schemas/config.ts` (outside Owns).** `resolvedFieldSchema` gains an optional `onDelete`.
  - Without it, `config.resolved` stripped the template's new delete rules, and `packages/server/test/procedures/role-apps-unchanged.test.ts` failed for admin, sales and viewer: the answer no longer equalled `resolveConfig`.
  - It is an optional output addition, which the API check allows. Draft inputs are unchanged.
  - Still open, existing before this step: `unique` and `autoNumber` are also missing from that output schema, and the `builder.draftApply` body schema strips all three options. This is worth a later step.
- **`packages/config/test/format/field-options.test.ts` (outside Owns).** It asserted that no existing document has `onDelete`, which the brief makes untrue for the CRM template. It now asserts the exact delete rules per document: the two inbox fields for `template crm`, none for every other document. Its other assertions are unchanged. This is stricter than dropping the line, and the reason is in `docs/DECISIONS.md`.
- **Optional options parameter.** `inboxRecords` takes an optional second argument `{ schemaOf, requestId, now }`, as `usage-sweep.ts` takes `schemaOf`. The design 11 signature `inboxRecords(tenantId)` works unchanged.
- **`readBinding` returns more than the brief names.** It returns `stored` besides `bindings` and `issues`, for TINBS11's settings answer. It takes an optional schema and defaults to the published one.
- **Whole schema, not just the three types.** The system store is built on the tenant's whole published schema, with the guard in the wrapper. That way a `block` reference from another type to a lead still blocks its removal (`links.ts` reads block fields from the schema). The guard covers every method, but a tenant-defined formula field on a bound type could compute a value from a record of another type. Those are values of the bound type's own row, read in system context.
- **Search for existing code (rule 14).** None was done. This step is platform-specific (binding, record store, permissions), which rule 14 exempts. Nothing was copied.
- **Screens (rule 16).** None were built. Line for `autobuild/UI_DEFERRED.md`: `| TINB | TINBS02 | CRM pages and navigation items for conversations, messages and leads (list, detail, form); the generic record screens reach them meanwhile | records.list, records.get, records.create, records.update |`.

## Skipped

- No live check belongs to this step, so nothing was skipped and `docs/HUMAN_TODO.md` is unchanged.
- The browser suites (`pnpm test:e2e`, `pnpm test:a11y`) were not run. They are not in `pnpm verify` or in "Done when", and no page, navigation item or screen changed.
