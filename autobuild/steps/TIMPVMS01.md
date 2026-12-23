# TIMPVMS01 · What exists already, and the vendor facts of Outlook contacts

## Gate note

The gate looks for the four headings and at least 30 rows with an origin, and runs `node tools/verify.mjs --only check`. No tests, no full
`pnpm verify`: no code changes. **Reviewer:** rerun only the check, and only if you changed something.

## Outcome

Your report, `autobuild/reports/TIMPVMS01.md`, says for each need of this track which code or package already does
it, and gives the facts of Outlook contacts (Microsoft Graph) as a table with their origin. The builders of the next steps work from it.
No code is written in this step.

## Read

- autobuild/RULES.md; autobuild/SPEC.md
- docs/design/part-40-vendors/outlook-contacts.md sections 3.1 to 3.10, 6, 7 and "Not found" (lines 222 to 409, 459 to 492, 543 to the end)
- docs/design/part-40-sources.md sections 4, 7 and 7.1; docs/design/part-40-sources-review.md section 1 (V1 to V11)
- autobuild/steps/TIMPVMS02.md to TIMPVMS06.md: what they rest on is what you check
- packages/server/src/intake/sources/ (define.ts, cells.ts, answer.ts, run.ts lines 200 to 230); packages/server/src/connectors/types/pipedrive.ts;
  the `oauth` member in packages/server/src/connectors/registry.ts
- the types of `@microsoft/microsoft-graph-types` 2.43.1 (MIT, made by Microsoft from its own API description): `npm pack` it into your
  scratch folder, unpack it into an empty folder, and search `microsoft-graph.d.ts` for `Contact`, `ContactFolder`, `DistributionList`,
  `DistributionListMember`, `PhysicalAddress`, `EmailAddress`, never whole. Copy nothing; do not add it to the repository

## Owns

- autobuild/reports/TIMPVMS01.md; `- TIMPVMS01:` lines in docs/DECISIONS.md, section "Final build, track TIMPVM"

## Do not change

Everything else.

## Interfaces

Microsoft's documentation sites cannot be reached from this machine and nothing here calls Microsoft. So a fact has one of
three origins, and nothing may be written as checked against the live service:

- `note`: a line of the vendor note marked [S], or the types of the package above (name the package)
- `memory`: known, but no source opened here says it; also every note line marked [M], [T] or without a mark
- `not confirmed`: sources disagree or nothing is known

The report has these headings, word for word:

1. `## What exists`: a table `| Need | What does it | Where | Used by |`. At least: the outgoing call and its gate; OAuth 2 with
   refresh and rotation; reading an answer safely; cells, choices, times; the runner; the kit and its OAuth stand-in; cutting an address to a value; walking a tree without
   end. For a client of Graph look on npm too (builder rule 14) and say why it is not used for calls: every call goes through our gate.
2. `## Outlook facts`: a table `| Fact | Value we build | Origin | Used in |`.
3. `## Not confirmed`: the list a live check has to settle, each with what our code does if it is wrong.
4. `## Plan changes needed`: what in TIMPVMS02 to TIMPVMS08 contradicts a fact, the code or the kit, with file, line and the correction, or `none`. The
   orchestrator stops after this step and corrects the briefs from this list, so write each so that it can be put in as it is.

Facts to cover, one row each:

- Sign-in: both addresses with `common`; the three scopes; `prompt=select_account`; the lives of access and refresh token; a new refresh token
  with every use; `invalid_grant`, `interaction_required` (Conditional Access); the consent of work accounts (AADSTS90094, publisher verification) and of personal ones
- Reading: what `/me/contacts` and `/me/contacts/delta` hold; whether `/me/contactFolders` names the default folder; whether it lists
  its subfolders too or only `childFolders` does; delta per folder; which query options delta takes, and that its links remember them; the form of both links
  (`$skiptoken`, `$deltatoken`); a page never has both; an empty page with a next link; page size by `Prefer: odata.maxpagesize`, its largest and default value; `$top` and `$skip` or
  `$skiptoken` on the lists of folders and groups; length and signs of the tokens; how long a delta token lives
- Ids: `Prefer: IdType="ImmutableId"` on every request, two preferences in one header; signs and length of ids of contacts, folders, groups; whether
  `parentFolderId` has the same form as the id in the list of folders when immutable ids are asked for
- Changes: `@removed` and its reasons; a contact moved between folders; repeats and order; whether a changed row brings every selected member or only the changed ones; 410 with `Location`; `syncStateNotFound` and its status
- Members of a contact and their types, each that TIMPVMS04 names; `primaryEmailAddress` in v1.0 and in `$select` of delta; addresses that start with `/o=`; birthday as a time in UTC; without a year; the empty date (0001, 4501)
- Groups: `distributionLists`, `$expand=members` only on one group, the member's fields, the errors of a mailbox without them, personal accounts
- Limits: 10,000 requests in 10 minutes and 4 at once per app and mailbox; 429, 503, 504, 509, `Retry-After`; 403 without a licence; 404 `MailboxNotEnabledForRESTAPI`
- Revoking: Microsoft names no revoke address for one token; what removing a connection leaves at Microsoft (the person removes the app in their account)
- That our code cannot see `Retry-After`: `callConnector` gives the source the code and the status only, and the runner waits 30 s and longer by itself

## Done when

- the four headings are there, each fact above has a row, and every row has one of the three origins
- no sentence says or implies that Microsoft was asked
- `node tools/verify.mjs --only check` exits 0

## Out of scope

Code, tests, documents, the live check (TIMPVMS07).
