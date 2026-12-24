# Part 40, sources: independent review of the design and its thirteen specs

Reviewed: `docs/design/part-40-sources.md` ("the design") and `autobuild/specs/TIMPV*/SPEC.md`, first at
`6366d9fa`, then again at `e7dbefe7`, the version its author corrected from the vendor notes while this
review ran. Code: `origin/main` at `25c73fd5`. Also read: `docs/design/part-40-core.md` ("the core") at
`54216c67`, the branches of TINB2, TINT and the other chains, and all vendor notes for the ten vendors.
Paths without a folder are under `packages/server/src/connectors/`; line numbers are those of `main`.

**Verdict.** The base holds. An operation's `read` does return a whole page of rows through
`callConnector` today, so T09F is not needed (section 3). The interface needs the eleven lines of
section 1 before a second vendor is built on it. Everything else is repaired in the documents.

## 1. Lines for TIMPV1 (its spec and design section 4 are not changed here)

The track is already being built from them, so the chain session passes these on. At `4dcd77f1` its
branch held documents only. V1 to V5 lose a track's work if they come later; the vendor specs now count
on V1, V6, V7 and V8.

1. **V1. A failure keeps its status.** `ctx.call` answers `{ ok: false; code; status?: number }` (and
   later TINB2's `detail`), and the source may turn it into another `SourceErrorCode`. Today the
   runner maps 400, 410 and 422 to `refused` before the source sees anything, so no source can say
   `cursor_expired`, which Q40.249, Q40.259 and Q40.270 demand.
2. **V2. An answer that cannot be read never throws.** One helper in `intake/sources/` or
   `connectors/types/` for every `import_*` `read`: strict UTF-8, `JSON.parse`, at most 64 levels deep,
   any error gives `{ error: 'bad_answer' }`; an empty body with status 204 or 304 is no rows. `readPage`
   also turns anything thrown by `callConnector` or the source into `bad_answer`. Kit case: a
   10,000-level array inside a 200 answer.
3. **V3. Text that PostgreSQL refuses is cleaned.** `cellOf` and everything `readPage` lets through
   (ids, labels, columns, options, cursors, marks) lose U+0000 and broken surrogate halves
   (`toWellFormed`), as the core does for files (5.1, point 5). An id that becomes empty is
   `bad_answer`. Kit case: both in a cell and in an id.
4. **V4. The time of a slice counts everything.** For a connector with `oauth`, `readSlice` first calls
   `refreshConnection` and counts its time. `maxCalls` times the timeout is at most 12 s, not 15; a page
   starts only while the time used plus that worst case is under 15 s, which leaves 5 s of the job's 20 to
   save the page. A slice whose time went into the refresh answers `again` with no page.
5. **V5. A connection that is off is `connection_off` in the middle of a read too.** `ctx.call` maps
   `connection_missing`, `connection_disabled` and `connector_off` to it; by "the rest to `refused`"
   the run would end instead of pausing (Q40.338).
6. **V6. Which vendor account is this?** A new member
   `account(ctx): Promise<Outcome<{ id: string | null; label: string | null }>>` (null where the vendor
   has none). For Pipedrive: `company_id` of `users/me`.
7. **V7. Sizes of cursor and mark.** Both at most 65,536 characters, a longer one is `bad_answer`; the
   design allows 4,096 for the cursor and says nothing for the mark. Outlook must carry a token for every
   folder in both.
8. **V8. A place for what was left out.** `Paged` and `SourcePage` get
   `notices?: { code: string; object?: string; column?: string; count: number }[]`, codes and keys only.
   At least eight requirements say "left out and counted" or "says so in its report", and nothing can
   carry it.
9. **V9. The kit proves paging.** `sourceCases` fails when the fake's largest object gives fewer than
   three pages. A new case for every list read by offset (`start` and `limit`, ranges): a row before the
   cursor is deleted between two pages. The source starts each page one row early, compares that row's
   id with the one in its cursor, and answers `cursor_expired` when it differs. Pipedrive's version 1
   lists (leads, notes, files) need it.
10. **V10. `registry.test.ts` has three more places than the list.** Lines 65 to 73 demand that no
    built-in connector has `oauth`; lines 134 to 137 call `policyFor` with empty settings for every
    connector. Q40.209 also splits the first into connectors with and without `oauth` (with: refused
    without `connectors.oauth`, usable with it) and gives the second a map of sample settings by key. Then
    a vendor track really adds one line. Name the list `KEYS`, as TINB2's branch does, so that the
    merge is easy.
11. **V11. Four small rules.** (a) `waitMs` may be up to a day, and an operation that sees little is left
    returns its rows with it, never an error in their place; a page that worked ends the count of
    refusals. (b) `fields` gives at most 500 fields. (c) An object key has at most 200 characters (the
    core's `object_key`). (d) `defineIntakeSource` throws when a connector already belongs to another
    source, since a project finds its source through it.

## 2. Findings, the costliest first

"Fixed" means in the design or a spec, on this branch.

| No. | Where | What is wrong | Evidence | What follows |
| --- | --- | --- | --- | --- |
| 1 | Design 4, "The runner" | Expired cursors and marks cannot be told from other refusals: Google, Outlook, Airtable would stop with `refused` instead of reading again | `call.ts:500-508` returns `status`, the design drops it | V1 |
| 2 | Design 4, 5 | A hostile or broken answer throws out of the runner, not `bad_answer`. `JSON.parse` takes nesting of any depth, but the recursion that cleans the output overflows the stack from about 5,000 levels (measured with a copy of `cleanJson`: 3,000 pass, 5,000 fail), some 10 KB of the 4 MB allowed. The job fails and comes back to the same page | `call.ts:510` calls `op.read` and `cleanJson` with no `try`; `call.ts:138-148` | V2 |
| 3 | Design 4, `cellOf` | One U+0000 in a vendor's note makes the insert fail for good: `jsonb` and `text` refuse it, `onPage` throws, "the same page is read again next time", without end | design 4, `readSlice`; the core cleans it only for files | V3; Q40.338 bounds a page that cannot be saved |
| 4 | Design S5, `readSlice` | A token refresh happens inside the first call and is not counted: up to 10 s at the vendor, or 5 s waiting for another refresher, on top of 18 s. The job is cut at 20 s | `call.ts:394-408`, `oauth/flow.ts:53`, `oauth/refresh.ts:49`, `packages/jobs/src/run.ts:61` | V4 |
| 5 | Q40.337 | "Rows and the cursor in one `ctx.commit`" ends the read after its first page: `ctx.commit` marks the event done and a later `again` is skipped | `docs/HOWTO.md`, "Do bulk work in slices", point 3; the core 4.5 | Fixed: `commitChange(ctx.db, …)`, `ctx.commit` only last |
| 6 | Design 8, "all add one line" | The first track with `oauth` (Jobber, Google, Microsoft or Airtable) fails a test it is told not to loosen, and all four would repair it at once; account hosts fail the next one | `packages/server/test/connectors/registry.test.ts:65-73`, `:134-137` | V10 |
| 7 | Q40.271 and eight others | "At least 250 rows" is less than one page for Pipedrive, Google, monday.com and Salesforce: KIMP20's stop after every page would prove nothing | design 7, page sizes 500 and 1,000 | Fixed in the nine specs; V9 |
| 8 | Q40.310 | Salesforce gives 2,000 rows a page; `readPage` refuses more than 1,000 as `bad_answer`, and a page of a locator cannot be cut | design 4; note, section 3.5 | Fixed: 1,000 by the header `Sforce-Query-Options` |
| 9 | Design 4, Q40.339 | A new sign-in, a new pasted token or another `tenantId` can put another vendor account behind the same connection. Connector and host stay the same, so rows, marks and links of two companies mix, and ids that count from 1 collide | `oauth/store.ts:196-250` replaces tokens in place | V6; fixed in Q40.335, Q40.339, Q40.344 |
| 10 | Design 6.1 | The host is checked at the finish, but the code is exchanged with no transaction open, and `storeTokens` then seals for the row as it is: a host changed meanwhile gets the tokens of the old one | `oauth/callback.ts:237-271`, `oauth/store.ts:204-226` | Fixed: 6.1, Q40.222, Q40.229 |
| 11 | Design 6.2 | The customer's client secret would be an ordinary secret: handed to the gate for `{{secret:clientSecret}}` and to the connector's own functions. Only the names of `OAUTH_SECRET_NAMES` are kept back | `call.ts:361-373` | Fixed: 6.2, Q40.224, Q40.229 |
| 12 | Design 6.2 | A corrected client secret is not tried for 15 minutes, and a running lease survives, because only the token is dropped. `clientIdEnv` is demanded of every OAuth connector. The refresh job reads the client from the environment and is not among the files named | `oauth/refresh.ts:108-112`, `store.ts:591-597`, `registry.ts:250-255`, `jobs/connections-oauth-refresh.ts:107-110` | Fixed: 6.2, Q40.224 |
| 13 | Q40.259, design 4 | Outlook has one delta token per folder, but a mark is given only at the end, and until then they must travel in a cursor of 4,096 characters. "Deleted only when no other folder holds it" cannot be known by a source with no memory | design 4; note, 3.9 | V7; fixed: a row wins over a deletion (Q40.340) |
| 14 | Design 4 | Many specs count what they leave out, and the interface cannot say it | Q40.237, Q40.257, Q40.277, Q40.307 and others | V8 |
| 15 | Q40.247, Pipedrive v1 | Lists read by offset skip a row silently when an earlier one is deleted or a sheet is sorted during the read | notes: neither Sheets call has a page token; Pipedrive `start` | Fixed for Sheets; V9 |
| 16 | Design 4, Q40.338 | A connection switched off during a read ends as `refused` | `call.ts:318-327` | V5 |
| 17 | Q40.320 | Zoho's page tokens end at 100,000 rows; the limit here is 250,000 | note, 3.6 | Fixed: windows by time, else `refused` |
| 18 | TIMPVW | It needs TIMPS1, not TIMPS, except for the whole-path step; the text on the wiring was older than the core | the core, section 10 | Fixed: design 8 and 11, the spec |
| 19 | Q40.338 | `cursor_expired` could start an object again for ever; a spent quota "stopped" the run, but a failed run is not resumed in the core; fields deleted at the vendor were never read again | the core 4.5 | Fixed: three restarts, fields read again, `paused` |
| 20 | Q40.336 | Listing objects calls the vendor and writes call records, so it is not a read | `packages/api-contract/src/contract/connections.ts:166`: `test` is `change` | Fixed |
| 21 | Q40.340 | Deleted ids have no place in the core's tables | the core, section 3: four kinds in `intake_source_info` | For TIMPS1: add the kind `deleted` |
| 22 | Q40.247 | A Google contact's `resourceName` can change, so a changed one comes in twice | note, 3.5 | Fixed: the id of the contact source |
| 23 | Design 6.1, 6.3 | `hostIssues` reports under `settings.baseUrl` and checks one host; a platform value could take the name of a declared secret | `store.ts:321-333` | Fixed |
| 24 | Q40.245 step table, Q40.246 | A range to Q40.253, which does not exist; "TSCH2 uses the same pair" of variables, while its spec names none | `autobuild/archive/TSCH2/SPEC.md` | Fixed |

## 3. The question on whole pages

Yes, today. `callConnector` returns what `read` gives, cleaned, unchecked against `output`
(`call.ts:510`; `types/calendly.ts` does it). The operation's own `timeoutMs` (at most 15,000) and
`maxResponseBytes` are kept, hosts and ports replaced (`call.ts:448-449`); the size has a default of
1,048,576 bytes and no upper bound, and a longer answer is `response_too_large`. The call record holds
method, host, path without query (500 characters), status, code, time and sizes, never a body
(`call.ts:257-303`). Injected secrets are cleaned by the gate, named ones from headers, body and output.
Success headers reach `read`, so rate headers work. A request body may be 262,144 bytes.

## 4. The other checks

- **Other chains.** Only TINB2 and TINT change `registry.ts`, `call.ts` or `registry.test.ts`. The one
  word in `call.ts` conflicts with both on one line, as the design says; Q40.209 changes more than one line
  of a test both change, which V10 makes easy. TIMPVH waits for TINB2, which is right: it also needs
  `readError`. No other branch touches `oauth/`, `store.ts` or `procedures/connections.ts`; TS6A changes
  `secret-box.ts`, which TIMPVH calls and does not edit. T09F has no branch, and nothing of T09F, TINT or
  TINB2 is rebuilt.
- **No CRM word.** The vendor names the specs need (`companyName`, `isCompany`, `companyDomain`,
  `contactFolders`, `Contacts.Read`, `deal_products`) pass the check's pattern; the bare words do not.
- **No screen** is built; licences as part 40, M13 says.
- **Needs.** TIMPVS and TIMPVZ need TIMPP only for the profile step; harmless, as both come last. TIMPVO
  waits for three vendors though Pipedrive's part needs only TIMPVH; it can be cut in three if one
  answer on the terms comes first. No need is missing.
- **Steps that end with failing cases** (S01 of each vendor, TIMPV1S03) follow TIMPK and TIMPP.

## 5. Vendor notes against the specs

Already corrected by the author at `9511a045`: the terms (design 7.1), Excel out, ServiceTitan only with
a written yes, Salesforce through the customer's own app, Zoho's hosts (Canada) and scopes, Pipedrive's
archived lists, Notion's order by `created_time`, monday.com's filter by day, Jobber's filters. What still
differed:

| Vendor | Note | Spec | Now |
| --- | --- | --- | --- |
| Salesforce | 2,000 rows by default, 200 to 2,000 by header | 2,000 | 1,000 (finding 8) |
| Zoho CRM | page tokens end at 100,000 rows | not said | finding 17 |
| Google Contacts | `resourceName` can change | id not said | finding 22 |
| Google Contacts | expiry is told by `EXPIRED_SYNC_TOKEN`, not by the status | status | status first, the reason once `readError` is there |
| Google Sheets | advises `drive.file` and compares the file's version | `spreadsheets.readonly`, no version | kept (S12); the overlap of finding 15 replaces the version |
| ServiceTitan | compare the token's tenant with the typed one | not said | added, to check |
| monday.com | no body form named for token requests | JSON | marked for Q40.325 |
| Salesforce | the client-credentials flow is only mentioned | the track rests on it | right as it is: first check of the track, which stops if it fails |

## 6. What could not be checked

- The vendors' own documentation and terms: only the notes were read, and most of them say the pages
  could not be opened. Nobody has read a vendor's full terms.
- No live call. Salesforce's client-credentials sign-in, PKCE and joined scopes at Zoho, and the real
  length of Outlook's delta tokens are open.
- Nothing was built, so no test of the repository was run for this review. The one measurement is the
  nesting depth in finding 2.
- TIMPS1, TIMPP and TIMPK were read as documents or unmerged branches, not as merged code.
