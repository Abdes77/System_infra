STATUS: DONE

Verify: exit 0 in 1684 s

New: `packages/server/test/assistant/grounds.test.ts`. It runs all 81 `read` rows (17 name their records, 12 are `overflow`, 52 are `none`) as the owner of tenant A of the isolation world. No `grounds` was wrong, so no product code changed.

## Done when

- **`pnpm test packages/server/test/assistant` passes**: 8 files, 218 tests passed, 15.0 s. `grounds.test.ts` alone: 83 tests passed, 12.0 to 12.5 s by vitest's own duration (one world, calls in groups of 8).
- **The two faults make the test fail** (tried by hand, put back):
  - `records.list` naming its rows without the first one: 1 failed, `records.list`: "holds the record ..., which it does not name" and "holds the value "... record" of a record it does not name".
  - `records.totals` as `none`: 1 failed, `records.totals`.
  - Also tried: all 12 `overflow` rows as `none` at once: 11 fail. The one the test cannot see is `schedule.slots` (free times made from bookings; it holds no id and no text of one). It stays `overflow` by hand.
- **Rows changed, exceptions, `none` list**: below.
- **Phases**: `node tools/verify.mjs --only typecheck` exit 0 (26 s), `--only lint` exit 0 (5 s), `--only check` exit 0 (81 s).
- **Full `pnpm verify`**: exit 0; 1587 files and 62534 tests passed, 26 files and 48 tests skipped. Log `.tmp/verify-TAS8S07ar.log`. After it only this report was written.

## What the test checks

- Per row: `ok: true`, no empty answer and no empty list at the top of it; each id of a record (in a longer text, a key or a base64url cursor too) named under its type; each named id a record of that type. Rows with a `limit` run a second time with `limit: 1`, so that cursors are there. A row that names records must name one at least.
- Added to the brief: a text that only records hold (it carries the tenant's name) asks for a record that holds it. This finds values and titles, not only ids.
- `records.totals` runs besides the registry's input grouped by a link field and by the name field: the registry's plain count holds no id and could not fail as `none`.
- The rows run are compared with the registry and with the contract; no number is written by hand.

## Rows whose `grounds` changed

None.

## Exceptions (the list `EMPTY` in the test: lists that are empty in a right answer)

| Row | Lists | Reason |
| --- | --- | --- |
| `formulas.check` | `issues` | the formula is right; an issue is a code |
| `inbox.ai.settings.get` | `issues` | the stored settings are valid |
| `inbox.settings.get` | `issues` | the binding fits the record types |
| `print.preview` | `notices`, `strictProblems` | the template draws without a problem; the row is `overflow` |
| `settings.module.get` | `issues` | the stored settings are valid |
| `workflows.check` | `issues`, `features` | the workflow is right; both hold codes and keys |

No row is excepted as a whole. A listed list that gets filled fails the row. `billing.preview` runs with an input of the test (`INSTEAD`): the registry's plan is not for sale in this world, so the seed makes a plan and a subscription at the Stripe stand-in.

Seeded in the test: links between records and one whose target was removed (a cause in the history), a field computed on read, a computed-field state, own domains, currencies, a working set with a record id in its filter, a connector call with one in its path, an OAuth state, a mail with a reference, a sender, a second staff access, duplicates of a unique field, an import error, a print notice, a portal user tied to a record.

## The known case (link fields)

16 linked ids stay unnamed, in `records.list`, `get`, `search`, `history`, `inbox.conversations.list`, `get`. The test takes one only as the value of a link field of a named record, with the field's own target type.

## The `none` list, checked by hand

Method: the output schema of all 52, and the handler where the schema left a doubt (marked *). None holds a record id or a record's value.

- Billing, plan, limits: `billing.plans`, `billing.preview`, `billing.status`, `limits.status` (a count of records, no value)
- Configuration: `builder.versions`, `design.settingsGet`, `formulas.check`*, `formulas.functions`, `formulas.plans`*, `formulas.status`* (the error is a code), `settings.module.get`, `workflows.list`, `workflows.check`*, `workflowHooks.list`, `print.templates`
- Connections, domains, mail: `connections.list`, `connections.types`, `connections.oauth.status`, `domains.list`, `portalDomains.list`, `emailDomains.list`, `emailSenders.list`, `emailSettings.get`, `emailSuppressions.check` (answers about the address it was given)
- Files and jobs: `files.pending`* (only files no record holds), `print.outputGet`*, `print.outputList`* (the title is the page's; the record's name is only in the file name of the download), `records.importStatus`* (row numbers, field keys, codes)
- Inbox, knowledge, schedule: `inbox.ai.settings.get`, `inbox.channels.list`, `inbox.settings.get`, `knowledge.items.list`, `knowledge.search`, `knowledge.sources.list` (facts are no records), `schedule.settings.get`
- Money: `money.context`, `money.currencies.list`, `money.entities.list`, `money.rates.list`, `money.rates.table`
- People and the user: `me.get`* (counts of approvals and notifications), `members.list`, `people.list`, `org.groupsList`, `org.membershipGet`, `org.unitsList`, `notifications.defaultsGet`, `notifications.prefsGet`, `offline.devices`, `offline.devicesAll`, `portalSettings.get`, `staffAccess.list`

For the reviewer to weigh: `formulas.plans` could carry a record id only if a builder typed one as text into a formula (`id & "" = "..."`; a link field cannot be compared with a text). I read that as text a person wrote, like a note, and left the row `none`.

## Deviations

- Link fields are not named instead (brief, point 2): `grounds` gets the output and the input, not the schema, and naming the target would hide an answer for good from a user who may read the row but not the linked record. Line in `docs/DECISIONS.md`, with a second one on counts.
- The records are read as the owner of the tables with the tenant set (`asTableOwner` of the world), not as the database superuser; it sees every record of A, removed ones too. The test fails if a type keeps its records in a table of its own, since it reads only the one record table.

Wrong classes found: none.

Reused (rule 15): `createWorld`, `refresh`, `asTableOwner`, `entryOf`, `tenantProcedures`, `tenantRows`, `callAs`, `insertSql`, `recordTablesOf`, `publishedSchema`, `contextOf`, the Stripe stand-in and `testPlan`. No search for existing code: the step is platform-specific (rule 14).

Skipped: none.
