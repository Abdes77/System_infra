# TIMPVMS07 · Harden: the connector and the source read as an attacker would

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`. The repository's typecheck does not cover test files, so run the gate's `tsc` line for yours too.

When all of that passes, run the full verify **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. One CPU stays free, and old test tenants go first:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/microsoft.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/ms-verify-TIMPVMS07.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/ms-verify-TIMPVMS07.json` and write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite (at least 63,000 tests), none failed, this step's tests in it, begun after the first line above and after the last commit of the step before, and the shared files unchanged since: if one of them changes, all of this is run again.
If only tests outside the track fail, by time or load, repeat the last two commands **once**, and name every outside test that failed, and both runs, in the report. A second failure is reported, not repeated. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
connectors/registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

Someone with a Microsoft account and with folder names, contact texts, ids and answers of their own choosing gets nothing but wrong text into a table. What was
found is repaired, each with a test. The step's review is made by an agent that saw neither this step nor the build.

## Read

- autobuild/reports/TIMPVMS06.review.md, "Found and changed" and "Not changed": the runner's count of empty pages (run.ts) is reported to the chain session and is not yours to change; do not write a test that needs it changed
- docs/design/part-40-sources-review.md section 1 (V1 to V11); docs/design/part-40-sources.md sections 4, 5, 10; docs/THREAT_MODEL.md
  section "Data from a connected platform (track TIMPV1)" and its lines on connectors, their secrets and OAuth
- whole: packages/server/src/connectors/types/microsoft.ts, packages/server/src/intake/sources/microsoft-contacts-parts.ts and microsoft_contacts.ts
- by their describe titles and exported signatures only (`grep -n "describe(\|^export"`), then what you need: the four Outlook tests and fakes/microsoft.ts
- run.ts lines 360 to 440 (what a source can do), 600 to 655 (what a page is checked for) and 860 to 960 (the slice)
- packages/server/test/intake/sources/harden.test.ts lines 1 to 130 and the tests named `A3`: how the same was done for the first vendor; for H10 packages/server/test/intake/sources/kit.ts lines 640 to 705 and run.test.ts lines 1156 to 1230
- autobuild/steps/TIMPVMS03.md "Operations", TIMPVMS04.md "The walk of folders" and "Cursor and mark", TIMPVMS05.md and TIMPVMS06.md "Interfaces"; autobuild/reports/TIMPVMS01.md "Not confirmed"

## Owns

- packages/server/test/intake/sources/microsoft-harden.test.ts (new); repairs with a test each in the three Outlook files of src, the fake and their tests
- `- TIMPVMS07:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1; packages/server/test/connectors/oauth-fake.ts; tools/checks. A fault in the runner or the kit is written in the report for the orchestrator, with file and line.

## Interfaces

Look at each row, try it, and give the report a table `| H1 | what was tried | the test |`. Each row has a describe that starts with its name and a space (`H1 links`) and at least one passing test:

- H1 links: every shape of `@odata.nextLink` and `@odata.deltaLink`: another host, a host that ends in `graph.microsoft.com`, a port, a user name, `..`, encoded slashes, other scripts' letters, two tokens, an encoded parameter name, `%zz`, 100,000 characters, no text; no request ever goes to an address out of an answer
- H2 ids: folder and group ids with `/`, `..`, `%2F`, `'`, `{{secret:oauthAccessToken}}`, 501 characters, an empty one, one that differs from another only in case; `parentFolderId` that changes from row to row
- H3 cursors and marks changed by hand: another source's, other stages, `n` outside the list, `__proto__`, a mark in the cursor, 65,536 characters, a token that belongs to another folder
- H4 answers of the wrong kind at every member either object reads: missing, null, number for text, list for object, object for list, 1e308, deep, empty; `value` that is no list; `@removed` with an id that is no text
- H5 trees and reads without end: folders that name each other, a new child for every folder, two tokens that take turns, a folder list that grows between pages, 5,000 folders: the read ends and says so
- H6 sizes: 200 folders with tokens of 2,000 characters, folder ids of 500 characters, a queue at its limit, a token of 8,192 characters; cursor and mark never over 65,536; `changes_not_kept` is said once, and the next read of changes makes no request; a page near 4 MB, one person with 5,000 addresses
- H7 slow patterns: every regular expression on 100,000 characters under 50 ms; no quadratic work over 1,000 rows or 200 folders
- H8 nothing lost without a word, in a whole read and in one of changes: moves in every direction while the read runs and between two reads, and nobody who only moved stays `deleted` after the next read; a folder that is moved into another, renamed or removed at every stage: one of the mark that answers 404 (its children, its people, its name)
  is always `cursor_expired`, never `folder_gone`; the default folder empty at first and filled later; an id `delta` sent by the vendor for a person, a folder or a group (it fits the id pattern, and the answer is then a list): `bad_answer`, never a row or a name; a contact in two answers; an empty 204 or 304 at every place of every list: the first request, one with a token or a number (`bad_answer`), one with a delta token (the token stays)
- H9 rows that are not whole: a changed row without some of its members, with `null` for them, a deleted row that carries members, a lookup that answers with another id, without members or with a folder nobody knows
- H10 sign-in: `invalid_grant`, `interaction_required`, a token that ends in the middle of a read, a new refresh token with every use, a refresh token over the limit, 401 and 403 at each stage (no licence, `insufficient_claims`), 404 at the first call (no mailbox in the cloud): each a code a screen can explain. The fake answers token requests only at `/token` and a real refresh goes to `/common/oauth2/v2.0/token`: wrap the gate after `startSource` (`setEgressForTests({ check, request })`), assert the vendor's address first, then send it on with the path `/token`;
  a token runs out by `storeTokens`, as `tokenFor` in run.test.ts does it. Both files stay as they are
- H11 secrets: tokens of the sign-in in no error, notice, log line, mark or cursor; the scopes asked for are the three, all reading
- H12 every request is a GET built from constants: no operation builds anything but a GET to `graph.microsoft.com`, whatever the input; every request has both preferences where they belong; never two at once in one read
- H13 tenant and feature: with the feature off nothing is called; nothing of one connection is kept in a module for the next; groups that are refused never stop the people
- H14 text of the customer: no folder name, person's name, address, number or note is in any cursor or mark, in a whole read and in one of changes, after every page: searched for as it is, in `\u` escapes, percent-encoded, in base64 and base64url at all three offsets, and in either case; the fake's own tokens hold none, so a find is ours

Known and not this step's: a token that a vendor sends back in `\u` escapes, base64 or pieces reaches a page (docs/THREAT_MODEL.md, "Known limits"); the place to close it is `call.ts`, closed to this track.

## Done when

- the report has `## Looked at` with a row H1 to H14, `## Findings` (severity, repair, test), `Known limits:` and the line `Open at high: 0`
- microsoft-harden.test.ts and all tests under packages/server/test/intake/sources and packages/server/test/connectors pass; the figures of the source stay at 0
- describes `H1` to `H14`; the three phases pass; last, the full run of the gate note

## Out of scope

New columns or features; the live service; the runner.
