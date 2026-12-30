# Independent security review of track TIMPVM (`microsoft_contacts`)

Reviewed: `git diff 9219d6805..e20bbf722` (without `autobuild/archive`, `autobuild/specs`), by reading only.
Worktree: `/tmp/claude-0/s/270679771557/scratchpad/timpvm-review` at e20bbf72257fc428ae0b464610552bf23219d948.
No test was run (the worktree has no `node_modules`); nothing was tried against Microsoft.

The track's own code is three source files: `packages/server/src/connectors/types/microsoft.ts` (419 lines),
`packages/server/src/intake/sources/microsoft_contacts.ts` (781) and `microsoft-contacts-parts.ts` (542), one feature
key, labels, tests and documents. It changes NO file of the connector framework, of the OAuth code
(`connectors/oauth/*`), of `call.ts`, of the runner `run.ts` or of the gate. The connector is a declaration; the whole
sign-in is the existing TOAU code. `microsoft_contacts` is the FIRST registered connector with `oauth`
(`KEYS_WITH_OAUTH` in `packages/server/test/connectors/registry.test.ts` was empty before), so framework behaviour that
no real vendor has met yet becomes real with this merge. Findings in framework files are marked "not the track's file".

No HIGH finding. Four MEDIUM, five LOW, notes.

---

## 1. The OAuth flow (question 1)

What the code does, each point read in the source:

| Point | Answer | Where |
| --- | --- | --- |
| state | 32 random bytes; only its SHA-256 stored in `platform.oauth_states` with tenant id and connection id; the starter's user id, the start host and the PKCE verifier sealed in a box for that tenant and `oauth_state:<hash>` | `oauth/state.ts`, `oauth/start.ts:86-103` |
| bound to tenant | yes, the state row; the finish refuses a host whose tenant is not the row's | `oauth/callback.ts:214-217` |
| bound to user and session | yes: the finish needs a signed-in session on the tenant host whose user id equals the sealed one (`oauth_wrong_user`), still a member with `config.edit.workflows`, features on, workspace not locked | `callback.ts:141-190` |
| single use, expiry | `oauth_state_take` deletes the row in one statement; 10 minutes | `packages/db/migrations/platform/3741_oauth_states.sql:49-106` |
| PKCE | S256, verifier never leaves the server | `oauth/pkce.ts`, `flow.ts:98-99` |
| redirect URI | `https://<platformAppHost()>/api/connections/oauth/callback`, environment only; no tenant or request part; the second hop goes only to a host that resolves to the state's tenant | `oauth/redirect.ts`, `callback.ts:107-135` |
| wrong tenant / login CSRF | a code is stored only in the connection named by the state row, by the starter's own session; a callback URL sent to another person's browser ends in `oauth_not_signed_in` or `oauth_wrong_user` with nothing consumed | `callback.ts`, tests "TOAU attack 1, 3, 15, 19, 20" in `packages/server/test/isolation/oauth.test.ts` |
| scopes | `Contacts.Read User.Read offline_access`; read only; `User.Read` is needed for `/me`; no `openid` | `microsoft.ts:412` |
| token store | the connection's secret box in `tenant.integration_connections` through `storeTokens` and `commitChange`; metadata in `tenant.integration_oauth`; no token in audit, outbox, error, log or answer; the refresh token is never handed to the gate, only cleaned from answers | `oauth/store.ts`, `call.ts:486-503` |
| where the token goes | `authorization: Bearer {{secret:oauthAccessToken}}` on a URL that always starts with the constant `https://graph.microsoft.com/v1.0`; no redirect is followed (`maxRedirects` unset = 0) | `microsoft.ts:60, 273-281`, `packages/egress/src/request.ts:593` |
| refresh | one at a time by a lease, rotated token stored, `invalid_grant` and `interaction_required` end in `signed_out` without a second try | `oauth/refresh.ts`; tests "sign-in" in `microsoft-connector.test.ts:1009-1075` |
| revocation / disconnect | none at Microsoft (no `revokeUrl`); `connections.remove` deletes the connection row with its box and the `integration_oauth` row | `microsoft.ts:408-418`, `store.ts:665-670` |
| `common` endpoint, tid/issuer | no id token is asked for and no identity is taken from a token; whose mailbox it is comes from `GET /me` with the token itself (`account`). Nothing in this track compares it with anything (see N3) | `microsoft_contacts.ts:744-754` |
| who may create, start, see status, test, delete | feature `connectors.core` and grant `config.edit.workflows` on every `connections.*` procedure, `connectors.oauth` on `oauth.*`; the connector's own `intake.microsoft_contacts` at create (`store.ts:393`), start (`start.ts:76`), finish (`callback.ts:170`), every call (`call.ts:434-437`), every refresh (`refresh.ts:163`) and in the refresh job | as named |
| who may use | nothing in the app starts a read (TIMPVW is not built); but see M2 | |
| feature starts off | a new key of `FEATURES`, granted to no tenant by code; server-side checks as above | `packages/config/src/features.ts:359-363` |

