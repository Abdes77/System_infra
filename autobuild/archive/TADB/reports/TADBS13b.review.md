# TADBS13b · Review

Three problems found and repaired, each with a test. No frozen contract file changed; no fixture changed.

## Found and repaired

1. **Serious: success claimed beside an error.** Finding 2 of the step made an error in a list that nobody
   reads `unreadable`, but `faultOf` took `PartialErrors` for read unless told otherwise. Seven operations never
   read it: `findAccounts`, `createAccount`, `getAccount`, `listAccounts`, `submitReport`, `pollReport`,
   `placesFileUrl`. `{ Accounts: [], PartialErrors: [error] }` was "no account with this marker", which leads to a
   second account that can never be unlinked; `createAccount` with an id and such an error was "done". The new
   sentence in every note ("an error in a list that this operation does not have is unreadable") was false for
   these seven.
   Repair: they call `faultOf(response, null)`. The default stays, because a fixture case of `errors.test.ts` fixes it.
   Tests: `hardening.test.ts` 1, "takes an error in PartialErrors for no answer where no list of errors is read";
   `manager.test.ts`; `errors.test.ts`.
2. **Medium: the guard for long lines (finding 6) could be passed.** It started its count anew at every line break,
   but `csv-parse` ends no row at a break between quotation marks, nor at a lone `\r` in a file of `\n`. Files of 60
   MiB made of such commas still took about 8 s, one of them with 2.5 GB of memory.
   Repair in `unpack.ts`: the count knows quotation marks, and the reader is told the three line ends, so both see the
   same rows. The same two files are now refused in 1 ms and 250 ms. Side effect: a file with mixed line ends is read
   whole, where it was refused before (line in `docs/DECISIONS.md`).
   Tests: `hardening.test.ts` 2, "counts a row as the reader does …"; `report-file.test.ts`.
3. **Medium: a short token stayed in a message (finding 9)** when Microsoft repeats it as JSON inside a text
   (`\"DeveloperToken\":\"…\"`), URL-encoded (`DeveloperToken%3D…`) or only in quotes ("The developer token '…' is not
   valid"). Repair: `NAMED_TOKEN` in `errors.ts`; texts of 65,000 characters made against the pattern take 4 ms at most.
   Tests: `hardening.test.ts` 6 and `errors.test.ts`.
   Left: a short token with a plain word before it ("DeveloperToken header BBD…") cannot be told from a sentence.

Undone in turn (`errors.ts`; `unpack.ts`; the four files of the seven operations): two tests failed each time, those named above.

## Checked without a finding

- All of `src`, the whole diff, `hardening.test.ts` and most of `conformance.test.ts`; the cases assert what their names say.
- My own attacks beyond the list: problems 1 and 2.
- Item 9: the notes against the code (only the sentence of problem 1 was wrong); the promises of the TADBS12b brief
  about requests, answers and `{}` are asserted in `conformance.test.ts`.
- The two rows in `CORRECTIONS.md` name the contract, no page. `WireError.outcome` in `wire.ts` says what they quote.
- I did not repeat the step's own undoing of its 17 repairs, and opened no page of Microsoft's.

## Commands, after the last change to code

- `tadb-checks.mjs tests hardening.test.ts:20 conformance.test.ts:150 all:320`: `4116 tests passed`, `tadb tests ok`; `scope`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `surface`, `kpi`, `fixtures all`, `changed`, `wire`, `scope frozen`: ok, run before a last correction of one character in a comment.
- Slowest hardening case: 753 ms, in a run of that file.
- **`src` changed after the step's full verify, and I did not run `pnpm verify` again** (the brief leaves it to the
  builder and TADBS14b). The line `Verify: exit 0` in the step report is untouched and holds for the code before this review.
