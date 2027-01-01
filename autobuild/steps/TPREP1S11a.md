# TPREP1S11a · Small pictures for the report

## Outcome

Every photo of a checklist gets, once, a small safe copy that a report can print, made in slices that fit into the time and memory of one run. Nothing shows them yet; the report of S11 calls this.

## Read

- `autobuild/steps/TPREP1-common.md`; `autobuild/SPEC.md` Q50.113; `docs/design/part-50.md` 12
- `safePicture` and HOWTO "Make a foreign picture safe"; `packages/server/src/print/images.ts` (5 MB a picture, 10 MB a document, which types it prints); `packages/jobs/src/run.ts` (`RUN_LIMIT_MS`, `{ again }`)
- `packages/server/src/files/take.ts` (`heldFile`), `packages/server/src/checklists/{photos,erase}.ts`

## Owns

- `packages/server/src/checklists/small-pictures.ts` (new)
- tests: `packages/server/test/checklists/small-pictures.test.ts`, a fixture of photos made in the test

## Do not change

- The limits of `images.ts` and `safePicture`; the tables; `erase.ts` (it releases `small_file_id` already; a fault there is repaired with a test and named).

## Interfaces

- `makeSmallPictures(ctx: JobContext, { checklistId, until }): Promise<'done' | 'more'>`: takes the photos that are `clean`, not set aside and have no `small_file_id`, by position; for each `safePicture` with one width, its WebP written as `heldFile` (row, bytes, `clean`). It stops before `until` (at most 12 seconds of a run) and answers `more`. No job, no procedure of its own.
- **The last change of each picture** takes the checklist's row, then sets `small_file_id` only while the photo is there and it is null (the trigger of S02 lets exactly this through on a locked checklist). The photo is gone, or another run was faster: it releases its own file. So an erasure at any moment leaves nothing behind.
- One picture at a time in memory, never inside a change. A picture that cannot be read is no failure: the function remembers nothing and S11 prints its line; a run does not try it again in the same round (its id stands in the `{ again }` payload, at most 300).
- The width is chosen so that 300 pictures stay under the document's budget together with its text; the number and the reading of the fixture stand in the report as `Decision:`.

## Done when

- `pnpm test packages/server/test/checklists packages/server/test/files packages/server/test/isolation/tables.test.ts` passes
- 300 photos (detailed ones, not one colour): all small ones together under the budget; no slice over its time (work counted, an injected clock); peak memory bounded by one picture (`tools/test/work.ts`)
- killed after the row, after the bytes and before the last change, then run again: each photo has one small picture and no other file is left after the next sweep
- two runs at once; erased, and removed as a draft, in the middle: no file left after the sweep
- a locked checklist gets its small pictures and nothing else of it changes; an unreadable, a refused and a set-aside photo get none
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- The document, its job and its procedures (S11).

## Corrections after the merge of main

Read in the code on 31 December 2026, at main ac70546eec, which is merged into this branch since. Where a line here differs from the brief above, this section wins; `main:` in a path means the merged code. Nothing here changes what is required.

- "its WebP written as `heldFile` (row, bytes, `clean`)": `heldFile` as built writes only the row, status `uploading`, and needs `size` and `sha256` beforehand; the bytes follow, and **`heldFileStored(tx, fileId)`** makes it `clean` in the last change and throws `unknown_file` if it was let go (branch: `packages/server/src/files/take.ts`; not named in the brief).
- `safePicture` has no caller in main's product code; this is its first. It returns `picture_busy` (the only error worth another try) and `picture_unavailable` (this server lacks a file; says nothing about the picture): neither may be treated as "unreadable" (main:docs/HOWTO.md:3058). It waits 8 s and may then take 10 s: with 12 s of work per slice give a `waitMs` that fits into `RUN_LIMIT_MS` = 20,000 (main:packages/jobs/src/run.ts:71).

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- `picture_busy` now also means that the server could not start a thread for the picture, twice (`packages/server/src/images/safe.ts`; HOWTO, "Make a foreign picture safe"). The brief's rule holds: try again later, never "unreadable".
- Object store: a null of `head` no longer proves that an object is gone, only the null of a read does (`packages/server/src/adapters/object-store.ts`, comments at `head` and `notThere`). Decide "the bytes are not there" with a read.
