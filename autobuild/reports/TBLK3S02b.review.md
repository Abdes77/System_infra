# TBLK3S02b · The run: review

No fault was found in the code of the run: no way to a call that skips one of steps 1 to 5. Four weaknesses
were found in its tests and repaired. Only two test files changed; no source file, no frozen file.

Frozen contract files changed by the step or by this review: none.
Files under "Do not change" (`RuntimeDataProvider.tsx`, `data/keys.ts`, `data/modules.ts`), `autobuild/steps/tblk3.sh` and `autobuild/steps/tblk3-main-shell`: not changed.

## Problems found and what was changed

1. **KB5 held only after the cases above it (medium, test).** `pnpm test packages/runtime/test/modules/run.test.ts -t KB5`
   failed at once (`press 0 ended: expected undefined to be defined`, seed 6041, path 0:0): the code of the
   run and the namespace `modules` are loaded with the first run, the random cases wait three turns, and that
   was enough only because earlier cases of the file had loaded both. The proof of "one press never has two
   effects" depended on the order of the file. Now a `beforeAll` of the KB5 group loads the code and the texts.
   `-t KB5` and each of the four kinds alone pass; every other group of the file already passed alone.
2. **An assertion that asserted nothing (low, test).** In "the first thing that is wrong ends it", step 1 read
   `resolves.toMatchObject({})` for the second press, and that press was not the same button (it had no
   event, so another key): it ran and was refused as a preview, and the first outcome was cut with `slice` to
   hide its message. Now the second press is the same button, must be `cancelled`, and the first press must
   have said exactly one thing.
3. **The withdrawal of *Try again* had no test (low, test).** DECISIONS says the offer is withdrawn when
   somebody else signs in. With `onClientLeft(withdraw)` and `onRuntimeCacheCleared(withdraw)` removed, or with
   the look at `mine()` removed (every person's offer taken away), all 155 cases passed. Two cases added: the
   offer of a client that was left to another person is dismissed and that of a client whose person stayed is
   not, and still sends; after the end of the session with the caches emptied the offer is dismissed, and not
   before. Each of the three breaks is now red.
4. **What `then` reads of the page had no test (low, test).** DECISIONS says `then` reads the variables of
   the moment it runs. With the scope of the press put back in `OpenPageProvider.tsx` all cases passed. One
   case added (a second button changes a variable while the call waits; `drawPage` of the helper takes more
   blocks through `beside`). The break is now red.

## What was checked and found right

Read: the brief, the whole diff, `modules-run.ts`, `OperationsProvider.tsx`, `actions.ts`, `OpenPageProvider.tsx`,
`reach.ts`, `modules-operations.ts`, `own.ts`, `once.ts`, `page-of.ts`, the tenure part of `cache.ts`, `errors.ts`,
`problem.ts`, `outcomeOf`, `connection.ts`, `module-call.ts` and the interceptors of `apps/client/src/api.ts`,
`Preview.tsx`, the toast of `@erp/ui`, and what TBLK3S03 and S04 expect of `RunParts`.

Ways round steps 1 to 5 that were tried, by reading and by 6 scratch cases (all held, the file is removed):
an exception in a part or in `toInput`; a second press while the chunk loads and on a page drawn anew; two
clicks on *Try again* in one tick (one call); another person right after the press while the code loads, while
form or question stand, during the call, before `then`, while the offer stands; a grant and the connection
lost while the question stands; args, row (also a row whose `id` is a getter that changes) and version changed
after the press; names of `Object.prototype` as operation, arg, `ask`, error code and operand; `__proto__` and
undeclared names given back by a form (not sent, nothing polluted); a `me` without rights; a block that claims
`event`, `ask`, `after` or `ours`.

Each rule broken alone, 31 times; a case is red for each, but for the four of the list above (now red) and
three that change nothing one can see (a second look at `mine()` directly after an `ask` that has just looked):
the guard (KB5 red in all four kinds), a new `commandId` and another version for *Try again* (KB5 red), each
half of the rule for an outcome nobody knows, *Try again* for an operation with neither, the version of
another row, undeclared args dropped instead of refused, what a form adds, the copy, nobody known, a press of
the person before, the second look at rights and at the connection, the question off our pages, the rule of
the key, what the app says itself, words after the person left, `then` after the person left and `then` given
the event, the key without the row, a `result` shown anyway. Preview: without the stop in the run and without
`preview` at the `AppRuntime` of `Preview` all four cases are red. The effects of KB5 are counted by the
server in memory, by the press they came from.

## Commands, on the final code

- `pnpm test packages/runtime/test/modules/run.test.ts`: 158 passed, 5.5 s.
- `bash autobuild/steps/tblk3.sh static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`.
- `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths of the brief>'`:
  `Test Files 641 passed (641)`, `Tests 15786 passed (15786)`, `RUN-END exit 0 in 457 s`.
- `bash autobuild/steps/tblk3.sh shell`: `shell 344 kB, at most 344.25 (main 342.25 + 2, never over 350)`;
  `modules-run-*.js` is among the lazy files of `bundle-report.json`, and the text `modules:run` is in that file only.
- `pnpm test:e2e e2e/blocks-actions.spec.ts e2e/modal.spec.ts`: `8 passed (31.6s)`.
- `pnpm verify`: not run, as the brief says.

## Left as it is, for the steps that follow

- **0.25 kB of the first load are left** for S03 to S08. The three points below were not repaired for that
  reason among others: each repair belongs into a file of the first load.
- When the chunk of the run does not come, the press ends `unavailable` with a line in the console and no
  word to the person (`notRun` in `OperationsProvider.tsx`). Nothing is called. Low.
- `then` still runs when the person has left the page meanwhile (the builder's report says so); `openDrawer`
  then goes to the address that page had last. Low; the design does not say.
- `infoOf` (TBLK3S02a, `modules-operations.ts`) freezes what a block gets of an operation only at the top:
  `args`, `row` and `confirm` are the objects of the catalogue entry itself, which the run decides by. A block
  is our own code and no page can reach them, so this is no way round for a page's author; a deep freeze at
  the store would close it for good.
- Rule 7: nothing is copied from elsewhere; `fast-check` (MIT) is an installed development dependency.
