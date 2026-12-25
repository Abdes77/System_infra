# TADRS15 · [after TADS, TADM] Review 1 (Fable): the door's edit, isolation

Brief to be corrected from TADRS04. A review: it reads and reports, it changes no code. Fable at high effort; while the account's weekly Fable usage is 70 % or more, Opus at high effort with one line in `autobuild/FABLE_OWED.md`, repeated on Fable after the reset.

## Outcome

A written answer to one question: can the third argument of the fake, or the frame that uses it, change what leaves the server, show a token, or let one tenant's request pass for another's?

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.2203 Q41.1509`
- `packages/server/src/advertising/transport/{fake,page,index}.ts` as they are, and this track's diff of them: `git diff $(git merge-base HEAD origin/main) -- packages/server/src/advertising/transport`; `packages/server/test/advertising/transport/fake.test.ts`, `page.test.ts`
- `PS/connect.ts`, `PS/look.ts`; `P/index.ts` (what it takes from the door)
- **not** the reports of the builders

## Owns

- `autobuild/FABLE_OWED.md`

## Done when

- the report has `Reviewed on:` (the model), `Read:` (files and commit), `Findings:` (each: how serious, file and line, the way to it step by step, the test that would show it; or "none"), `Looked at and found sound:` (at least eight ways tried in thought)
- answered one by one: outside `APP_ENV=test`; a fake that outlives its test; the id of a Page before it was checked; what a log, an error or a stored row could hold of it; `ADS_APP_RATE` through the door's index; the two looks `checkAccount` and `staysInAccount` in the frame, for managed and connected rows; a managed request without `objects`; the manager row a managed run writes
- `C tests packages/server/test/advertising/transport PS/` and `C scope TADRS15` pass

## Out of scope

- Repairs (TADRS17). Money (TADRS16).