### M2 (MEDIUM, authorization/privacy) Every holder of the workflow grant can read the signed-in person's address book through a workflow step; the owner list does not hold customers back for it

- Where: `packages/server/src/workflows/steps/callConnector.ts:130-160` (not the track's file) calls any operation of any
  connection and puts everything the operation read into the step's output:
  `for (const [name, value] of Object.entries(result.output)) { ... Object.defineProperty(output, name, ...)`.
  The track adds nine such operations (`microsoft.ts:308-392`), e.g. `import_page` answers `{ rows, next | delta }`.
- The design names it ("Known gap until TIMPVH", `docs/design/part-40-sources.md:259-262`) and argues: "The `http`
  connector gives the same person the same ability today". That argument does not hold for this connector. With `http`
  the builder brings the credential. Here the token belongs to the person who signed in at Microsoft, and it is that
  person's private Outlook address book. Colleague B with `config.edit.workflows` writes a workflow with
  `callConnector` steps (`import_page` with `size: 1000`, then `skip_token`), and A's contacts are in
  `workflow_step_runs.output` and can go on to Slack or an `http` connection. A is told nowhere that signing in gives
  every builder of the workspace this reach.
- What the track adds to the gap: `docs/HUMAN_TODO.md` 12.TIMPVM-6 says "to customers only after 12.TIMPVM-1 to
  12.TIMPVM-4". TIMPVH is not in that condition.
- Smallest repair (documents only, this track): add to 12.TIMPVM-6 and to the description of
  `intake.microsoft_contacts` that the key is granted to no customer before TIMPVH has closed `import_*` to
  `source: 'import'`; correct the sentence in `part-40-sources.md` for connectors that sign a person in.

### M3 (MEDIUM, availability of sign-in; not the track's file) A wrong or expired platform client secret disconnects every Outlook connection of every tenant for good

- Where: `packages/server/src/connectors/oauth/refresh.ts:230` `if (!answer.ok) return refused(answer.code);` and
  `:108-112` `failedNow`: "always for the code flow (until a new sign-in)". `readTokenAnswer` (`flow.ts:262-264`) turns
  any `error` member into a code, whatever it is.
- Failure: Microsoft answers a refresh with an expired or mistyped client secret with 401
  `{"error":"invalid_client", ...}` (confidence high). That is the platform's fault, not the customer's grant. The code
  treats it like `invalid_grant`: `markRefreshFailed`, the administrators are notified, and the connection is never
  refreshed again until somebody signs in anew. The job `connections.oauth.refresh` runs every 30 minutes and Microsoft
  tokens live 60 to 90 minutes, so within about an hour of a bad `OAUTH_MICROSOFT_CLIENT_SECRET` every connection of
  every tenant is marked, and correcting the variable brings none back. Entra client secrets always have an end date
  (at most 24 months); 12.TIMPVM-1 only asks that the date be noted.
- Smallest repair: in `refresh.ts`, do not mark `oauth_invalid_client` and `oauth_unauthorized_client` (answer the
  refusal, leave the row due). Until the owner of that file does it: a line in `autobuild/FINDINGS.md`, and in
  12.TIMPVM-1 "make the new secret before the old one ends; both are valid side by side".

### L1 (LOW, tests) The sign-in of the registered connector is never run from start to finish

`microsoft-connector.test.ts` "sign-in" (lines 932-1076) asserts the authorize URL and the token request as built, and
the refresh through `callConnector`; the tokens are planted with `storeTokens` (line 966) or by the kit. State reuse,
wrong tenant, wrong user and expiry are tested only with a probe connector with Basic client proof
(`test/isolation/oauth.test.ts`). These properties do not depend on the connector, so this is no hole, but
`startOAuthFlow` -> `oauthForward` -> `finishOAuthFlow` with `clientAuth: 'body'` and `extraParams` of the one real
definition has no test. Repair: one test that starts a flow on a `microsoft_contacts` connection, finishes it against
the fake's token address and searches audit, outbox and log for the client secret and both tokens.

### L2 (LOW, privacy) After "remove", the grant lives on at Microsoft, and an unused connection is kept alive without end

- `microsoft.ts:408-418` has no `revokeUrl` (Microsoft has none for one grant; right as built). `connections.remove`
  deletes our copy. The app stays in the person's list of allowed apps, and a refresh token copied before (a database
  copy, `BACKUP_DATABASES`) stays good until Microsoft ends it.
