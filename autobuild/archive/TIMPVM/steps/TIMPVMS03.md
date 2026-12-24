# TIMPVMS03 · The connector `microsoft_contacts`, its feature key and labels

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`. The repository's typecheck does not cover test files, so run the gate's `tsc` line for yours too.

When all of that passes, run the full verify **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. One CPU stays free, and old test tenants go first:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/microsoft.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/ms-verify-TIMPVMS03.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/ms-verify-TIMPVMS03.json` and write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite (at least 63,000 tests), none failed, this step's tests in it, begun after the first line above and after the last commit of the step before, and the shared files unchanged since: if one of them changes, all of this is run again.
If only tests outside the track fail, by time or load, repeat the last two commands **once**, and name every outside test that failed, and both runs, in the report. A second failure is reported, not repeated. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
connectors/registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

A connection to a person's Outlook contacts can be made by signing in, tested and called for reading, and nothing else. The feature key exists and is off.
The connection is tested only against our own fake; nothing calls Microsoft.

## Read

- autobuild/SPEC.md Q40.256, Q40.260; docs/design/part-40-sources.md section 4 "In the connector file"
- autobuild/reports/TIMPVMS01.md "Outlook facts" and "Not confirmed"
- packages/server/src/connectors/types/pipedrive.ts (the pattern: the head, `only`, `whole`, `textLike`, `POLICY`, `readAnswer`, `odd`), registry.ts (the member `oauth`);
  packages/server/test/intake/sources/pipedrive-connector.test.ts lines 1 to 140 (the pattern of the test); packages/server/test/connectors/oauth-fake.ts
- for `sign-in`: packages/server/test/intake/sources/kit.ts lines 640 to 705 (the kit signs in at the fake's `/token`, whatever the vendor's token address is) and run.test.ts there, lines 1156 to 1230 (`tokenFor`, and a gate wrapped with `setEgressForTests`)
- docs/HOWTO.md "Add a connector", "Add a connector with OAuth", "Add a feature key", "Add a source to read from" points 2 and 5; fakes/microsoft.ts

## Owns

- packages/server/src/connectors/types/microsoft.ts (new); one line `import './microsoft.ts';` in packages/server/src/connectors/types/index.ts
- packages/server/test/intake/sources/microsoft-connector.test.ts (new)
- shared lists, own lines only: packages/config/src/features.ts; packages/api-contract/test/contract.test.ts (the key in the list **and** in the long title of that test);
  packages/server/test/connectors/registry.test.ts (`KEYS`, `KEYS_WITH_OAUTH`); en.json and ar-XB.json in packages/i18n/locales (`pnpm i18n:test-language` makes the second); .env.example
