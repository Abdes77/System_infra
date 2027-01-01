# Review of TIMPVMS11 · Texts for every notice, and one sign-in from start to finish

Verdict: **passes, after repairs to the two tests and to NOTICES.md.** No product code was changed by this review. One fault in the
source, outside what this step owns, stays open (finding 1). Everything ran against the made-up Microsoft; nothing was checked against the real one.

## Findings

1. **SHOULD, open, not repaired: a living person is named `deleted` when the limit of folders is met.** `lookedUp` in
   `packages/server/src/intake/sources/microsoft_contacts.ts` takes every folder that is not in the list for one outside the address
   book. A folder left out by `too_many_folders` is not in the list either. Shown with a scratch test (removed): a mark from a whole read,
   201 folders added, one person moved into the last of them, then a read of changes: `done`, the person in `deleted`, notice
   `too_many_folders`; a whole read after it does not have the person either, so nothing puts it right. docs/ARCHITECTURE.md, "Known
   limits", does not name it. The step owns only the two labels of that file, so: NOTICES.md now tells TIMPVW to take nobody for deleted
   with that notice, and docs/DECISIONS.md has a line. **For the orchestrator:** repair it (while folders were left out, a person in an
   unlisted folder is a row or ends the read, not a deletion), or name the limit in ARCHITECTURE and "For TIMPVW" (TIMPVMS12).
2. **SHOULD, repaired: the search for secrets did not look at the headers of the finish's answer.** With the access token in a header of the
   finish, and with the code in a header of a refused finish, all 6 tests stayed green. `get` now keeps every header, and `finish` in
   `microsoft-signin.test.ts` looks through each answer for the client secret, state, code and live tokens. Both faults are red now.
3. **SHOULD, repaired: a new notice code could get past the list.** Five ways were green: the maker handed on (`map(notice)`), the maker under
   another name, `{ ...notice(..), code }`, `x.code = ...`, and a notice made in a new file the source imports. The reader in
   `microsoft-notices.test.ts` now refuses the first four and follows the source's own imports for the fifth; four cases were added to its
   own test. The kit's shared files are left out by name, since `joinFields` of `cells.ts` makes a notice this source does not use (asserted).
4. **SHOULD, repaired: NOTICES.md did not say that TIMPVW must start a whole read itself** after `changes_not_kept` and after `cursor_expired`
   in a read of changes. Shown: after a folder of the mark is gone, the same mark gives `cursor_expired` each time.
5. **MINOR, repaired in NOTICES.md:**
   - "Two wrong deletions remain" was not all of them (finding 1).
   - The failed sign-in was said to give `oauth_...` codes; `finishOAuthFlow` also gives `tenant_locked`, `connector_off`,
     `secrets_unavailable`, `connection_missing`, `connection_disabled` and codes of the gate.
   - `group_gone` advised only to import again, which does not bring a deleted list back.
   - The advice for `default_folder_unknown` was hard to read; "at most 200 folders" now says "besides the main one".
   Some lines were shortened for it; the file has 80 lines, the most allowed.
6. **MINOR, open:** the head of `connectors/text.ts` still says that the Slack message is its only text and that the server translates no
   labels. Not in "Owns".
7. **NOTE for merging TIMPVG:** a sentence belongs to a code, not to a source, and six of the eight name Outlook. If another source ever gives the
   same code, its people would read "Outlook". Today no code is shared: Pipedrive and Google contacts (as on its branch) use others.

The sentences in both catalogs were read against the code that gives each one; all eight are true and were left as they are. The labels were
followed to their callers: `objects` of the source, the case in `microsoft-contacts.test.ts`, and the catalogs. No screen uses them yet.

## Faults planted

One at a time; each file put back and compared byte for byte. `packages/{server/src,i18n,egress,db}` are identical to the commit.
"First" is the builder's test, "now" the repaired one.

| Fault | First | Now |
| --- | --- | --- |
| Tokens stored in another connection | red | red, 5 tests |
| The state's tenant not compared (both places) | red | red, 1 |
| The state's person not compared | red | red, 1 |
| The token address asked before a state is refused (finish: unknown, used, expired, other tenant) | red | red, 3 |
| The token address asked before another person is refused | red | red, 1 |
| The token address asked by the callback for a dead state | red | red, 2 |
| A state lives 10 hours: in take and peek; in peek only (database functions) | red | not run again |
| A state is not used up by the take (database function) | red | not run again |
| Access token in the audit row; refresh token as base64 in the outbox; access token in the call record | red | red, 1 each |
| Access token among the stored scopes | red (by the changed answer of `status`) | red, 1 |
| Token request in the log; verifier on stdout; code as hex on stderr | red | red, 2 each |
| Access token in a header of the finish | **green** | red, 5 |
| Code in a header of a refused finish | **green** | red, 3 |
| A text taken out of `en`; out of `ar-XB` | red | red |
| A new code in the source; in the parts file | red | red |
| The five ways of finding 3 | **green** | red |

- The three "asked before" faults were green at first because my planted request was malformed and the gate refused it; with a proper token
  request they are red. So the refused states really are shown to ask nothing.
- Database functions: my first try changed them in the local `erp_dev`, which the tests do not use, so it proved nothing. Then in `erp_test`.
  In both the definition, owner and rights were compared after restoring: identical.

## Commands, after the last change

- `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors packages/i18n`: exit 0, 39 files, 1,945 passed
- `tsc --noEmit` of the two test files (small tsconfig in `.tmp/`, removed): exit 0
- `node tools/verify.mjs --only typecheck` beside `--only lint`: exit 0 both; then `--only check`: exit 0
- Before: `pg_ctlcluster 16 main start` (was running), `node tools/db/ensure.mjs`: `db ok`

## Not run, not shown

- The full `pnpm verify` (as the brief says), browser tests, any live check.
- The search covers the tenant tables, the log and the answers; the tables of the platform database are not searched (the brief does not ask it).
- Two finishes of one state at the same moment were not tried here.

No frozen contract file was changed. No file under "Do not change" is changed, and none was found wrong. HANDOVER.md was left alone.
