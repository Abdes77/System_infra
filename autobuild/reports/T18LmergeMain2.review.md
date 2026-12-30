# Review: T18L, merge of main at 5656e4d24a

Independent review of merge 74f0961c0 (parents 55521e792, the track, and 5656e4d24a, main; base 79c123d8e) and of 924d754f0, which changes one record line. The reviewer did not make the merge.

**Verdict: the merge is right. No changes needed.** This review changed no product, test or document file; it wrote only this report.

## The contract files

`docs/contracts/permissions.md`, compared word by word:

| Compared | Result |
|---|---|
| 803e26ab (track, 1bfbc2523) and 41d8bd72 (main at 4117a9995) with 49753e65 (55521e792) | What 49753e65 adds to 41d8bd72 is exactly what 803e26ab adds to their common base eacd8273: §6.1 (four importers and the sentence on `systemReads`) and §6.2 (nine becomes thirteen, and the paragraph of the ledger files). What it adds to 803e26ab is exactly what main added to that base. Nothing else. A plain three-way merge of these texts reports a conflict, so this rests on the comparison of words in both directions. |
| 49753e65 and 60e3fab8 (main at 5656e4d24a) with 06babf68 (now) | A three-way merge over 41d8bd72 has no conflict and gives 06babf68 byte for byte. Main's part is §5.9, "Public links". |

- §6.2 says thirteen; `system-importers.allow.json` holds thirteen, and main did not change that list.
- `docs/contracts/records.md` (e5250b2c) and `docs/contracts/tenancy.md` (280f46c8) are the track's versions. Main's are still those of the base (05d2d008, 14235770).
- The record line changed by 924d754f0 says what is true.

## Findings

None of severity high, medium or low. Two notes, no action:

1. **Note.** Whether a portal role or a public link may read ledger records is the administrator's choice, as for invoices; no rule forbids it. The tests of public links have no case with a ledger type. The answer below is from reading.
2. **Note.** Some runs with two test files ended with "close timed out after 10000ms" after all tests had passed. The cause was not looked for.

## 1. The seven files in conflict

- `docs/DECISIONS.md`: every line of both sides is there as often as it should be; the one new line is the merge record.
- `contract.test.ts`: `ledger.core`, `portal.links`, `automations.trials` and `automations.replay` are in the list; the title was combined.
- `board/definition.test.ts`: `columnDropId` stays, and `boardNeeds` comes from `needs.ts` as main moved it.
- `tenant-tables.test.ts`: 68 restore, 71 keep, 76 keep in all, nine guard. These are the sums of both sides.
- `harden-bill.test.ts`: main's version. It makes the same repair as the track's and asserts no less.
- `contract-frozen.json`: main's hashes, with the track's for records and tenancy and the new one for permissions.
- `tools/seed/index.mjs`: `seededTypes` and `nordic` are both there, and `nordic` is seeded through `seededTypes`.

## 2. Files both sides changed

34 files. A count of every distinct line (base, both parents, result) shows none lost or doubled, apart from the resolved places above. A file only one side changed is identical to that side. The code and test files of the 34 were read as diffs of both sides, some long ones only in part: `FieldForm.tsx` and `model.ts` of the schema editor, `features.ts`, `feature-keys.ts`, `schema/tenant.ts`, `tenant-tables.ts`, `client-role.extras.json`, `tenant-rows.ts`, `delete.ts`, `export-columns.ts`, `testing.ts`, `billing/support.ts` and the two of `ads-wire-google`. The long documents (`ARCHITECTURE.md`, `HOWTO.md`, `RUNBOOK.md` and the like) were compared by lines only.

## 3. What fits only by text

- **Public links and the portal** (by reading): a link's policy is made for every published type, so ledger types are closed unless a rule ties them to the linked record. `posted_by` has type `user`, so it is hidden with the other fields that name a member. A link's policy is read-only, and the creator must cover the role and hold `export`.
- **Closed lists:** main's `portal_links` and `automation_units` and our five tables are in the table list, the export columns, the grants and the row factories.
- **Closing and reopening a workspace:** reopening is refused once removal has begun. What `retain` writes before that, now the chart of accounts too, removes nothing of the workspace.
- **Retained files:** main adds no kind, so the check of 1806 is complete.
- **Main's new checks:** a search of the track's lines in the areas of `neutral-words` finds none of its words, and no track file there names a model call or a schedule. The checks themselves were not run.
- **Option ids with dots:** `intake-setup/ops.ts` still has its own pattern without dots. It tests only the ids of new options; main did not change it.

## 4. Migrations

Ours: tenant 1800 to 1805, platform 1806. Main's: tenant 2001 and 4402, platform 4400, 4401 and 5980 to 5989. No number twice. No function is replaced by both sides: `tenant_fn.ledger_entry_balances` is ours alone, `platform.billing_subscription_state` main's alone. Main's applied on top of ours in the local test databases.

## What was run

`node tools/checks/frozen.mjs --reviewed`: passes (54 files) with a first draft of this report in place; before that it failed only because the report was missing. `biome check` on 11 merged files: clean.

Test files, one or two at a time, all passed:

- `db`: `tenant-tables`, `contract/client-role`
- `api-contract`: `contract`; `blocks`: `board/definition`, `link-config`
- `builder`: `schema-editor/model`, `schema-editor/schema-editor`, `page-editor/page-editor`
- `config`: `templates/templates`, `integration/crm-roles`; `permissions`: `contract/system-importers`
- `records`: `owner/callers`, `documents/system-read`
- `server-admin`: `lifecycle/ledger-accounts`, `lifecycle/export`, `lifecycle/line`, `tenants/reopen`, `restore/record-version`, `restore/outside`, `export-delete/export-delete`
- `server`: `voice/harden-bill`, `ledger/roles`, `procedures/portal-links`, `procedures/portal-links-ends`, `procedures/portal-users-roles`, `procedures/builder-portal-roles`, `procedures/inbox-admin`, `assistant/screens`, `assistant/grounds`, `billing-stage/matrix`, `isolation/part-14`, `isolation/client-role`
- `tools`: `seed/nordic`, `seed/crm-seed`, `test/vitest-projects`, `checks/test/neutral-words`

## What remains to be run

Not allowed on this machine now: typecheck, lint, `pnpm check` (with main's `neutral-words` and `automations-registered`), the whole `pnpm verify`, and the browser and accessibility suites. The seed itself (`pnpm seed` with `nordic`) was not run either.