- repairs of fakes/microsoft.ts and its test, named in the report under `Fake changes:`; `- TIMPVMS03:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1 (kit.ts and run.test.ts too), packages/server/test/connectors/oauth-fake.ts, tools/checks, `call.ts`, `registry.ts`, the OAuth code. `packages/server/src/testing.ts` and
`packages/server/test/billing/support.ts` already leave out every `intake.` key and need no line. `MICROSOFT_CLIENT_ID` and `_SECRET` in .env.example belong to the app's own sign-in: other variables, untouched.

## Interfaces

**Feature** `intake.microsoft_contacts`, after the last `intake.` key; its description ends with `never writing; off unless granted`.

**Entry.** `microsoft_contacts`; `hosts.fixed`: `graph.microsoft.com` first (`hostOf` takes the first), `login.microsoftonline.com`; no settings, no secrets. `oauth`: flow `code`,
`https://login.microsoftonline.com/common/oauth2/v2.0/authorize` and `/token`, scopes `Contacts.Read`, `User.Read`, `offline_access`, `clientAuth: 'body'`, `extraParams` `prompt` `select_account`, no `revokeUrl`,
`OAUTH_MICROSOFT_CLIENT_ID`, `OAUTH_MICROSOFT_CLIENT_SECRET` (both as empty lines in .env.example under the OAuth block, with a comment: optional, not the app's own sign-in).
Track TIMPVO may add entries for Microsoft later: put host, sign-in addresses and the header into constants.

**Operations.** All GET to `https://graph.microsoft.com/v1.0`, built in one place, policy `{ timeoutMs: 6_000, maxResponseBytes: 4_194_304 }`, `output: []`, `read` through `readAnswer`, an unknown input refused (`unknown_input`).
Headers of every request: `authorization: Bearer {{secret:oauthAccessToken}}` and `prefer: IdType="ImmutableId"`; of `import_page` `prefer: IdType="ImmutableId", odata.maxpagesize=<size>`. The names in a query go in with `URLSearchParams`.
If `ConnectorOperation` has a member `sources` (track TIMPVH; today it has none), every `import_*` sets `sources: ['import']`. Set none of its members `rows`, `readError` and `raw`: without `rows` data sources and scheduled imports refuse the operation, as they should.

| Key | Inputs | Path and query | Output |
| --- | --- | --- | --- |
| `import_home` | none | `/me/contacts`; `$select=id,parentFolderId`, `$top=1` | `{ rows, empty? }` |
| `import_page` | `folder`?, `size`, `skip_token`? or `delta_token`? | `/me/contactFolders/{folder}/contacts/delta`, without `folder` `/me/contacts/delta`; without a token `$select=<PEOPLE_SELECT>`, with one only `$skiptoken` or `$deltatoken` | `{ rows, next?, delta?, empty? }` |
| `import_person` | `person` | `/me/contacts/{person}`; `$select=<PEOPLE_SELECT>` | `{ person }` |
| `import_folders` | `folder`?, `skip`? or `skip_token`? | `/me/contactFolders` or `/me/contactFolders/{folder}/childFolders`; `$select=id,parentFolderId`, `$top=100`, `$skip` or `$skiptoken` | `{ rows, next?, empty? }` |
| `import_folder` | `folder` | `/me/contactFolders/{folder}`; `$select=id,displayName,parentFolderId` | `{ folder }` |
| `import_groups` | `skip`? or `skip_token`? | `/me/distributionLists`; `$select=id`, `$top=100`, as above | `{ rows, next?, empty? }` |
| `import_group` | `group` | `/me/distributionLists/{group}`; `$expand=members` | `{ group }` |
| `import_account` | none | `/me`; `$select=id,displayName,mail,userPrincipalName` | those four, text or null |
| `current_user` | none | the same request: the `test` of the connection, since `import_*` belongs to sources | the same |

- `PEOPLE_SELECT`, exported, one constant text: `id,parentFolderId,displayName,fileAs,givenName,middleName,surname,nickName,initials,title,generation,yomiGivenName,yomiSurname,yomiCompanyName,emailAddresses,mobilePhone,businessPhones,homePhones,businessAddress,homeAddress,otherAddress,companyName,department,jobTitle,officeLocation,profession,businessHomePage,manager,assistantName,spouseName,children,imAddresses,categories,birthday,personalNotes,createdDateTime,lastModifiedDateTime`.
  Delta takes no `$filter`, `$orderby` or `$top` that Microsoft describes, so none is sent
- `folder`, `person` and `group`: `^[A-Za-z0-9_=-]{1,500}$`, else `invalid_id`, and `encodeURIComponent` around it. `size`: whole, 1 to 1,000. `skip`: whole, 0 to 1,000,000. Tokens: 1 to 8,192 characters of `!` to `~` without
  `"`, `<`, `>`, `\`, `^`, `` ` ``, `{`, `}`, else `invalid_token`; so no placeholder of the gate fits in. Two places at once: `two_places`
- **Links.** `@odata.nextLink` and `@odata.deltaLink` are full addresses and are never followed. One function cuts a link to its token: a text of at most 16,384 characters that `new URL` reads, `https:`, host exactly `graph.microsoft.com`, no port, user name or password, a
  path that starts with `/v1.0/`. The rest of the path is not compared, since Microsoft may write it another way. Find the parameter in the raw query by its decoded, lower-case name (`$skiptoken`, `$deltatoken`, `$skip`), take the raw value and use `decodeURIComponent` once: `URLSearchParams` would make a `+` a
  space. Exactly one value, of the pattern above. A next link of delta gives `$skiptoken`, a delta link `$deltatoken`; of a list `$skip` as a number or `$skiptoken` as text. The token goes out again only on our own constant address
- `import_page`: `next` or `delta`, never both, never neither: anything else is `bad_answer` (throw, so that `readAnswer` makes it that). A list without a next link is at its end. `value` must be a list of objects, and `person`, `folder` and `group` an object
- `import_home` checks its next link as a list's and does not give it out: one that is not Microsoft's is `bad_answer`
- **An empty body** with status 204 or 304 (`pick(null)`): `import_home`, `import_page`, `import_folders`, `import_groups` give `{ rows: [], empty: true }`; `import_person`, `import_folder`, `import_group`, `import_account`, `current_user` are `bad_answer`. `read` does not know what was asked, so whether
  an empty answer may stand at this place of a list is the source's to judge (TIMPVMS05); `empty` is given only then, never for a `value` without rows
- Rows go on as they come; what a member means is the source's to say. No operation makes a code of its own: 401 `signed_out`, 403 `not_allowed`, 404 `not_found`, 429 `rate_limited`, 5xx and timeouts `unavailable`, other 4xx `refused` with its status
- Sign-in errors are the OAuth code's: `invalid_grant` and `interaction_required` (Conditional Access) at a refresh end in `signed_out`; every refresh stores the new refresh token
- The head of the file: what the shapes rest on, "Not confirmed" of TIMPVMS01 with the `TIMPVMS01 (review)` lines of docs/DECISIONS.md, with what the code does if it is wrong, and that nothing was checked against Microsoft (Q40.255)

**Labels** (`connectors:microsoft_contacts.*`, shape as `pipedrive`): name `Outlook contacts`; every operation and input above.

`pnpm check` refuses the bare words deal, contact, company, companies in code and strings of src (`no-crm-code`), in any case, so also in `Contact groups`; `contacts`, `contactFolders`, `companyName` and `microsoft_contacts` pass. Never build such a word from parts.

## Done when

- the test runs the real gate against the fake: per operation the exact address, headers and output; each refused input makes no request; no placeholder in `output`
- `links`: both links of the fake, `%2B` and `+` in a token, upper-case names; another host, `http:`, port, user, other path, both links, none, two tokens, 8,193 characters, an empty `$deltatoken`: each `bad_answer`
- each operation has a test with an empty 204 and an empty 304
- `sign-in`: the fake answers token requests only at `/token`, and a real refresh goes to `/common/oauth2/v2.0/token`. So wrap the gate after `startSource` (`setEgressForTests({ check, request })`): in `request` first assert the whole address of the vendor, then send it on with the path `/token`; a token runs out by `storeTokens`, as `tokenFor` does it. The two files stay as they are.
  A refresh with rotation stores the newest token; `invalid_grant` and `interaction_required` give `signed_out` and leave neither token nor the vendor's text in the result
- describes `registered`, one per operation, `links`, `refuses`, `errors`, `sign-in`, `secrets`, `no request but GET`; the feature off means `connector_off`. The gate looks at the outermost describe, in this step's own test file only: its title is the name, or the name, a space and more
- `registry.test.ts` and `contract.test.ts` pass; the gate counts their lines: contract.test.ts two added and one removed (the list, the title), registry.test.ts two added and none removed; the three phases pass; last, the full run of the gate note

## Out of scope

The source; a screen; wider scopes (category colours, shared folders): in a new customer tenant a person may not allow them and the whole sign-in would stop.
