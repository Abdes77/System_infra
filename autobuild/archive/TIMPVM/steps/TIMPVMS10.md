# TIMPVMS10 · Repairs after the outside reading: wrong deletions, answers without content, proof of cleaning

The run of this track is archived; the orchestrator runs this step by hand, without `ab.mjs`. Reports go to `autobuild/archive/TIMPVM/reports/`. Do not commit.

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. Run `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors`, a `tsc --noEmit` of the test files you changed (typecheck leaves them out; pattern: a small tsconfig in `.tmp/`), then the three phases: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. **No full `pnpm verify`**: it runs at the closing.

**Reviewer.** You did not see the work and you are asked to break it. RUN the tests, plant faults (take out each repair by itself and see its test red), follow each changed function to all its callers, and drive reads of changes with a mailbox that dies and comes back at every request in turn. The gate's commands again after a change of yours.

## Outcome

A living person is never named as deleted because the mailbox did not answer; an answer without content never ends a read as complete.

## Read

- autobuild/archive/TIMPVM/reports/outside-reading.review.md: M1, M4, N3, section 4 and 6; `.tmp/timpvg-fable-s09.md`: MUST-2, S2, N2, N4, F04, F05 (questions to ask of our source, not our faults)
- docs/ARCHITECTURE.md "Reading from Outlook contacts (track TIMPVM)"; docs/DECISIONS.md, section "Final build, track TIMPVM"
- packages/server/src/intake/sources/microsoft_contacts.ts, microsoft-contacts-parts.ts, connectors/types/microsoft.ts, define.ts (`pace`), run.ts (how a page is judged)
- packages/server/test/intake/sources: microsoft-contacts.test.ts, microsoft-harden.test.ts, fakes/microsoft.ts, the kit

## Owns

- microsoft_contacts.ts, microsoft-contacts-parts.ts, connectors/types/microsoft.ts (only if a repair needs it) and their tests, the fake
- `- TIMPVMS10:` lines at the end of the track's section in docs/DECISIONS.md; sentences of the track's own section of docs/ARCHITECTURE.md that become wrong; the track's TIMPVM-F2 line in autobuild/FINDINGS.md

## Do not change

connectors/call.ts, packages/egress, connectors/oauth, and TIMPV1's files (define, run, answer, cells, table, wait, kit, cases, pipedrive).

## Interfaces

- **M1.** `lookedUp` takes every 404 of `import_person` for "deleted". Graph also answers 404 when the mailbox is gone, moving or without a licence (`MailboxNotEnabledForRESTAPI`), or is another person's after a new sign-in. Hand a deletion on only when, AFTER the 404 and in the same page, a request that a living mailbox must answer came back 200.
  - `import_account` (`GET /me`) is NOT such a request: it reads the directory, not the mailbox. `import_home` or the default folder is. Choose, and give the reason. It must also hold while the default folder is unknown and when the address book is empty.
  - When the proof is not 200: that answer's failure, except that a 404 of the proof must become a code that lets the caller neither delete anybody nor end in `done`; say which and why. Nothing found in that page is handed on, and the cursor does not move.
  - The other ways to a `deleted`, each to be judged by the same question: a person who answers 200 with a folder outside the address book, a person whose folder answers 404 for its name, and `@removed` handed on anywhere without a lookup.
  - `pace.maxCalls` may be raised (at most 4; times `timeoutMs` at most 15,000), or a page looks up fewer people. State the calls for 1,000 true deletions before and after. One proof may serve every 404 of the page that came before it.
  - `folder_gone` for a folder that is not in the mark passes over its people with a notice: check whether a dead mailbox can end `done` that way with people missing, and repair it by the same proof if so.
- **Answers without content.** For every request of a whole read and of one of changes, in the middle of it: a 200 with `{}`, with `{"value":[]}` and no link, with `value` missing, an empty body, an empty 204. None may end a read as complete or as "nothing changed" when Microsoft must send a link; where a list may lawfully end without one (folders, groups), say why and leave it.
- **Proof of cleaning.** The tests that look for planted secrets must fail when the cleaning is taken away: show for each source question (account, objects, fields, page) that the vendor's echo reached our code as parsed data (the cleaned mark stands in the answer), and that the test is red when what `callConnector` returns is not cleaned (try it, put it back). Repair the tests that prove nothing.
- **Members never read.** Name in ARCHITECTURE every member of a Graph contact that is not asked for or is dropped (from the `$select` and the Graph types). Build none.
- **N3.** The kit or the source cannot compare accounts; write into the "For TIMPVW" line that the caller keeps the account's id beside the mark and compares it before EVERY read. Correct TIMPVM-F2: with the repair, what remains for TIMPVW.

## Done when

- each repair has a test that is red without it, said so in the report for each; a mailbox that answers 404 for a while at any request and then lives again never leads to a deletion of a living person (a test that tries every request in turn)
- KIMP20 to KIMP22 of `microsoft_contacts` stay at 100 %, 0 and 0; the gate's commands exit 0

## Out of scope

Texts of notices, the sign-in test, HUMAN_TODO, THREAT_MODEL (TIMPVMS11, TIMPVMS12).
