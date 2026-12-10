# TINBS02 · Record types, the binding, and the inbox's system store

## Outcome

Conversations, messages and leads are records of the CRM template, and the inbox finds them by
its own keys and from then on only by ids. Three parts:

1. **Record types** in `templates/crm/objects/` (labels as language maps, storage `json`, fixed
   ids of design 4.2):
   - `inbox_conversation.json`: type `0190f200-0000-7000-8000-000000036001`, label field
     `subject`; fields `...0361NN` in this order: 01 `subject` text required, 02 `channel` choice
     (`email`, `whatsapp`, `messenger`, `instagram`, `widget`, `test`; indexed), 03
     `customer_name` text, 04 `customer_email` email, 05 `customer_phone` phone, 06 `status`
     choice (`open`, `pending`, `closed`; required, indexed), 07 `assignee` user indexed, 08
     `last_message_at` dateTime indexed, 09 `last_message_preview` text, 10 `lead` reference to
     the lead type (required, indexed, `onDelete: block`).
   - `inbox_message.json`: type `...036002`, label field `preview`; fields `...0362NN`: 01
     `conversation` reference to `inbox_conversation` (required, indexed, `onDelete: cascade`),
     02 `direction` choice (`in`, `out`; required), 03 `author` choice (`customer`, `member`,
     `ai`, `system`; required), 04 `author_user` user, 05 `body` longText, 06 `preview` text, 07
     `sent_at` dateTime (required, indexed), 08 `kind` choice (`text`, `media`, `location`,
     `reaction`, `other`), 09 `email_subject` text.
   - `lead.json` (owner's decision of 10 December 2026: every conversation belongs to exactly one
     lead, the person; the design reserved this type and id for TINB4, which now extends it):
     type `...036003`, key `lead`, label field `name`; fields `...0363NN`: 01 `name` text
     required, 02 `email` email indexed, 03 `phone` phone indexed, 04 `channels` multiChoice
     (the six channel keys; indexed), 05 `last_message_at` dateTime indexed, 06
     `last_message_preview` text, 07 `last_direction` choice (`in`, `out`), 08 `assignee` user
     indexed. TINB3 and TINB4 add fields from the next free `NN` of each type.
   - Option ids are the option keys. `roles.json`: each role gets on conversation and message the
     rights it has on `note` (`...000000000105`) and on `lead` those it has on `deal`
     (`...000000000103`). No page, navigation item or layout (builder rule 16).
   Add one line to `docs/DECISIONS.md`: "TINBS02: the lead of a conversation is the CRM type
   `lead` (`...036003`, reserved by design 4.2 for TINB4) created now, not `contact`, because the
   owner's inbox lists leads and TINB4 qualifies the same records; `inbox_conversation.lead` is
   required with `onDelete: block`, so a conversation always has its lead."
2. **Binding** `packages/server/src/inbox/binding.ts`: `INBOX_TYPE_KEYS` (`inbox_conversation`,
   `inbox_message`, `lead`), `INBOX_FIELD_KEYS` (per type key: field key → required field type,
   and for references the type key they must target), `resolveBinding(schema)` → `{ bindings,
   issues }` with issue codes `inbox_type_missing`, `inbox_field_missing`, `inbox_field_type`
   naming the key; `readBinding(db)` reads `tenant.inbox_settings.bindings` and reports
   `inbox_binding_stale` (with the key) when a bound id is gone from the published schema;
   `bindInbox(db, actor, schema)` stores it through `commitChange` with audit action
   `inbox.settings.bind`. After binding only ids are used: a renamed label or key changes nothing.
