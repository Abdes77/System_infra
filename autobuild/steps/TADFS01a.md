# TADFS01a · Read Meta's pages: reading, errors, tables

## Outcome

`docs/research/advertising-wire-meta.md` exists and says, for the 15 operations that read, exactly what goes
to Meta and what comes back, with the error codes and the tables of numbers. Fixtures and code are written from
it, so an error here is copied into the whole package. Writes no code.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show facts 701 704 707 709 711 712 713 714 715 725`
- `sed -n 28,112p docs/research/advertising-apis-social.md` (a start, not the truth)
- Meta's pages, starting from the addresses in the spec's table

## Owns

- docs/research/advertising-wire-meta.md (new)
- .tmp/meta-pages/** (git-ignored)

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Interfaces

The document's sections in this order: `## Existing code this track uses`, `## Reading`, `## Error codes`,
`## Tables`, `### Lead notification` under `## Notification`. TADFS01b adds `## Changing` and `## Open points`.

First section, copied as it stands (checked by the plan; correct a row that turns out wrong):

| Needed | Used |
| --- | --- |
| Package shape, import test | `packages/stock` |
| SHA-256, HMAC | `@noble/hashes` 2.4.0 (MIT, in the catalog), as in `packages/settings-registry/src/hash.ts` |
| Limits and placeholders of a request | `packages/egress/src/request.ts` (read only) |
| JSON tables in code | `with { type: 'json' }`, as in `packages/config/src/design/registry.ts` |
| Digits of a currency | the table of `packages/money/src/currencies.ts`, as data held equal by a test (the contract forbids the import) |
| Zones, local days | `Intl.DateTimeFormat`; country of a zone: `/usr/share/zoneinfo/zone.tab` |
| Requests and answers of Meta | written here: Meta's SDK opens connections and its licence is not allowed |

## Rules

Sections: listAccounts, getAccount, listIdentities, listObjects, getObject, findByMarker, findTargets,
readFigures, videoState, listLeadForms, listLeads, getLead, listConversions, findAccounts, identityState.
Each operation is one section `### <operation>` with the lines `- Method and path:`, `- Fields:` (type and limit
of each), `- Answer:`, `- Errors:`, `- Page:` (addresses), `- Read: YYYY-MM-DD`, `- Confirmed: yes` or
`no`, `- Not confirmed:` (what, or "nothing"). After a label stands text or an indented sub-list.

- `## Error codes`: code, subcode, meaning, class, page. Named questions: can codes 4, 17, 32, 613 and 80000 to
  80014 carry `is_transient` true; what exactly do 803 and 100/33 mean; payment subcodes; policy subcodes; codes
  of lead forms; the unit of `estimated_time_to_regain_access`.
- `## Tables`: pages of currencies, zones and languages, and which language numbers stand on a page at all.
- `### Lead notification`: body, header `x-hub-signature-256`, page, day, confirmed.
- Named questions on reading: `/me/adaccounts` and `/{business}/owned_ad_accounts`; does `insights` of an account
  include all children without a filter, what the filter for archived objects is called at each level, and may
  `DELETED` stand in it; the largest `limit`; what `stop_time` of a campaign means; how a missing budget reads;
  the shape of a test lead; the unit of `spend_cap` and `amount_spent` when read.
- Save the text of every page you open to `.tmp/meta-pages/<short name>.txt` (first line the address, then
  the text without scripts and tags) and name the file on the `- Page:` line. Later agents search there.
- Where a page says something else than the spec: `Page differs:` in that section with both statements; the
  page wins. If a page cannot be opened, use the research and write `- Confirmed: no`. Quote at most one
  sentence of a page at a time.
- What stands in the spec's or the common file's text without a page is a question, not a fact.
- `Plan changes needed:` in the report lists each later brief that a finding makes wrong, with the
  correction, or says `none`.

## Done when

- `node autobuild/steps/tadf-checks.mjs research a` passes
- every `- Confirmed: yes` rests on a page of developers.facebook.com opened in this step
- each named question has an answer with its page, or stands under `- Not confirmed:`
- the report has the lines `Existing code:`, `Not confirmed:` and `Plan changes needed:`

## Out of scope

- Operations that change something, and the open points (TADFS01b). Any file under `packages/`.

## For the reviewer

- Open the pages of figures, errors, budgets and `spend_cap` yourself and compare names, units and limits; correct the document, and the builder's `Plan changes needed:` if it follows.
- For at least half of the other reads compare path and field names with the page.