- `jobs/connections-oauth-refresh.ts` refreshes every active connection whose token ends within the hour, about 48 times
  a day, whether anything reads or not. For a source that is read once for an import this keeps a private mailbox
  open for years.
- Repair: the text shown at disconnect (when the screen is built) names where the person removes the app at Microsoft;
  a row in `docs/THREAT_MODEL.md` (L3); for TIMPVW, consider removing or disabling the connection when the import ends
  (the job skips `status <> 'active'`).

### L3 (LOW, documents) `docs/THREAT_MODEL.md` is unchanged

The section "Data from a connected platform (track TIMPV1)" speaks of a pasted Pipedrive token only. The first
connection that signs a person in at an outside account has no row: whose data it is, M2, L2, the client secret in the
form body, the `common` endpoint (any Microsoft account of any directory can be attached), N3.

### L4 (LOW, confidence low; not the track's file) Length of Microsoft's authorization code

`oauth/callback.ts:43` `MAX_CODE_LENGTH = 2048`. Codes of work accounts are long (commonly above 1,000 characters) and
Microsoft gives no upper bound. A longer one is dropped by `oauthForward` (line 133) and the finish answers
`oauth_bad_code` after the state was taken. To be looked at in 12.TIMPVM-6 (print the length); raise the bound if seen.

---

## 2. Tenant isolation, links, ids (question 2)

- The track writes no table and holds no state. Every read and write is the framework's (`getTenantDb`,
  `commitChange` inside `callConnector`, `storeTokens`). No SQL in the three files. No module-level mutable state:
  `START` (`microsoft_contacts.ts:606`) is only spread, `addFolders`, `withToken`, `queue` copy their lists; the regular
  expressions have no `g` flag.