3. **System store** `packages/server/src/inbox/records.ts`: `inboxRecords(db, tenantId)` →
   `{ store, bindings }` (design 11; the db argument is the job's `ctx.db`), the only inbox file
   that imports `@erp/records/system`; its store refuses (throws) any type id other than the three
   bound ids. Adding it is a frozen contract change (design 7): add
   `packages/server/src/inbox/records.ts` to `docs/contracts/permissions.md` §6.1, to
   `packages/permissions/test/contract/system-importers.allow.json`, and to the exact list
   asserted in `packages/permissions/test/contract/system-importers.test.ts` ("the allow-list holds
   exactly …"; its title's count follows). Then `pnpm contract:record` and the record lines at the
   end of `docs/DECISIONS.md` as `docs/HOWTO.md` "How to change a frozen contract" says (clause
   `permissions.md §6.1`, reason: jobs of the inbox write records as the system, as
   `usage-sweep.ts` does; review `autobuild/reports/TINBS02.review.md`).

## Read

- `docs/design/part-36.md` D1, D2, 4.2, 7, 11; `autobuild/SPEC.md` QINB.2–QINB.4, QINB.19A
- `docs/HOWTO.md` "Add a record type to the CRM template", "How to change a frozen contract"
- `templates/crm/objects/note.json`, `deal.json` (shape), `roles.json` (first role)
- `packages/server/src/usage-sweep.ts` lines 1–70 (how a system store is built)
- `packages/permissions/test/contract/system-importers.test.ts` (first 70 lines)
- `packages/config/test/templates/templates.test.ts` (its CRM assertions, lines 155–220)
- `packages/config/src/diff.ts` `planUpgrade` (signature, lines 195–215)

## Owns

- `templates/crm/objects/inbox_conversation.json`, `inbox_message.json`, `lead.json`, `roles.json` (additions)
- `packages/server/src/inbox/binding.ts`, `packages/server/src/inbox/records.ts`
- `packages/server/test/inbox/binding.test.ts`, `packages/server/test/inbox/records.test.ts`
- `packages/config/test/templates/templates.test.ts` (the CRM type list grows by the three keys:
  the test states the template's types, which this step changes), `packages/config/test/templates/crm-inbox-upgrade.test.ts` (new)
- The frozen clause: `docs/contracts/permissions.md` §6.1 (one path added),
  `packages/permissions/test/contract/system-importers.allow.json`,
  `packages/permissions/test/contract/system-importers.test.ts` (the expected list only),
  `tools/contract-frozen.json` (by `pnpm contract:record`), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every other frozen file (`packages/*/test/contract/**` but the two named, `docs/contracts/**`
  but §6.1); `e2e/**`; `templates/crm/objects/navigation.json`, `pages.json`.

## Interfaces

- Provides `INBOX_FIELD_KEYS`, `resolveBinding`, `readBinding`, `bindInbox`, `inboxRecords` to
  TINBS07, TINBS09, TINBS11, TINBS17 (design 11).

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/config/test/templates packages/server/test/inbox/binding.test.ts packages/server/test/inbox/records.test.ts` passes:
  the template parses, `stackIssues` is empty; `crm-inbox-upgrade.test.ts` plans an upgrade from
  the CRM doc without the three types to the full doc (`planUpgrade`, a tenant layer with an own
  field on `deal`) with no issue and the three types `added`; binding cases: each issue code with
  its key, a renamed label still binds the same ids, a removed field gives `inbox_binding_stale`,
  the reference target check; the system store throws on an unbound type id
- `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts` passes
- `node tools/checks/frozen.mjs` exits 0 and `docs/DECISIONS.md` ends with the record lines and the lead line
- `pnpm check:no-crm-code` passes

## Out of scope

- The procedures `inbox.settings.get` / `bind` (TINBS11); writes of records (TINBS07).

## For the reviewer (independent: you did not see the work)

This changes permissions (a new importer of the policy that switches them off) and a frozen
contract. Check that `records.ts` is the only inbox importer, that its store cannot be used for
any other type id (also not through a reference or `getMany`), that the binding can never point a
write at a type the tenant did not bind, and the role rights. List each changed frozen file by its
full path in your report. Then add one line at the end of `autobuild/FABLE_OWED.md`: `- [ ]
TINBS02: independent review of permissions.md §6.1 (inbox/records.ts as system importer) and the
binding, done on Opus at high; Fable second look owed`.
