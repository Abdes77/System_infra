# TIMPVMS13 · Nobody is named as deleted when folders were left out

The run of this track is archived; the orchestrator runs this step by hand, without `ab.mjs`. Reports go to `autobuild/archive/TIMPVM/reports/`. Do not commit.

## Gate note

As TIMPVMS10. **No full `pnpm verify`.** TIMPVMS12 (documents) is built in the same tree at the same time: leave its files alone, and name a red that is only its half-done work.
**Reviewer.** You did not see the work. RUN the tests, plant faults, and drive reads of changes at and over both bounds of folders.

## Outcome

A person who is alive in a folder this source left out (`too_many_folders`) is never named as `deleted`.

## Read

- autobuild/archive/TIMPVM/reports/TIMPVMS11.review.md, finding 1; TIMPVMS10.md and its review beside it
- packages/server/src/intake/sources/microsoft_contacts.ts (`lookedUp`, `lookUp`, `folderList`), microsoft-contacts-parts.ts (`addFolders`, `Place`, the mark); docs/ARCHITECTURE.md, the track's section

## Owns

- microsoft_contacts.ts, microsoft-contacts-parts.ts, microsoft-harden.test.ts, microsoft-contacts-parts.test.ts
- in docs/ARCHITECTURE.md only the sentences on `too_many_folders` and on what a person in an unlisted folder means; the row and lines on it in autobuild/handoff/TIMPVM/NOTICES.md; `- TIMPVMS13:` lines at the end of the track's section of docs/DECISIONS.md

## Do not change

connectors/call.ts, packages/egress, connectors/oauth, TIMPV1's files, the files of TIMPVMS12.

## Interfaces

- When folders were left out, a person who answers 200 in a folder that is not in our list is alive as far as we know: not `deleted`. Choose the smallest way that is true to that (for one, the place remembers that folders were cut), and give the reason. It has to hold on every later page of that read, and for a later read of changes whose list is again too long.
- A person whom the lookup itself answers with 404, proven as TIMPVMS10 does, stays `deleted`. A person truly moved out of the address book (Deleted Items) while folders were left out cannot be told from the first: he stays, and the document says so.
- When no folder was left out, nothing changes: moved to Deleted Items is `deleted`, as now.
- An older cursor or mark without the new member, if one is added, is still read.
- Judge by the same question the other case the documents name: a person moved into a folder made after the walk. Repair it only if the same small change covers it without hiding true deletions; else leave it as written.

## Done when

- a test for the wrong deletion that is red without the repair, for both bounds (200 folders, 40,000 characters), on the page of the limit and on later ones; a test that a true 404 is still `deleted` then
- KIMP20 to KIMP22 stay at 100 %, 0 and 0; the gate's commands exit 0
