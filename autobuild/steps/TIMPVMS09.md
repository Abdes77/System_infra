# TIMPVMS09 · Documents

## Gate note

Only documents change, so no full `pnpm verify`; `node tools/verify.mjs --only check` must pass. Sections are added at the end of a file (or
after the last line of the list named); no line of another track is changed or removed: the gate compares with the last commit of TIMPVMS08, so a sentence
written in this step may still be corrected. This step may fill in the track's line in `autobuild/FABLE_OWED.md`: the one exception to rule 11 of autobuild/RULES.md. It adds nothing to the list of deferred screens (the owner's word of 23 December 2026, order 79): the screens stand in your report.
**Reviewer.** Read each sentence against the code and correct it. Rerun only the check, and only if you changed something.

## Outcome

Someone who did not build this can run it, switch it on, and knows what was never tried against Microsoft.

## Read

- autobuild/SPEC.md; autobuild/reports/TIMPVMS01.md to TIMPVMS08.md; docs/DECISIONS.md section "Final build, track TIMPVM"
- packages/server/src/connectors/types/microsoft.ts, packages/server/src/intake/sources/microsoft-contacts-parts.ts and microsoft_contacts.ts: the code wins over a report
- docs/HUMAN_TODO.md sections "Part 40: switching in (imports)" and "Connected platforms: Pipedrive (track TIMPV1)"; docs/ARCHITECTURE.md section "Reading from a connected platform (track TIMPV1)"; the last section of docs/BUILD_REPORT.md
- docs/design/part-40-vendors/outlook-contacts.md sections 3.3 and 6

## Owns

docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md (one row), docs/HUMAN_TODO.md; `- TIMPVMS09:` lines in docs/DECISIONS.md

autobuild/FABLE_OWED.md has the track's heading and the line for the review of TIMPVMS03 (sign-in) already; put the ids of that step's commits (`git log --oneline -E --grep '^TIMPVMS03[a-z]?: '`) into its last column if they are missing. The gate looks for the line.

## Do not change

Everything else.

## Interfaces

- **ARCHITECTURE** `## Reading from Outlook contacts (track TIMPVM)`; point to "Reading from a connected platform (track TIMPV1)" and do not repeat it. The connector (sign-in, three scopes, operations, both preferences), how a link is cut to its token, the order of a whole read (default folder, walk, folders) and of one of changes (walk first), the lookup of everyone removed, one cursor and one
  mark with the token of every folder, their bounds and that they hold no text of the customer, what `none` in a mark means, what a moved, removed or renamed folder and a moved person do, groups, what a cell looks like, every notice and what each code means to a person, the known limits
- the line **for TIMPVW** in the same section: of a row and a deletion of one id in one run the later one counts (a deletion that was looked up after the row is right), where Q40.340 of its spec says that the row wins; and the lists other than rows give no wait (`Paged` has no `waitMs`), so TIMPVW paces them itself
- **HOWTO**, table "Commands": one row `pnpm test:live intake-microsoft` after the one of `intake-pipedrive`
- **HUMAN_TODO**, in the part 40 section after its last line, ids `12.TIMPVM-1` and up, in its form with a `Confirm:` line each. 12.TIMP-1 to 12.TIMP-9 stand there already: refer to 12.TIMP-3 and 12.TIMP-5, do not repeat them
  1. (owner) one app in Microsoft Entra, made with a **work account** (an app made with a personal one can never be verified): account type "any Entra ID tenant and personal Microsoft accounts", platform "Web", the redirect address
     `https://app.<APP_DOMAIN>/api/connections/oauth/callback`, delegated permissions `Contacts.Read`, `User.Read`, `offline_access` and no more; a client secret with its end date noted; `OAUTH_MICROSOFT_CLIENT_ID` and `_SECRET` set
  2. (owner, before the first customer with a work account) publisher verification: a verified domain and a verified account of Microsoft's partner programme; free; without it other companies' users cannot allow the app (AADSTS90094)
  3. (owner) nobody has read Microsoft's terms for Graph for this use (our notes name no clause against it): have them read before a customer connects
  4. a work account and a personal account with the test data of section 6 of the note, a token of each, then `pnpm test:live intake-microsoft` with `INTAKE_MICROSOFT_ACCESS_TOKEN`; what it must settle is the list "Not confirmed" of TIMPVMS01 with the `TIMPVMS01 (review)` lines of docs/DECISIONS.md, copied here in short
  5. a short text a customer sends to its administrator when only that person may allow the app, with the address for it (from memory, to be tried)
  6. grant `connectors.core`, `connectors.oauth`, `intake.microsoft_contacts` to one test workspace: connect, read, move a contact, read the changes; only after 1 to 4 to customers
- **Screens owed**, a heading `## Screens owed` in your report autobuild/reports/TIMPVMS09.md, and at least three rows `| TIMPVM | TIMPVMS09 | <screen> | <what it needs> |`; the chain session places them (no screen is built here). Say it too in the track's section of docs/BUILD_REPORT.md in one line: the platform in the picker with its sign-in, and the words when an administrator must allow it, when Conditional Access stops it, and when the mailbox is not in the cloud (use a file); its two objects, folders as a choice of what to
  import, and private matters (birthday, spouse, children) left out until the person asks for them; the words for `cursor_expired` ("read again from the start") and for each notice code
- **BUILD_REPORT** `## Final build, track TIMPVM`: the steps TIMPVMS01 to TIMPVMS09 with their results, KIMP20, KIMP21, KIMP22 and K6 with their readings, the commands that
  prove it, `Not verified` (nothing was checked against Microsoft; the open facts), `Deploy: nothing to migrate, two optional variables`,
  `Frozen clauses changed: none`

## Done when

- the documents have their sections; every sentence agrees with the code; no fact is given as checked against Microsoft
- no line of another track is removed; the track's commits touch no file outside its own (the gate lists them)
- `node tools/verify.mjs --only check` exits 0

## Out of scope

Code, tests, docs/THREAT_MODEL.md (a finding of TIMPVMS07 that belongs there is named in the report for the orchestrator).
