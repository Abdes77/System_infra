# TIMPVJS04 · Fields and cells: what a row of Jobber means

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS04`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS04`
- `pnpm test packages/server/test/intake/sources`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
No full `pnpm verify` here: the run of TIMPVJS07b covers this step.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Look for a value that can vanish without a notice.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

A pure module that gives the columns of each object and turns a row of Jobber's answer into cells, with nothing lost without a word.

## Read

- autobuild/reports/TIMPVJS01.md ("Jobber facts", "Fields built") and TIMPVJS02.md ("Documents") hold every name, path and number of Jobber with its origin. This brief repeats what
  autobuild/JOBBER_FACTS.md settled; where it differs from a report, **the report wins**, and the difference goes into yours. None of it was confirmed on a current page of Jobber's
- docs/design/part-40-sources.md section 4 ("Rules every source obeys") and the line S10; packages/server/src/intake/sources/define.ts and cells.ts
- packages/server/src/intake/sources/pipedrive.ts, sections "values", "fields" and "rows" (the pattern, not to be changed)

## Owns

- packages/server/src/intake/sources/jobber-fields.ts and packages/server/test/intake/sources/jobber-fields.test.ts (new); `- TIMPVJS04:` lines in docs/DECISIONS.md

## Do not change

Everything else, the schema and the fake of the steps before too. The module calls nothing, holds no state and imports only define.ts, cells.ts, table.ts and types.
Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

Exports for TIMPVJS06 (names may be bettered, the report then says so):

```ts
OBJECTS: ReadonlyMap<string, { changes: 'since' | 'full'; customFields: boolean }>
standardFields(object): SourceField[]
customFieldsOf(object, kind: CustomKind, definitions: readonly JsonObject[]): SourceField[]
cellsOf(object, fields): (row: JsonObject) => Cell[]     // looked up once a page
noticesOf(object, fields, rows): SourceNotice[]
changedAtOf(object, row): string | null
```

**Columns** are the vendor's names, parts joined by `_` (`billingAddress_city`, `amounts_total`, `name_first`); `label` is the column, since Jobber names no labels and none is made up here. `id` comes first. Expected, by object:

| Object | Changes | Columns |
| --- | --- | --- |
| `clients` | since | id, isCompany, companyName, title, firstName, lastName, name, secondaryName, emails, emails_all, phones, phones_all, billingAddress (6 parts), isLead, isArchived, balance, tags, createdAt, updatedAt, jobberWebUri |
| `properties` | full | id, client, name, address (6 parts), isBillingAddress |
| `requests` | since | id, title, requestStatus, source, client, property, contactName, companyName, email, phone, createdAt, updatedAt |
| `quotes` | since | id, quoteNumber, title, message, quoteStatus, client, property, request, amounts (5 parts), discount (rate, type), sentAt, createdAt, updatedAt |
| `quote_lines` | full | id, quote, name, description, quantity, unitPrice, totalPrice, category, taxable, optional, recommended, textOnly |
| `jobs` | since | id, jobNumber, title, instructions, jobStatus, jobType, billingType, client, property, quote, request, startAt, endAt, completedAt, total, createdAt, updatedAt |
| `visits` | full | id, title, instructions, startAt, endAt, allDay, isComplete, completedAt, visitStatus, job, client, property, invoice, assignedUsers, createdAt |
| `invoices` | since | id, invoiceNumber, subject, message, invoiceStatus, issuedDate, dueDate, receivedDate, client, jobs, amounts (8 parts), createdAt, updatedAt |
| `users` | full | id, name (first, last, full), email, phone, status, isAccountOwner, isAccountAdmin |
| `client_notes` | full | id, client, message, createdAt |

A row of `quote_lines` or `client_notes` is the line or note with its parent put beside it by the source: `{ ...line, quote: { id } }`, `{ ...note, client: { id } }`.

