# TIMPVJS02 · The documents as text, and a schema that refuses a wrong name

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS02`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS02`
- `node autobuild/steps/timpvj-checks.mjs graphql`
- `pnpm test packages/server/test/intake/sources`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
No full `pnpm verify` here: the run of TIMPVJS07 covers this step.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Compare each line of the schema with the row of TIMPVJS01 it names, and reckon two costs by hand.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

The exact text of every document this track sends stands in your report, and a test-only schema refuses a document with a wrong name, a missing `first` or anything that writes.

## Read

- autobuild/reports/TIMPVJS01.md: "Jobber facts", "Fields built". **It wins** over this brief; a difference goes into your report
- autobuild/steps/TIMPVJS04.md (columns) and TIMPVJS05.md (operations), sections "Interfaces"
- pnpm-workspace.yaml (the catalog), tools/checks/pins.mjs (`allowedMajor` and its comments), docs/HOWTO.md "Read a file of a new format in intake", point 1 (the lines a package needs)

## Owns

- packages/server/test/intake/sources/fakes/jobber-schema.ts and jobber-schema.test.ts (new)
- `graphql` 16.15.0 (MIT), a **development** dependency of packages/server: `graphql: 16.15.0` in the catalog of pnpm-workspace.yaml, `"graphql": "catalog:"` in packages/server/package.json, what `pnpm install` writes into pnpm-lock.yaml, and in tools/checks/pins.mjs one
  comment and the line `graphql: '16',` (without it `pnpm check` is red). Every other line of these four files stays
- `- TIMPVJS02:` lines in docs/DECISIONS.md

## Do not change

Everything else. No file under a `src` folder imports `graphql`: the product sends constant texts. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

**fakes/jobber-schema.ts**, test code only, exports:
- `JOBBER_SDL`: the part of the schema that is built, each line with a comment that names its fact; written by hand, nothing copied
- `jobberSchema` (`buildSchema`), `checkDocument(query, variables): string | null`: null, or why it is refused. Refused: a document not valid against the schema, anything but one `query` operation, introspection (`__schema`, `__type`; `__typename` is fine),
  a connection without `first`, a variable other than `first`, `after`, `since`, `id`, a variable of the wrong kind
- `costOf(query, variables): number`: each field 1 point, `edges`, `nodes`, `pageInfo` and the connection itself 0, `first` times what is below it, nested ones multiplied, 100 where `first` is missing (Jobber's example: `quotes(first: 10)` with 5 fields is 50). Our reading of a rule, not Jobber's number

**`## Documents` in your report**: the text of each document and its cost at the source's page size (50 rows; `quote_lines` 20 quotes with 20 lines; `client_notes` 50 clients with 10 notes). Each stays under 8,000 of the pool of 10,000, else lower the numbers and say so.
- one page document for each list of TIMPVJS05, one with `filter: { updatedAt: { after: $since } }` for clients, requests, quotes and invoices, one for jobs with `sort: [{ key: UPDATED_AT, direction: DESCENDING }]`, one for each of `import_rest`, the definitions of custom fields, `account { id name }`
- every page asks `totalCount` and `pageInfo { hasNextPage endCursor }`. A full read sends no `sort`: F11 found none by creation or id. An order that moves with every change can lose rows between two pages; TIMPVJS06 and 07 count what they can of it
- `notes(first: 1) { totalCount }` on requests, quotes, jobs, invoices and visits, `lineItems(first: 1) { totalCount }` on jobs, invoices and visits: they need no type name and are only counted
- custom values with `__typename` outside the fragments and `label` **inside every fragment**: `CustomFieldText { label valueText }`, `CustomFieldNumeric { label valueNumeric unit }`, `CustomFieldDropdown { label valueDropdown }`, `CustomFieldTrueFalse { label valueTrueFalse }`,
  `CustomFieldArea { label valueArea { length width } }`, `CustomFieldLink { label }`. `JOBBER_SDL` makes `customFields` a union, so a bare `label` is refused. For `CustomFieldLink` two forms are
  told, so its value is not asked for. The old `CustomFieldNumber`, `CustomFieldSelect` and `CustomFieldBoolean` are gone since 2026-02-17: never name them
- no `updatedAt` on visits, properties or users: they have none, and one unknown name fails the whole document
- users with `filter: { status: ACTIVATED }` or `DEACTIVATED`

## Done when

- describes `the schema`, `documents`, `cost`: every document of the report passes `checkDocument`; a mutation, a subscription, two operations, introspection, a misspelt field, a missing `first`, an unknown variable, each old kind of custom value, a `label` outside the fragments and `updatedAt` on a visit are refused; costs reckoned by hand
- the report has `## Documents` with a cost for each, all under 8,000
- the dependency is in its four places, `pnpm check` (pins, licences) passes; the type check and the phases pass

## Out of scope

The fake's data and answers, the connector, a live call.
