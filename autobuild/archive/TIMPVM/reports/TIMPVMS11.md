STATUS: DONE

# TIMPVMS11 · Texts for every notice, and one sign-in from start to finish

Proven against the made-up mailbox and a made-up token address only. Nothing was checked against Microsoft.

## What was built

- **Texts.** `connectors.importNotices.<code>` for the 8 codes of the source, one sentence each, in `en` and `ar-XB` (made with
  `pnpm i18n:test-language`). Four have a count and a form for one (`<code>_one`, as `print.notice` has); shown through `initI18n`
  for 1, 2 and 11 in both locales by hand (scratch file, removed).
- **Objects.** `microsoft_contacts.ts` takes the two labels from `connectorText('microsoft_contacts.objects.<key>')`; the same words stand
  under `connectors.microsoft_contacts.objects.contacts` and `.contact_groups` in both locales. The source writes no name for the
  default folder (the cell `folder` is empty), so there is no text for it.
- **`microsoft-notices.test.ts`** (9 tests). Reads the two source files as a syntax tree and takes the code of every object with `code`
  and `count`, also through the helpers `notice` and `groupNotice`; a code it cannot read is an error, not left out.
- **`microsoft-signin.test.ts`** (6 tests). `connections.oauth.start`, the callback on the app host, the finish on the tenant's host, with
  the definition as registered; the fake answers at the definition's own token address, through the real gate; then `import_account`.
- **`autobuild/handoff/TIMPVM/NOTICES.md`** (79 lines): codes, objects, the 13 codes that end or delay a read, screens owed, "For TIMPVW".
- Four `- TIMPVMS11:` lines in `docs/DECISIONS.md`.

## Done when

**1. One list of codes in NOTICES.md, the catalogs and the source, held by the test.** `changes_not_kept`, `default_folder_unknown`,
`folder_gone`, `group_gone`, `groups_not_given`, `internal_address`, `members_cut`, `too_many_folders`. Source and NOTICES.md must be equal,
with key and sentence. Each code must have a text in both locales. The catalog group is shared with track TIMPVG, so the other way round
the test asks that each text's code is named in some file of `intake/sources`, not that it is Microsoft's.

**2. The sign-in test passes, and is red for each fault.** Looked for in every form of `needles.ts`: client secret, code, verifier, both
tokens and the state, in every row of every tenant table of both tenants (audit, outbox and call records among them), the log lines, the
answers of finish, status and `import_account`. In the addresses of start and callback the state (and the callback's code) stand by
design; there the client secret, the verifier and the tokens are looked for. The refused states (used twice, another tenant's, another
person's with the same rights, 11 minutes old) send no request at all and change no row of the tenant they were tried in. The other
tenant has a connection with the same id, and the person who tries is an administrator there too.

Each fault was planted alone, the file put back and compared; `git diff` afterwards was the same as before.

| Sign-in fault | Result |
| --- | --- |
| S01 tokens stored in another connection of the tenant | red, 2 |
| S02 the state is not used up | red, 1 (used twice) |
| S03 the state's tenant not compared at first; S04 in neither place | red, 1 each |
| S05 the state's person not compared | red, 1 |
| S06 a state lives 10 hours (two functions of the local test database changed, then restored and compared) | red, 1 |
| S07 `clientAuth: 'basic'` | red, 5 |
| S08 no `extraParams` | red, 1 |
| S09 another token address | red, 6 |
| S10 another verifier in the exchange | red, 5 |
| S11 the refresh token not stored | red, 1 |
| S12 access token in the audit row; S13 refresh token in the outbox; S18 access token in the call record | red, 1 each |
| S14 verifier in the audit row of the start | red, 2 |
| S15 the token request in the log; S16 the client secret in the log as part of a base64 text | red, 2 each |
| S17 the code in the finish's answer | red, 5, by the changed answer; not proof of the search in it |
| S19 the token request in the log after a refusal | red, 1 |
| S20 the verifier in the start's address | red, 1 |

| Notices fault | Result |
| --- | --- |
| N01 a text taken out of `en`; N02 out of `ar-XB` | red, 2 and 1 |
| N03 a code made by a function | red: the reading of the source throws, so no test of the file runs |
| N04 a new code in the source | red, 3 |
| N05 a row taken out of NOTICES.md; N06 a text no source gives; N10 a sentence changed in the catalog only | red, 1 each |
| N07 the label written into the source; N08 another label in `en`; N09 none in `ar-XB` | red, 1 each |
| N11 the label missing in the server's catalog | red, 2 |

`oauth/{callback,start,store}.ts` and `call.ts` were changed for these faults only and are as before (`git status` does not name them).

**3. The gate's commands**

- `pg_ctlcluster 16 main start` (was running), `node tools/db/ensure.mjs`: `db ok`
- `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors packages/i18n`: exit 0, 39 files, 1,945 passed
- `tsc --noEmit` of the two new test files: exit 0
- `node tools/verify.mjs --only typecheck` beside `--only lint`: exit 0 both; then `--only check`: exit 0
- After these, three advice cells of NOTICES.md were reworded; `microsoft-notices.test.ts` was run again: exit 0, 9 passed
- Not run: the full `pnpm verify` (as the brief says) and any live check.

## Deviations:

- The three functions of the flow run through their procedure and routes, not called directly: so the browser's answers and the log
  lines are searched too.
- `folder_gone` has no count: one folder may be reported once for each person looked up in it, so the sum would be wrong.
- One test beyond the brief: the token address refuses with a text that names the secret, the code and the verifier.

## What stays open

- The codes that end a read (`signed_out`, `cursor_expired` and 11 more) have no text in any catalog; NOTICES.md proposes a sentence for
  each under `connectors.importErrors.<code>`. Whoever owns the kit or TIMPVW adds them. The failed sign-in codes (`oauth_...`) have none either (TOAU).
- The column labels are Microsoft's own names (`givenName`); TIMPVW needs words for them.
- The head of `connectors/text.ts` still says that the Slack message is its only text; not in "Owns", so left.
- The fake's code is 48 characters. Whether a real one fits `MAX_CODE_LENGTH` (2,048; finding L4) is not shown by this test.
- When TIMPVG is merged, `importNotices` conflicts in both locales: keep both sides, then `pnpm i18n:test-language`.

No fault was found in a file under "Do not change". Existing code (rule 14): no search, nothing generic was written; the syntax tree
comes from `@swc/core`, which `tools/checks` uses already. No screen (rule 16): out of scope in the brief.

Skipped: nothing new. The live test against Microsoft stays with the owner (HUMAN_TODO 12.TIMPVM-4).
