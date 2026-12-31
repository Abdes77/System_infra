# Review of TIMPVMS07

Two faults in the source, both of them gaps in repairs this step made. Both are repaired, each with a test that failed before the repair. Open at high: 0.

## Found and changed

1. **Medium: finding 3 was repaired within one page only.** Rows that named two folders on two pages, or one of the two again after a page that named both, still made that folder the default one. It was then passed over as read, and its people were missing without a notice.
   Now only the first page of the default folder's people names that folder, and a later page that names another takes it back (`homeAfter` in `packages/server/src/intake/sources/microsoft-contacts-parts.ts`, used by `defaultPage` in `microsoft_contacts.ts`). The read ends with `default_folder_unknown`.
   One exception: when a read of changes knew the default folder before its walk, it stays, because the walk left it out of the list.
   Tests: H2 "the default folder, page by page: ..." (three cases, each in a whole read and in one of changes) and a case in `microsoft-contacts-parts.test.ts`.
2. **Low: a group whose own answer has the id `delta` became a row.** H8 of the brief wants `bad_answer`, never a row, for a person, a folder and a group; only the list of groups was checked. `rowId` now judges people and groups alike. Every other id a group gives itself is taken as before. Test: H8 "`delta` for an id ...", extended.

Both have a line in docs/DECISIONS.md.

The cost of repair 1: when `import_home` finds nobody and the first page has no usable row, a later page no longer names the default folder. The read says `default_folder_unknown`, and the next read of changes asks for that folder again.

## Not changed

- **TIMPVM-1** (`packages/server/src/intake/sources/run.ts` lines 927 and 946) is as the step's report says: open, medium, for the orchestrator. Its test asserts today's behaviour, so whoever repairs run.ts must turn its last expectation round in the same change.
- **One more known limit, low, found by reading and not run:** a lookup takes every 404 as "this person is deleted". If the whole mailbox starts to answer 404 in the middle of a read of changes, the people waiting to be looked up are named as deleted until a request for a folder stops the read. The source sees only the status, so it cannot tell the two apart. For TIMPVW: do not remove people for good before the read is done.

No frozen contract file changed. No file was copied from elsewhere, and no duplicate of existing code was found.

## Checked

- The diff, the three source files and all of `microsoft-harden.test.ts` against rows H1 to H14 and "Done when".
- Four repairs taken out one at a time: finding 1, finding 2, finding 4 (`ahead`) and finding 6. The named tests failed each time. The source was put back and compared byte for byte.
- The copy of the full run: 73,522 tests, 73,471 passed, 0 failed, 51 pending, begun 2026-12-23T23:17:38Z; the counts for H1 to H14 are those of the report; the seven shared files still have the hashes taken before it.

## Run, with the changes in place

- `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors`: exit 0, 1,481 passed in 30 files (1,477 before, 4 new)
- `.tmp/intake-sources/microsoft_contacts.json`: `missing`, `repeated`, `badRequests`, `badBuilds` and `found` 0 (`rows` 428, `requests` 679)
- `pnpm exec tsc --noEmit` on the two changed test files: exit 0
- `node tools/verify.mjs --only typecheck` and `--only lint`, side by side: exit 0 and 0
- `node tools/verify.mjs --only check`: exit 0
- No new full `pnpm verify`: source and test changes are under `intake/sources` only, and the gate note asks for none then.