- Links (`client`, `property`, `quote`, `request`, `job`, `invoice`) give the id, type `reference` with `refersTo`; `assignedUsers` type `user`. A list of links is the ids joined by `|`; an id with a `|` in it would read as two, so it is left out and the list counts as `list_cut`
- `emails` and `phones` (plain lists): the value marked primary, else the first with a value; `..._all` the whole list as JSON (a list without items is an empty cell, in both columns). `tags`: the labels joined by `|`, a `|` inside one written `/`
- `quoteNumber` and `invoiceNumber` are text, `jobNumber` a whole number. Statuses and kinds are `choice` with the facts' values as options (`label` is the value; `voided` is one of an invoice). A value not in the list is given as it is and counted: `unknown_choice`, with column. `discount_type` and `category` are text, not a choice (F33)
- Money is type `money`, the amount as it comes. No currency was found, so no column pretends one; TIMPVJS06 says `currency_unknown` with the fields
- Times by `isoTime`; a form it does not know stays as it came. `changedAtOf`: `updatedAt` for the five `since` objects; **null for the others**: visits, properties and users have no such field at all, so the caller compares the row itself
- **Counted, with object, and with `column` for a standard field only**: the column of a custom field is a name a person typed at Jobber, a notice holds codes and keys only (define.ts), and the kit refuses a `column` that is no column of the object.
  **A count never costs a row**: only safe whole numbers (`Number.isSafeInteger`) are added and the sum stops at `Number.MAX_SAFE_INTEGER`, since the runner refuses a whole page over one bad count
- Counted are a nested list with `hasNextPage` true (tags, assigned users, jobs of an invoice) `list_cut`, with the column `tags`, `assignedUsers` or `jobs`; the sums of `notes.totalCount` on requests, quotes, jobs, invoices and visits `notes_not_read`, and of `lineItems.totalCount` on jobs, invoices and
  visits `lines_not_read` (these two without a column: there is none). Only for objects whose document asks for the sum (`## Documents`); where it is asked, one that is missing or no safe whole number counts as 1. Where it is not asked there is no notice, and your report names the object for `Left out`. A notice with count 0 is not given: the runner wants 1 or more
- When **no** visit of a page names an assigned user: `assigned_users_unseen`, column `assignedUsers`, the number of visits. Jobber may answer an empty list where the app may not read users, so empty is not "nobody assigned"
- **Custom fields** on clients, properties, quotes, jobs and invoices, after the standard ones. The column is the definition's name (S10), `custom` true. `key` is the definition's id (AREA: `<id>_length`, `<id>_width`). `label` is the bare name; NUMERIC with a unit `<name> (<unit>)`; AREA `<name> (length)` and `<name> (width)`. TEXT (`valueText`) gives `text`; NUMERIC (`valueNumeric`) `number`; TRUE_FALSE (`valueTrueFalse`) `boolean`;
  DROPDOWN (`valueDropdown`) `choice` with its options; AREA (`valueArea`) two numbers, `<name>_length` and `<name>_width`; LINK one `url` column whose value is not asked for, so it stays empty and each is counted `custom_value_not_read`, as is a value of a type not named here
- A value names its definition by its label only (F31). It is matched with the saved custom fields by its kind (`__typename`; the field's `type`, and for AREA the end of `key`) and by the label rebuilt from its own `label` and `unit`, cleaned as the runner cleans a saved label (`cleanText`). **Never by `column`**: `joinFields` may
  rename it (`title_2`, `Color_2`). One that fits no saved field, or two saved fields of one kind and label, is not guessed: `custom_value_unplaced`
- Rows come from outside: a member of another kind than expected becomes its JSON text by `cellOf`, never an error and never an empty cell without a notice; own members only, and a `Map` or own keys for every lookup by id or name: a definition may be called or have the id `__proto__`, `constructor` or `toString`
- A cell is exactly what was read: `=1+1`, `<script>`, U+202E and `javascript:` in `jobberWebUri` pass unchanged. The head of the file says that cells, labels and columns are untrusted text for whoever shows or exports them
- `pnpm check` refuses the bare words deal, contact, company and companies in code and strings of src, documents included; `companyName`, `isCompany`, `contactName` pass. Never build such a word from parts

## Done when

- describes `columns` (all ten lists typed by hand), `cells`, `choices`, `lists`, `custom fields` (through `joinFields`: one named `title`, a NUMERIC with a unit, one name in two kinds, one name twice in one kind), `notices` (each code above, none at 0, none with the name of a custom field, two sums of 9e15 on one page), `hostile values` (names and ids `__proto__`, `constructor`, `toString`; NUMERIC `Size (m)` without a unit beside `Size` in `m`; AREA `Yard` beside NUMERIC `Yard (length)`; an id with `|`; the cells above)
- 0, false and an empty text are told apart; null at every member of every object throws nothing
- 1,000 rows of 500 columns take under 1 s and no regular expression is slow on 100,000 characters, both by **processor time** (`process.cpuUsage`), the best of five; `vi.setConfig({ testTimeout: 60_000 })` is allowed in this new file
- the type check, the tests of the folder and the phases pass

## Out of scope

Calls, cursors, registering the source; tasks, events, products, files, form answers of requests: not read, TIMPVJS10 says so.
