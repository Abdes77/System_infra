STATUS: DONE

# TIMPVMS01 · What exists already, and the vendor facts of Outlook contacts

No code was written. Nothing here was checked against the live service: the facts come from the vendor note, the list in the brief, the types of an npm package, or memory.

## Done when

- **The four headings** are below, word for word.
- **Each fact has a row with one of the four origins:** table `## Outlook facts`; the third column starts with `docs`, `note`, `memory` or `not confirmed`.
- **No sentence says Microsoft was asked:** read through; the statement at the top says the opposite.
- **`node tools/verify.mjs --only check`:** exit 0, ending `selftest ok: 227 fixtures of 37 checks`, `check ok: layout, pins, ..., ai-catalogue, selftest`, `verify: pnpm check ok in 93.9 s`, `verify: ok in 96.4 s`. Run after the lines in docs/DECISIONS.md and before this report file was written.

## What exists

Paths are under `packages/server/src` unless they start with `packages/` or `tools/`.

| Need | What does it | Where | Used by |
| --- | --- | --- | --- |
| Outgoing call and its gate | `callConnector` (host list, secrets as placeholders, size and time policy, call record, `source: 'import'`); the gate `egress()` | `connectors/call.ts`, `adapters/egress.ts`, `packages/egress/src/` | every operation of TIMPVMS03; a source only through `ctx.call` |
| Connector definition | `defineConnector`, `ConnectorOperation`, `ConnectorInputError`, member `oauth` (`ConnectorOAuth`: flow `code`, `extraParams`, `revokeUrl` optional, `clientAuth: 'body'`); no member `sources` today | `connectors/registry.ts`, `connectors/types/index.ts` | TIMPVMS03 |
| OAuth 2 with refresh and rotation | PKCE code flow, callback `/api/connections/oauth/callback`, `refreshConnection` with a lease, `storeTokens` (keeps the old refresh token when none comes), sealed secrets; any error answer at a refresh other than 429 or 5xx ends as `signed_out` | `connectors/oauth/{start,callback,flow,refresh,store,revoke,pkce}.ts`, `connectors/secret-box.ts` | TIMPVMS03, TIMPVMS07 |
| Reading an answer safely | `readAnswer` (strict UTF-8, JSON, 64 levels, empty 204/304 gives `pick(null)`, never throws) | `intake/sources/answer.ts` | every `read` of TIMPVMS03 |
| Cells, choices, times | `cellOf`, `cleanText`, `choiceCell`, `isoTime`, `uniqueColumns`, `joinFields` | `intake/sources/cells.ts`, `table.ts` | TIMPVMS04 |
| Source interface | `defineIntakeSource`, `SOURCE_LIMITS` (cursor and mark 65,536), `account`, `notices` | `intake/sources/define.ts`, `index.ts` | TIMPVMS05 |
| The runner | `openSource`, `askSource`, `readPage`, `readSlice`, mapping of codes (a failure keeps its status), `nextWait` | `intake/sources/run.ts`, `wait.ts` | TIMPVMS05, TIMPVMS06 |
| The kit and its OAuth stand-in | `SourceFake`, `sourceCases`, `startSource`, faults; fake token server (answers at `/token` only) | `packages/server/test/intake/sources/{kit,cases,cases-extra,breakers}.ts`, `packages/server/test/connectors/oauth-fake.ts`, `packages/egress/src/testing.ts` | TIMPVMS02, TIMPVMS05 to TIMPVMS07 |
| Exemplar | connector and source `pipedrive`, its fake and tests (`only`, `whole`, `textLike`, `placeIn`, `cursorOf`, strict zod cursor) | `connectors/types/pipedrive.ts`, `intake/sources/pipedrive.ts` | pattern for TIMPVMS03 to TIMPVMS06 |
| Cutting an address to a value | nothing: Pipedrive hands on a cursor value, and no function of the server cuts a next link | to be written in `connectors/types/microsoft.ts` with `new URL` | TIMPVMS03 |
| Walking a tree without end | nothing for a source (`readAnswer` bounds depth of one answer only; the runner stops a repeated cursor and pages without rows) | to be written in `intake/sources/microsoft-contacts-parts.ts` | TIMPVMS04 |
| Feature keys, labels | keys in `packages/config/src/features.ts`; catalogs `packages/i18n/locales/`; `pnpm i18n:test-language` | as said | TIMPVMS03 |
| A live test | `pnpm test:live`, `tools/test/live.mjs`, `packages/server/test/live/schedule-calendly.live.test.ts` | as said | TIMPVMS08 |
| A client of Graph | npm `@microsoft/microsoft-graph-client` 3.1.0 (MIT) and `@microsoft/msgraph-sdk` 1.0.0-preview.97 (MIT, preview). **Not used:** they make their own HTTP calls and every call goes through our gate (part 40 M13, builder rule 14). `@microsoft/microsoft-graph-types` 2.43.1 (MIT, published 3 October 2025) read for shapes only; nothing copied, no dependency added, no `THIRD_PARTY.md` row | scratch folder only | none |

