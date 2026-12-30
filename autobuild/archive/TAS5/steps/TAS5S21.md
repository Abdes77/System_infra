# TAS5S21 · A list that could not be read stops the copy

## Outcome

A copy of a screen is mailed only when everything on it was read. When the database is busy or a connection breaks while the copy is
made, nothing is sent and the job comes again; after its last attempt the share ends and the sender is told. Before this step such a
list was printed empty, counted nowhere, mailed as if it were complete, and a copy cannot be called back. Pages printed by id and templates stay as they are, but that no list shows a record twice.

## Read

- `packages/server/src/print/load.ts` whole (`whyEmpty`, and the places that catch: records by `store.get`, lists, totals, formulas by `evalOnRecords`, labels), `buildReport` in `packages/server/src/print/build.ts` (`isGiven`)
- `packages/server/src/share/copy.ts`, `cut.ts` (TAS5S12r), `contentsOf` and `shareSendRun` in `send.ts`; how `packages/jobs/src/run.ts` treats a `TenantBusyError` (it waits and uses no attempt)
- `packages/server/test/share/{wired,copy,send}.test.ts`, `send-support.ts` (`runContext(ws, id, over)` takes a `db` of the test), `packages/server/test/print/{load,given-page}.test.ts`
- `packages/print/src/report/list.ts` line 69 (null becomes no rows: why the fault was silent)

## Owns

- `packages/server/src/print/load.ts`, `packages/server/src/print/build.ts` (the call of `loadPrintCtx` in `buildReport` only)
- new cases in `packages/server/test/print/{load,given-page}.test.ts`, `packages/server/test/share/{wired,copy}.test.ts`; a helper in `send-support.ts`

## Do not change

- `packages/print/**`, the settings and needs of a block, `needKey`, `packages/records/**`, `packages/jobs/**`, `reports/export.ts`, `send.ts` (what it does with a thrown error is right already), any case of today.

## Interfaces

```ts
// loadPrintCtx input, off by default; buildReport sets it when the page is given (input.page), and nobody else does
failOnReadError?: boolean;
```

- **With it** an error for which `whyEmpty` answers null is thrown on, unchanged, in all four places that swallow one today: a list, `store.get` of a record, `store.labels`, and the reads of `evalOnRecords`. A limit (`tooSlow`) and a refusal (`refused`) stay what they are: an empty part that is counted, or a label's fallback. An error of a formula itself (not of a read) stays an empty value. Totals of a report throw already.
- **Without it** every line behaves as today, but for a row read twice (below): a print template, a document kept by the print jobs and a report exported by its id print an empty list. That the last is wrong too is known (`autobuild/FINDINGS.md`, F-TAS5-2) and is not decided here.
- The error reaches `contentsOf` as it was thrown: `TenantBusyError` ends nothing, also on the last attempt; any other error fails the attempt, and on the last one the share ends `failed`, `copy_failed`. No code, state or text is new.
- Slow is not failed: past the 13 s the share ends `too_large` at once and the sender is told; a list stopped by the guard is named in the mail as missing. Both stay.
- **A row that moves between two pages of a list** (every list, no option): `readList` reads up to 1,000 rows in pages of 200, each a transaction of its own; a record written meanwhile can come up twice, and the paper would show it twice. An id that was read already is skipped, with one `Set` for each list; the row that is read first stays. The other half, a row that slips out between two pages, stays as it is (F-TAS5-9): one snapshot over all pages would hold a transaction for the whole list.
- Look at `cutForSender` and `trimScreen` once with the same question: an error of the store must come out of them, not "nothing left". A fault in `cut.ts` is repaired here with a case; one in TAS10's file goes under `For the chain session:` with its proof.
- Lines for `docs/DECISIONS.md`: "a page that is given (`buildPrint` with `page`, today only a shared copy) fails when a list, record, label or formula could not be read, except for a limit or a refusal, because a copy cannot be called back; the job then tries again. Slow is not failed: past the 13 s the share ends `too_large` at once and the sender is told; a list stopped by the guard is named in the mail as missing."; "report exports by id and print templates keep printing an empty list in that case: changing it is a change for everybody who prints and stays F-TAS5-2 for the keeper."; "a list on paper skips a record it has read already on an earlier page, in every print: no document may show one record twice."

## Done when

- `pnpm test packages/server/test/share/wired.test.ts` passes with `describe('a list that cannot be read')`, at least 5 tests **through the job and the real `cutForSender`**, never an error thrown by a stand-in cut. The run gets a `db` whose read fails at the statement of the list, after the cut has answered; each case proves that it was that read (a counter), so that it cannot pass because something earlier failed:
  a `TenantBusyError`: no mail, no PDF, the share is `queued`, and the next run sends a PDF that holds the rows; the same on the last attempt: still `queued`; `Error('connection lost')`: the run fails, nothing is mailed, the next run sends the rows; the same error on the last attempt: `failed`, `copy_failed`, the sender told, no mail; the second of two lists fails after the first was read: no mail.
- `packages/server/test/share/copy.test.ts`: one case more in `describe('the copy')` (a board, which becomes a list, whose read fails: `makeScreenCopy` rejects with that very error).
- `packages/server/test/print/load.test.ts` and `given-page.test.ts`: `describe('a read that fails')`, at least 7 tests in all: with the option each of list, record, label and formula throws the error on; a limit and a refusal are counted as before; **without the option** a list, a record and a label print as today (this is what keeps ordinary printing as it is); a given page fails and the same page by its id does not. One case more in `load.test.ts`, outside that `describe`: a record that moves from the first page of a list to the second between the two reads is in the result once, and the count of rows is right.
- Taken out by hand (the option not set in `buildReport`), the new cases of `wired.test.ts` are red; the report has the line `Mutation: red`.
- `pnpm test packages/server/test/share packages/server/test/print packages/server/test/reports` passes with no case of today edited.
- `pnpm verify` exits 0 (last section).

## Out of scope

- A notice "could not be read" on paper, exports by id, a new limit of time.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; no screen belongs to this step (`apps` and `e2e` are protected). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- A test of today is changed only where this brief names it, and the report says why; no limit, count or check is loosened. Where a name differs from this brief, the code wins and the report says so.
- **Other tracks' files** are used, never changed: TAS10 (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`), TAS8 and TAS9 (the rest of `packages/server/src/assistant/`).
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`): await it, or write `void` with the reason.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Every line for `docs/DECISIONS.md` this brief gives, and each choice it leaves to you: `- TAS5S21: ...` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