- Cursor and mark are returned to the caller (the runner's `ReadState`); nobody stores them yet. Per tenant and per
  connection storage is TIMPVW's to build. They hold ids, numbers and Microsoft's tokens only
  (`microsoft-contacts-parts.ts:262-330`, strict zod objects, `__proto__` refused at 494-497).
- A cursor changed by hand can only name ids of pattern `^(?!delta$)[a-z0-9_=-]{1,500}$` and tokens without braces.
  They go into `/me/...` paths through `encodeURIComponent` and into the query through `URLSearchParams`
  (`microsoft.ts:114-121, 269-272`). The worst a forged cursor does is read another folder or person of the SAME
  mailbox. No placeholder `{{secret:...}}` can be formed (no brace in an id or a token; the query is percent-encoded).
- SSRF: `@odata.nextLink` and `@odata.deltaLink` are never requested. `placeIn` (`microsoft.ts:148-168`) checks the
  host as written and as parsed, the version, exactly one of `$skiptoken`, `$deltatoken`, `$skip`, and returns the
  token or number alone; the next request is built from the constant `API`. Even a wrong check here could not send the
  token elsewhere: the gate's policy is the connector's two fixed hosts on port 443 with no redirect.
- Ids from answers: a folder, group or queued person id is used in a path only after `isId`; a row id goes out as
  text (the runner bounds it to 500 characters). The looked-up person must answer with the very id asked for
  (`microsoft_contacts.ts:538`).

### N3 (NOTE, for TIMPVW) The mark does not say whose mailbox it is

Any holder of the grant can start a new sign-in on an existing connection (`start.ts` takes any connection id of the
tenant) and choose another Microsoft account; `storeTokens` of kind `connect` replaces the tokens. A read of changes
then sends mailbox A's folder ids and delta tokens to mailbox B. Most ways end in `cursor_expired`, then a whole read
of B into the same project: two address books mixed. `account()` gives the id for exactly this check; the caller must
store it beside the mark and compare it before every read, not only at the start of a project.

---

## 3. Egress (question 3)

`git diff 9219d6805..e20bbf722 -- tools/checks .github vitest.config.ts tools/contract-frozen.json test/contract
packages/*/test/contract autobuild/ab.mjs` is EMPTY: no line changed in any of these. `git diff --stat ... -- tools` is
empty too. `tools/checks/egress-allow.json` and `egress-only.mjs` are untouched. The three new source files contain no
`fetch`, `node:http`, `node:net` or other client; every call is `ctx.call` -> `callVendor` -> `callConnector` ->
`egress().request`. The live test (`packages/server/test/live/intake-microsoft.live.test.ts:66-80`) goes through
`egressFromEnv()` with `policyFor(microsoftContacts, {})`. The connector adds two fixed hosts of its own definition,
`graph.microsoft.com` and `login.microsoftonline.com` (`microsoft.ts:398`); the second is needed because
`checkOAuth` wants the OAuth URLs on a fixed host. A Graph call's policy therefore also names the login host, but the
URL is constant and no redirect is followed.

---

## 4. Hostile data (question 4)

| Case | What happens | Bound |
| --- | --- | --- |
| huge page | gate: 4,194,304 bytes (`too_large`); more than 1,000 rows `bad_answer`; 64,000,000 characters of cells `too_large`; deeper than 64 levels `bad_answer` | yes |
| endless next links | the same token again is `bad_answer` (`microsoft_contacts.ts:163, 330`, runner `cursorOf`); tokens that take turns end at 6,000 empty pages in a row, 500,000 in all, or 250,000 rows | yes, but late: up to 250,000 calls, only Microsoft can cause it |
| duplicate ids | one page keeps the last (`peopleMade`); across pages the later word wins (for the caller) | - |
| only deletions | M4 below | - |
| 429 | `rate_limited`; the runner waits 30, 60, 120, 240, 480, 900 s, then hourly, 24 hours at most, one week per read. `Retry-After` is NOT read (a source does not see headers; recorded by the track) | yes |
| expired cursor | 410 or any 4xx except 401, 403, 408, 429 on a call that carried a token is `cursor_expired` | - |
| HTML or script | every cell is text through `cellOf`/`cleanText`; a folder name is cut to 255 characters; notices are fixed codes; nothing is stored or shown by this track | - |
| personal data in logs | `logFault` prints the source key and the class of an error only; a call record holds method, host and path without query (ids of contacts and folders, no name, no token of changes); audit holds source, status, code | - |

### M4 (MEDIUM; confirms TIMPVM-F1; not the track's file) A page that holds only `deleted` counts as empty

`packages/server/src/intake/sources/run.ts:927` `const empty = page.ids.length === 0;`, `:938`
`emptyPages: empty ? read.emptyPages + 1 : 0`, `:946` `const endless = next.emptyPages > EMPTY_PAGES || ...`, then
`stoppedWith(read, 'bad_answer')`. Confirmed from the code. For this source 25 removals are one empty folder page and
13 empty lookup pages (two 404 lookups a page, `microsoft_contacts.ts:553-604`), so 6,000 are reached at about 10,700
true deletions between two reads; moved people do not count (their lookup gives a row). What I add:
- it is deterministic: the next read from the same mark stops at the same place, and the code is `bad_answer`, which
  unlike `cursor_expired` tells the caller nothing about reading anew. TIMPVW needs the repair or a rule of its own, or
  such a project stops for good;
- no data is lost or shown to anybody; deletions handed on before the stop stay;
- the repair of M1 below makes more empty pages, so F1 is repaired first or with it. The suggested repair (a page with
  `deleted` is not empty) is right and small.

### M1 (MEDIUM, wrong deletions) Any 404 on a lookup is believed as "this person is deleted"

- Where: `microsoft_contacts.ts:535-536`
  `const answer = await ctx.call('import_person', { person: id }); if (!answer.ok) return answer.status === 404 ? good(null) : answer;`
  and line 582 `if (one === null) deleted.push(first);`.
- Failure: Graph answers 404 not only for a person who is gone. The connector's own head says
  "`MailboxNotEnabledForRESTAPI` is a 404" (`microsoft.ts:32`): a mailbox whose licence was taken away, one that is
  being moved, or the mailbox of another account after a new sign-in (N3). While `q` holds up to 25 ids, every such
  answer names a living person as deleted, two a page.
- The track knows the case and leaves it to TIMPVW (TIMPVM-F2: "removes nobody for good before the read is `done`").
  That rule is not enough: a mailbox that answers 404 for a while and then answers again lets the read end `done`,
  with the wrong deletions in it, because the lookups and the folder pages are different requests at different times.
- Smallest repair in the track's own file: after a 404 lookup, use the page's second call for a request that a living
  mailbox must answer (`import_account`, or `import_folder` of `home`) and hand the deletion on only when it is 200;
  otherwise return that answer's failure. Better, once TIMPVH gives the runner `readError`: believe only Microsoft's
  code `ErrorItemNotFound`. With it, change the sentence of F2.

---

## 5. Tests (question 5)

- S03's tests (`microsoft-connector.test.ts`, 1,172 lines) test more than the happy path for what belongs to the
  connector: every bad input refused before a request and without a call record (lines 708-838), 28 foreign or odd
  links (526-706), every operation a GET within its limits (1137-1170), tokens echoed by the vendor in bodies, links,
  errors and ids searched for in outputs, call records and audit rows (1078-1105), the placeholder in exactly one
  header (1107-1122), each of the three features off (254-269), refresh rotation and a refused refresh (1009-1075).
- They do NOT test state reuse, wrong tenant or wrong user for this connector; those are the framework's tests with a
  probe connector (L1).
- "its feature is off: ... granted to nobody" (line 254) proves the description's words and the refusal without the
  key, not that no tenant has it; nothing in code grants a key, so this is a matter of wording.
- Weakened: nothing. No test removed, no `.skip`, `.only` or `.todo` added; the one `describe.skipIf(!token)` is the
  new live test. No limit raised outside the track: `microsoft-harden.test.ts:101` sets `testTimeout: 120_000` for its
  own file (some tests of it up to 600 s).
- Existing test files changed, all by added lines only:
  - `packages/api-contract/test/contract.test.ts`: the key `intake.microsoft_contacts` at the end of the expected list
    and in the test's name. Not a frozen file (`tools/contract-frozen.json` does not list it).
  - `packages/server/test/connectors/registry.test.ts`: `'microsoft_contacts'` added to `KEYS` and, as the first
    entry, to `KEYS_WITH_OAUTH`.
  - `packages/server/test/intake/sources/registry.test.ts`: `'microsoft_contacts'` added to `KEYS`.
- Recorded results changed: `docs/acceptance/suites.json` (new times; "227 fixtures of 37 checks" matches the 227
  fixture folders in the tree) and `autobuild/kpi.json` K6 (shell 319.71 -> 321.34 kB, target 350 unchanged).

---

## 6. What works against the fake and may not against Microsoft (question 6)

Nothing here could be checked. The track's own list (head of `microsoft.ts`, 12.TIMPVM-4) is long and honest; I do not
repeat it. Added or weighted differently:

| What | My belief | If wrong |
| --- | --- | --- |
| `/me/distributionLists` and `/me/distributionLists/{id}?$expand=members` exist in Graph v1.0 | I believe they do NOT (about 80 %): Graph has no API for personal contact groups | the 400 becomes `refused`, `objects` leaves the groups out with `groups_not_given`: harmless, but the object `contact_groups` and two operations are dead, and every `objects` question spends one call on a 400 |
| Microsoft answers an expired client secret with `invalid_client` | high | M3 |
| a 404 on `/me/contacts/{id}` means the person is gone | false in part, by the track's own note | M1 |
| the authorization code fits into 2,048 characters | unsure | L4 |
| `/me/contacts/delta` answers | about 60 % (in the metadata, not in the guide; the track says so) | a mailbox whose default folder is empty cannot be read: `refused` on the first page |
| `parentFolderId` has the form of a folder's `id` under `Prefer: IdType="ImmutableId"` | unsure (the track calls it the costliest) | every looked-up person of a subfolder is named deleted; together with M1 this is the place where wrong deletions come from |
| a token with a raw `+` in a link | low risk | we send `%2B`; if Microsoft meant a space, every continuation is 400 -> `cursor_expired` -> a whole read each time |
| a directory with a sign-in frequency rule (Conditional Access) | high | the refresh is refused every few hours or days: `signed_out`, sign in again; right as built, but such customers will see it often |
| `scope` in the token answer | high: Microsoft leaves `offline_access` out and may write full URIs | nothing: scopes are stored, never compared |
| two preferences in one `Prefer` header; `%24select` | high that both work | named by the track |

---

## Verdict

**May merge after repairs.** The track's own code holds isolation, sign-in and secrets as far as reading can show; the
feature is off and nothing in the app starts a read. Before merge (small, in the track's own files):

1. M2: `docs/HUMAN_TODO.md` 12.TIMPVM-6 and the feature description: no customer gets `intake.microsoft_contacts`
   before TIMPVH; correct the "same ability as http" sentence for connectors that sign a person in.
2. M1: a 404 lookup is believed only after a second request proved the mailbox alive (or record it as an open
   finding with a test that asserts today's behaviour, as was done for F1, and make TIMPVW wait for it).
3. M3: a line in `autobuild/FINDINGS.md` for the owner of `connectors/oauth/refresh.ts`, and the overlap sentence in
   12.TIMPVM-1.

Before the key is granted to any customer: M3 and M4 repaired in their files, L1, L3, the live run 12.TIMPVM-4.

## Not checked

- No test, typecheck, lint or `pnpm verify` was run; the track's figures are taken from its reports.
- Nothing against the live Microsoft service; section 6 is memory.
- The TOAU framework (`connectors/oauth/*`, the callback and finish routes, the SQL functions) only as far as this
  connector uses it, not line by line; the route file `routes/oauth-callback.ts`, CSRF protection of the RPC layer and
  session code were not read.
- `run.ts` of TIMPV1 only for F1, the call path and the judging of a page; `cells.ts` not at all.
- The fake (`fakes/microsoft.ts`, 1,391 lines) and the bodies of `microsoft-harden.test.ts`,
  `microsoft-contacts.test.ts`, `microsoft-contacts-parts.test.ts` and `microsoft-fake.test.ts`: names and samples
  only, not every expectation.
- The walk of folders (`next`, `walk`, `homeAfter`, `up`, `w`) for every order of events; I read it for shared state
  and for what leaves it, not for completeness of the read.
- `ar-XB.json`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md` beyond the lines quoted.
- Whether `origin/main` has moved in a way that changes any of this after a merge.
