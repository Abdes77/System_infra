# TPREP1S04 · Starting and reading

## Outcome

Whoever may change a record can start a checklist on it, and whoever may read a record sees its checklists; nobody else learns that they exist. The server says what each person may do with a checklist, from the same rules the procedures use.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` 5.1 (whole code block; "Which …" points only where they name checklists), 6, 6.1 (rows `.start`, `.on`, `.get`, and the paragraph "What a person may do comes from the server"), 7; `autobuild/SPEC.md` Q50.104, Q50.110, Q50.116, Q50.119
- `packages/server/src/comments/store.ts` whole; `packages/records/src/store/rights.ts`; `packages/db/src/command-log.ts`

## Owns

- `packages/server/src/checklists/{start.ts,read.ts,can.ts,holders.ts,access.ts}` and lines in `index.ts`; procedures `.start`, `.on`, `.get`
- tests: `packages/server/test/checklists/{start.test.ts,read.test.ts,can.test.ts}`; the K1, K2 and assistant lines of these procedures

## Do not change

- `packages/records`; the store of comments (copy the pattern, share no code by moving it).

## Interfaces

- `access.ts`: the one place that answers "may this person read, change, fill this checklist". Readable: any of its subjects is readable with the person's own store. Changeable: any subject the person may change (`mayWrite(…, 'update')`). Fillable: changeable; or the named filler with read; or a registered holder's `mayFill` with read. Every later step asks here and nowhere else. It has two forms: before the transaction with the person's store, and inside it, where it takes the row of the record the right comes from (`holdReadable`) **before** the checklist's row and asks `mayWrite` with the transaction's own handle (common page, order of locks); afterwards the caller checks that the record is still a subject. Of several subjects it uses the first by type and id that gives the right.
- `startChecklist(c, input)` and `checklists.start` `{ commandId, id, template, subject }`: exactly design 5.1. `id` comes from the caller; the same id again with the same subject and template answers `repeated: true`; with others `not_found`. **A template by id or by origin must be offered** for the record's type and class (`offeredFor`) and not archived, else `not_offered`; an exact `versionId` is always allowed (an older one, one archived since), because a device or a module had it already. The checklist pins the version; its title is the template's name in the company's language.
- `checklistOf`, `checklistsOn` in the forms of design 5.1. Subjects the person cannot read are left out of `subjects`, and `hiddenSubjects` counts them (a number, no title, no type). `ChecklistHead` holds id, title, state, locked, how far (answered of asked), who, when.
- `can.ts`: `canOf(…): { fill, choose, complete, reopen, setPhotoAside, removeDraft, erase, report, start }` with `blocked: 'support' | null` (the member `stage` of the design belongs to processes). S05 to S09 and S11 fill in their member's rule in this file.
- `registerChecklistHolder(key, { mayFill, holds })` as design 5.1; nobody registers one in this track.
- A support session and an API key have what their own rights give; an API key starts and saves, and `reopen` and `erase` need a person.

## Done when

- `pnpm test packages/server/test/checklists packages/server/test/isolation/procedures.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant` passes
- a record one may not read: `.on`, `.get`, `.start` answer `not_found`, the same as for an invented id and for another company's
- a checklist on two records, one readable: all of it is read and the other record's title and type appear nowhere in the answer
- the same id twice at once makes one checklist; with another subject or template `not_found`; an older and an archived version by `versionId`; an origin nobody used yet is written once by eight starts at once
- `access.ts` and `can` answer for the named filler without the right to change: fill, and nothing else; a holder's `mayFill` counts only with read (the procedure's own test comes with `.save` in S05)
- a template not offered for the type, and an archived one, by id and by origin: `not_offered`; the archived one's exact version starts
- a table-driven test runs `can` for every role of the matrix against the outcome of each procedure that exists
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Saving answers (S05), files (S07), attaching to a second record (S06; the test may write the row itself).

**Owed on Fable**: the review of a new rule for who may read and change something.
