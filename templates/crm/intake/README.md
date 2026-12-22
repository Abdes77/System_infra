# Import data of the CRM template

What an import into this template needs to know beside the record types of `objects/`. The template itself does not read this folder: `tools/seed/template-intake.ts` does.

- `concepts.json`: which field holds which general concept of the header dictionary.
- `profiles/`: one file for each known system, saying what the columns of its export become.
- `fixtures/`: export files as these systems write them, with the values a careful person would want in the records. They measure the profiles.

## Fixtures

No real export file was available. Every person, organisation, sale and text in the files is invented; the domains and telephone numbers are only those set aside for examples and fiction.

| Path in `fixtures/` | What it is |
| --- | --- |
| `types.ts` | The shape of an export, its tables and its expected rows |
| `make/people.ts` | The invented people, organisations, sales and texts. Add to its end; what it gives already must not change |
| `make/frame.ts` | What every maker uses: a row with its cells and expected values, a table, CSV |
| `make/<system>.ts` | The exports of one system |
| `index.ts` | `EXPORTS`: every export |
| `files/<export>/` | The files, as written |
| `expected/<export>.jsonl` | One line for each row that gives a record: `table`, `row` (from 1), `sourceId`, `values`, `issues`, `missingRequired` and `limit` |

`files/` and `expected/` are written by a script and committed; never edit them by hand. After a change of a maker write them again:

    pnpm exec tsx templates/crm/intake/fixtures/write.ts

Without a change of a maker this changes nothing. `tools/seed/crm-exports.test.ts` checks every export of `EXPORTS` for itself (counts, links, expected values, safe texts, the same bytes), and `tools/seed/crm-exports-score.ts` measures an import against them.

Expected values are written from the invented person, not by the code of the import. The workspace is one in the United States with US dollars for an English export, one in Sweden with Swedish kronor for a Swedish one; both have the time zone Europe/Stockholm. An address is joined from its columns with a comma and a space in the order street, second line, city, state, postal code, country.

### hubspot-en

Contacts, companies, deals and tasks give records. Tickets are left out by the profile. `van-service-log.csv` is a sheet of the customer's own and no export: no profile may take it.

- Two contacts belong to two companies: the cell holds two ids joined by `;`. The plan format has one link for one cell, so the whole cell becomes the key and finds nothing. These rows are marked `limit: 'ids-joined'`.
- `Close date` has a day and a time (`YYYY-MM-DD HH:mm`), `Due date` a day alone (`YYYY-MM-DD`). `Last contacted` is on the clock of the account, taken to be that of the workspace.
- The owner columns hold e-mail addresses. The notes do not say whether an export has the address or the name of the owner.
- `Loyalty card no` is an invented property of the customer's own.

Headers that do not come from the vendor's help pages:

| Table | Header | From |
| --- | --- | --- |
| companies | `Company owner` | the notes, marked [M] |
| contacts, deals, tasks | `Associated Company`, `Associated Company IDs` | the notes, marked [M] |
| contacts | `Last contacted`, `Lead status` | memory |
| contacts, companies | `State/Region` | memory |
| deals | `Currency`, `Deal description`, `Deal type` | memory |
| deals, tasks, tickets | `Associated Contact`, `Associated Contact IDs` | memory |
| tasks | `Assigned to`, `Priority`, `Task notes`, `Task status`, `Task type`, `Associated Deal`, `Associated Deal IDs` | memory |
| tickets | `Pipeline`, `Priority`, `Ticket description`, `Ticket name`, `Ticket owner`, `Ticket status` | memory |

The file names, the words of the choices (stages, lifecycle stages, statuses, priorities, task types) and the forms of dates and amounts come from memory too.
