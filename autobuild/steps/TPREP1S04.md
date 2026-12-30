# TPREP1S04 · Starting and reading

## Outcome

Whoever may change a record can start a checklist on it, and whoever may read a record sees its checklists; nobody else learns that they exist. The server says what each person may do with a checklist, from the same rules the procedures use.

## Begin here: a draft exists, nothing of it was ever run

Another agent wrote this step ahead in a second work copy, by reading only, on the drafts of the steps before it: `git apply --3way --exclude='autobuild/*' autobuild/failed/TPREP1S04-ahead.patch`. It is a draft, not a finished step. Where an earlier step was changed since, the code in the tree wins. Read the draft against this brief, repair it, run everything the brief and the notes name, and judge its decisions: those you keep become `Decision:` lines.
- From the review of S02: the database lets a checklist refer to a version that is still a draft. `startChecklist` takes published versions only, also for an exact `versionId`; test it.

- S03 is finished and was changed after this draft: read "Deviations" in `autobuild/reports/TPREP1S03.md` and `TPREP1S03.review.md` first (`from` is `'own' | 'origin'`, `templateOf` takes `{ tx, actor }`, the API's `CONFLICT` gives only the reason `version`; `takeOrigin` was repaired; the "at once" tests did not race: see how the review made them race and do the same here).
- `main` 5656e4d24a is merged. It changed files this draft changes too: `docs/ARCHITECTURE.md`, both i18n catalogs, the assistant's `en.json`, `billing-stage/matrix.test.ts`, `isolation-inputs/types.ts`, `isolation/world.ts`.
- Known red of `main`, not of this track: `packages/server/test/billing/advance-notices.test.ts` and `ended-debt.test.ts` are green alone and red when they run together (they seem to share one cursor of the billing sweep; not proven). If the full verify is red by these only, say so and run the part again.

Its notes, as written then ("System_infra", "scratchpad" and "uncommitted" there mean the second work copy):

> TPREP1S04 is written in /home/user/tprep1-next (nothing committed). NOTHING WAS TESTED: no vitest, verify, check, build or database command ran.
> Ran only: `tsc -p packages/server` (0 errors), an ad-hoc tsc over the new and changed tests (no error in the checklist, K1-input or part-50 files; 13 elsewhere, 6 of them in isolation/world.ts, on lines I did not write; no before/after comparison), Biome with --write on the changed files (clean).
> New, packages/server/src/checklists/: access.ts, holders.ts, can.ts, start.ts, read.ts. New, packages/server/test/checklists/: start.test.ts, read.test.ts, can.test.ts.
> Changed in packages/server: src/checklists/index.ts, src/procedures/checklists.ts, src/assistant/{card.ts, rules/checklists.ts, locales/en.json}, test/checklists/support.ts, test/isolation/world.ts (each tenant starts a checklist), test/isolation-inputs/{checklists,types}.ts, test/billing-stage/matrix.test.ts.
> Changed elsewhere: packages/api-contract/src/contract/checklists.ts, packages/i18n/locales/{en,ar-XB}.json (ar-XB by `pnpm i18n:test-language`), packages/permissions/test/matrix/part-50{.test,-oracle}.ts, docs/ARCHITECTURE.md section 10 (one row).
> Builder must run: `pnpm test packages/server/test/checklists packages/server/test/isolation packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/api-contract packages/i18n/test/i18n.test.ts`; `node tools/verify.mjs --only typecheck`, then `lint`, then `check`; the full gate and the count baseline.
> Most likely to need a fix on the first run: can.test.ts "hold the record until the change ends" (reads pg_locks as the app role); read.test.ts (inserts answers, photos and files by SQL); K1 `start` (must stay before `templates.save`, which sets a class); assistant grounds and card tests.
> Lock order: command, record (`holdReadable`, then `mayWrite` on the same transaction), template, checklist `for update`; then the subject link and filler/holder are asked again. Unknown, foreign and unreadable all give the same NOT_FOUND; FORBIDDEN only to who may read.
> Decision: the look for an existing id comes before the template, so a repeat still answers `repeated` after archiving or a newer version. A repeated command whose checklist was removed is `not_found`.
> Decision: `ChecklistView` also has `hiddenSubjects` and `doc` (the pinned document, for the fill screen's rules). `by` and `who` are member names, never ids; null for a link or a former member.
> Decision: `.on` answers `can` per checklist plus `can.start` and `blocked` for the record. In a head, who/when is the completion, or the start while it is a draft. The list has no paging or limit.
> Decision: in `can` only `fill` and `start` have rules; the other members are false until their steps add them. `blocked` is `support` for every support session.
> Decision: `registerChecklistHolder` returns a remover (common page), not `void` (design 5.1). I wrote no line in docs/DECISIONS.md; copy these into the step report.
> Brief against code 1: no company language is stored anywhere, so the title is the template's `en` name.
> Brief against code 2: "an API key starts and saves", but keys reach only procedures marked `publicApi`. I did not mark these (365-day public promise, frozen key tests); the functions themselves accept a key's actor, untested.
> Brief against code 3: `blocked` has no word for the billing stage, so `can.start` may be true in a read-only workspace while the call answers TENANT_READ_ONLY.
> Assistant: a start by `versionId` gets no card, because names are looked up by template id or origin key; by template or origin it does.
> Faults of earlier steps: none found in what I read of S01, S02, S03 and S07; I did not review S08. S07's CONTRACT line in docs/DECISIONS.md still has the placeholder sha256 `TO-BE-FILLED-FROM-pnpm-contract:record`.
> Still owed: the independent review of this access rule (brief: "Owed on Fable").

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