Searched (rule 14): the installed packages (no Graph package is installed) and the npm registry for the three names above.

## Outlook facts

`docs*` stands nowhere below: the docs marker is written out in full. "Package" is `@microsoft/microsoft-graph-types` 2.43.1.

| Fact | Value we build | Origin | Used in |
| --- | --- | --- | --- |
| Authorize address | `https://login.microsoftonline.com/common/oauth2/v2.0/authorize` | note [S] 3.1 | S03 |
| Token address | `https://login.microsoftonline.com/common/oauth2/v2.0/token` | note [S] 3.1 | S03, S07 |
| The three scopes | `Contacts.Read`, `User.Read`, `offline_access`; none needs an administrator's consent by the reference | note [S] 3.2 (`offline_access` for personal accounts is [M]) | S03 |
| `prompt=select_account` | sent as an extra parameter | note [S] the parameter exists; using it is the note's advice | S03 |
| PKCE and client secret | S256 and the secret in the body; redirect type "Web" | note [S] 3.1 | S03, S09 |
| Life of the access token | 60 to 90 minutes; `expires_in` is used | note [S] 3.1 | S03 |
| Life of the refresh token | not relied on; a dead one ends as `signed_out` | not confirmed (pages disagree: 90 days or no stated life; personal accounts unknown) | S03, S09 |
| New refresh token with every use | stored at once; the old one is not revoked by use | note [S] 3.1 | S03, S07 |
| `invalid_grant` | at a refresh: `signed_out`, sign in again | memory (note [M]) | S03 |
| `interaction_required` (Conditional Access) | at a refresh: `signed_out` | memory | S03, S07 |
| Work accounts, unverified app | users of other tenants cannot consent: AADSTS90094 or a request to their administrator; publisher verification is needed, free | note [S] 3.3 | S09 |
| Personal accounts, unverified app | believed to work with an "unverified" notice | memory (note [M]) | S09 |
| `/me/contacts` | people of the default folder only | note [S] 3.5 | S03, S05 |
| `/me/contacts/delta` | the default folder's changes; used only while its id is unknown | note [S] (metadata file only) | S03, S05 |
| The path contact-delta.md names | `/me/contactFolders/{id}/contacts/delta` only; `/me/contacts/delta` is not on that page | docs (read by a plan critic on 23 December 2026, not re-read) | S03, S05 |
| Delta per folder | one delta round and one link per folder | note [S] 3.9 | S05, S06 |
| The default folder by its own id at `.../contactFolders/{id}/contacts/delta` and `childFolders` | used for the default folder once its id is known | memory | S05 |
| The two statements on folders in user-list-contactfolders.md | it speaks of folders "in the default Contacts folder" while its example names `Contacts` itself: they do not agree | docs (read by a plan critic on 23 December 2026, not re-read) | S02, S04 |
| Does `/me/contactFolders` name the default folder | both handled: its id is skipped if listed | not confirmed | S02, S04, S05 |
| Does it list the default folder's subfolders, or only `childFolders` | both are asked; a folder is read once | not confirmed | S04, S05 |
| `childFolders` | one level at a time; walked breadth first | note [S] 3.5 | S04, S05 |
| `parentFolderId` in the top list | taken as a folder above (a root or the default one), asked for its children only while the default is unknown | not confirmed | S04, S05 |
| Query options of delta | only `$select`, on the first call; `id` always comes; no `$filter`, `$orderby`, `$top` | note [S] 3.9 | S03 |
| The links remember the options | later calls send the token alone | note [S] 3.9 | S03, S05 |
| Form of both links | full addresses with `$skiptoken` or `$deltatoken`; only the token is kept | note [S] that they are full addresses; the parameter names [S] in the 410 row, the rest of the path memory | S02, S03 |
| A page never has both links | both, or neither, is `bad_answer` | note [S] 3.9 | S03 |
| Empty page with a next link | followed | note [S] 3.6 | S05 |
| `$select` of lists of distribution lists, `$top`, `$skip` | named as supported | docs (read by a plan critic on 23 December 2026, not re-read) | S03 |
| `$top`, `$skip` or `$skiptoken` on the list of folders | `$top=100`; whichever the next link holds is used | not confirmed | S03, S05 |
| Page size of delta | header `Prefer: odata.maxpagesize=100` on each call | note [S] 3.9 the header | S03, S05 |
| Its largest and default value | we ask 100; fewer is accepted | memory (largest 200 [T], or 1,000 and default 10 [M] for `$top`) | S03 |
| Length and signs of the tokens | 1 to 8,192 printable ASCII without `" < > \ ^ { }` and backquote | memory | S03, S04 |
| Life of a delta token | not fixed; an old one is read anew | note [S] 3.9 | S06 |
| `Prefer: IdType="ImmutableId"` | on every request, next and delta addresses too | note [S] 3.9 | S03 |
| Two preferences in one header | separated by a comma | memory (note [M]) | S03 |
| Signs and length of ids of contacts, folders, groups | `^[A-Za-z0-9_=-]{1,500}$` | memory | S03, S04 |
| Folder ids stay the same | used as the key of a folder's token | note 3.9 [M] | S04, S06 |
| `parentFolderId` has the same form as the folder list's id with immutable ids | compared as text | not confirmed | S04, S06 |
| `@removed` and its reasons | any `@removed` object counts, then the person is looked up | note [S] 3.9 | S05, S06 |
| `@removed` in the first round | handled as in any round | docs (read by a plan critic on 23 December 2026, not re-read) | S05, S06 |
| Meaning of the reasons | `changed`: deleted but restorable; `deleted`: gone for good; neither is a word for "moved" | docs (read by a plan critic on 23 December 2026, not re-read) | S02, S06 |
| A contact moved between folders | removed in one folder's delta, new in the other's, same immutable id | memory (note [M]; stable id [S]) | S06 |
| One entity several times in a round | the last on a page wins; later pages win | docs (read by a plan critic on 23 December 2026, not re-read) | S05, S06 |
| Order of changes | none promised | note [S] 3.9 | S05, S06 |
| What a changed row brings | "at least the updated properties": members may lack, so it is looked up | docs (read by a plan critic on 23 December 2026, not re-read) | S05, S06 |
| Item in Deleted Items at `/me/contacts/{id}` | taken to answer, with a `parentFolderId` that is none of ours: `deleted` | not confirmed | S02, S06 |
| `/me/contacts/{id}` also reaches a person in another folder than the default | the lookup relies on it | memory | S06 |
| 410 with `Location` | `cursor_expired`; the address is not followed | note [S] 3.9 | S06 |
| `syncStateNotFound` | `cursor_expired` | note [S] 3.9 the code | S06 |
| Its status | any 4xx but 401, 403, 408, 429 on a call with a token is `cursor_expired` | not confirmed (note says only "a 4xx") | S05, S06 |
| `id`, `parentFolderId` | text | note [S] 3.7; package: string | S04 |
| `displayName`, `fileAs` | text | note [S]; package: string | S04 |
| `givenName`, `middleName`, `surname`, `nickName`, `initials` | text | note [S]; package: string | S04 |
| `title`, `generation` | text (courtesy title, suffix) | note [S]; package: string | S04 |
| `yomiGivenName`, `yomiSurname`, `yomiCompanyName` | text | note [S]; package: string | S04 |
| `emailAddresses` | list of `{ name, address }` | note [S]; package: `EmailAddress[]` | S04 |
| `primaryEmailAddress` in v1.0 and in `$select` of delta | left out; the first usable entry of `emailAddresses` is the main address | not confirmed (note [S] names it, the package's `Contact` has no such member, nor secondary or tertiary) | S03, S04 |
| `mobilePhone` | one text | note [S]; package: string | S04 |
| `businessPhones`, `homePhones` | list of texts | note [S]; package: `string[]` | S04 |
| `businessAddress`, `homeAddress`, `otherAddress` | `street`, `city`, `state`, `postalCode`, `countryOrRegion`; `{}` is empty | note [S]; package: `PhysicalAddress` | S04 |
| `companyName`, `department`, `jobTitle`, `officeLocation`, `profession` | text | note [S]; package: string | S04 |
| `businessHomePage` | url | note [S]; package: string | S04 |
| `manager`, `assistantName`, `spouseName` | text | note [S]; package: string | S04 |
| `children`, `imAddresses` | list of texts | note [S]; package: `string[]` | S04 |
| `categories` | names, multiChoice without options | note [S]; package: `string[]` | S04 |
| `birthday` | a time in UTC; the date is its first ten characters | note [S] the type, [T] that the hour means nothing | S04 |
| `personalNotes` | long text | note [S]; package: string | S04 |
| `createdDateTime`, `lastModifiedDateTime` | ISO 8601 in UTC | note [S]; package: string | S04 |
| Every member of the `$select` is present, `null` when empty | a row that lacks one is looked up; a looked-up row that lacks one is `bad_answer` | memory | S04, S06 |
| Addresses that start with `/o=` | never the main address, counted `internal_address` | memory | S04, S05 |
| Birthday without a year | years 2 to 1604 give `--MM-DD` | not confirmed (1604 from memory) | S04 |
| The empty date | year 1 and years from 4500 on give no birthday | memory (0001, 4501) | S04 |
| Contact groups | `/me/distributionLists`; the package has no `DistributionList` type at all | note [S] 3.5 and 3.8 | S03, S05 |
| `$expand=members` only on one group | one call per group | note [S] 3.8 | S03, S05 |
| Fields of a group and of a member | `id`, `displayName`, `notes`, `categories`, dates; member `type`, `displayName`, `memberId`, `id` | note [S] 3.8 | S02, S04 |
| Errors of a mailbox without groups | 400, 403 or 404 leave groups out, `groups_not_given` | not confirmed | S05 |
| Groups for personal accounts | the same handling | not confirmed | S05 |
| Limit per app and mailbox | 10,000 requests in 10 minutes; we keep 100 ms between calls | note [S] 3.10 | S05 |
| At once per app and mailbox | 4; we make one at a time | note [S] 3.10 | S05 |
| 429, 503, 509 with `Retry-After` | 429 `rate_limited`; 503 and 509 `unavailable` | note [S] 3.10 | S03, S05 |
| 504 | `unavailable`, tried again | note [S] 3.10 (retry is [M]) | S03 |
| 403 without a licence | `not_allowed` | note [S] 3.10 | S03, S07 |
| 404 `MailboxNotEnabledForRESTAPI` | `not_found` at the first call | memory (note [M]) | S05, S07 |
| Revoke address for one token | none; no `revokeUrl` | memory | S03 |
| What removing a connection leaves at the vendor | the consent stays until the person removes the app in their account | memory | S09 |
| Our code cannot see `Retry-After` | a failed `callConnector` gives a code and the status, no headers (`connectors/call.ts`, `callVendor` in `run.ts`); `nextWait` waits 30 s and longer by itself (`wait.ts`) | note (the header is [S]; our side is read in the three files) | S05, S09 |

## Not confirmed

For the live check (TIMPVMS08), each with what our code does if it is wrong.

| What | If it is wrong |
| --- | --- |
| Whether the default folder is in `/me/contactFolders`, and its subfolders there or only under `childFolders` | Nothing: the id is skipped, each folder is read once |
| The default folder's id works at its own delta and `childFolders` address | A 404 there is `not_found` and the whole read stops; `/me/contacts/delta` is used only while the id is unknown |
| What `parentFolderId` of the top list is | Default folder stays unknown only when it has no people; `default_folder_unknown` says subfolders may be missing |
| `parentFolderId` has the folder list's form with immutable ids | The default folder may be read twice (rows repeat), and a looked-up person may be named `deleted` wrongly: the costliest one |
| `/me/contacts/{id}` reaches people in every folder | A moved person, or one with a partial row, is named `deleted` wrongly |
| An item in Deleted Items answers, with another `parentFolderId` | If it answers 404: `deleted`, the same result. If it keeps the old folder's id: it comes back as a row |
| `$select` accepts every other member of `PEOPLE_SELECT` | A 400 on the first delta call: `refused`, the read stops |
| `primaryEmailAddress` | Left out, so nothing fails; a main address that is not the first of the list is not told apart |
| Every selected member present, `null` when empty | Rows are looked up one by one; if the lookup lacks it too, `bad_answer` |
| `@odata` links use `$skiptoken` and `$deltatoken` | `bad_answer`, nothing is followed |
| Lists of folders go on by `$skip` or `$skiptoken` | Either is handled; another form is `bad_answer` |
| Signs and length of ids and tokens | `invalid_id` or `invalid_token`, the read ends `bad_answer` or `refused` |
| Page size: largest value, header honoured | Fewer rows: more pages. Over 1,000 in an answer: `bad_answer` |
| Status of `syncStateNotFound` | Any 4xx but 401, 403, 408, 429 with a token is `cursor_expired`; a 5xx is retried for up to a day |
| Percent-encoded `%24select` and the like are accepted | Every call with a query is `refused` |
| Life of the refresh token; a personal account's consent with an unverified app | `signed_out`, sign in again; a personal account may not get through sign-in |
| Contact groups: personal accounts, errors, member fields, the address of a `oneOff` member | Groups left out with `groups_not_given` (400, 403, 404); other codes stop the question; a member field that lacks is left out of the cell |
| Birthday without a year, the empty dates | A wrong year stands in `birthday`, or a real old date goes to `birthdayText` |
| Addresses with `/o=` | Nothing; if another internal form exists it becomes the main address |
| Two preferences in one header | The page size or the immutable ids are not honoured: ids change on a move, a moved person is `deleted` and a row under a new id |
| Publisher verification and AADSTS90094 behaviour | The consent screen stops customers; owner's step, no code |
| 404 `MailboxNotEnabledForRESTAPI` | Another status gives the general code for it |

## Plan changes needed

1. **autobuild/steps/TIMPVMS03.md line 80** (`PEOPLE_SELECT`): remove `primaryEmailAddress,` so that the text reads `...yomiSurname,yomiCompanyName,emailAddresses,mobilePhone,...`. Reason: the types of `@microsoft/microsoft-graph-types` 2.43.1 have no such member, and a refused `$select` would stop every read.
2. **autobuild/steps/TIMPVMS04.md line 47** (column `email`): replace the cell with "the main address, email: the first `address` of `emailAddresses` that is not empty and does not start with `/o=` (any case: a path inside Exchange, not an address)".
3. **autobuild/steps/TIMPVMS04.md line 67** (`PEOPLE_MEMBERS`): remove `` `primaryEmailAddress`, ``.
4. **autobuild/steps/TIMPVMS02.md line 72**: replace "2. a primary address that is not the first of the list;" with "2. a first entry of `emailAddresses` with an empty `address` and a real one second;". **Line 79**: "38 members" becomes "37 members".
5. **autobuild/steps/TIMPVMS08.md line 60**: after "one person by id: status, every member there, `parentFolderId` in the same form" add ", also for a person of another folder than the default one". Add a line to the same list: "- one delta call of the default folder with `primaryEmailAddress` added to `$select`: its status (the finished code does not ask for it)".
6. **Before TIMPVMS05 (its line 3 asks for it, not yet so):** this branch has no `packages/server/test/intake/sources/registry.test.ts`, and `pipedrive.test.ts` line 131 still expects `[pipedrive]`. `origin/claude/final-build-timpv1` has both changes (commit `9219d6805`): merge it in.

Deviations:

- The first table's lead sentence names a marker `docs*` that no row uses; read it as "the docs marker is written out in full".
- Some rows of `## Outlook facts` add the note's own mark or the package's type after the origin word, to show how strong the line is. Where a note line was marked [M] or [T], the origin is `memory`, except where the same row also rests on an [S] line and says which part is which.
- Added two lines to docs/DECISIONS.md (`primaryEmailAddress`; the origin of contact groups).

Skipped:

- none. The live check is TIMPVMS08 and its owner lines are written in TIMPVMS09.
