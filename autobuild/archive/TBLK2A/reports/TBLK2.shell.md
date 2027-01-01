STATUS: DONE

# TBLK2 · The code of module views out of the first load

Shell: 350.48 kB before, 349.58 kB after (`pnpm bundle:report`; main 20ffb91152 has 348.72). The track adds 0.86 kB now, 1.76 before. This is the relaxed goal the coordinator gave during the work (349.9 or less, one clean cut and stop), not the first one of 349.3.

## What was in the shell, and what is now

- Before: all of `packages/runtime/src/data/modules.ts` and, through the reading ahead, `packages/blocks/src/known-rows.ts`. The catalogue alone was a file of its own.
- Now a chunk of its own, 1.75 kB: `packages/runtime/src/data/modules/access.ts` (who gets a view, the reads and their checks, how answers stay fresh, the hooks over real answers, what is read ahead) with `known-rows.ts`. It is loaded at the same time as the catalogue (0.99 kB), by one `later(...)`, so there is one failure and one new try for both.
- Left in the shell: `data/modules.ts` (loads the two, `viewAhead`, the member with its `pending` and error states), and small parts in `keys.ts`, `prefetch.ts`, `RuntimeDataProvider.tsx`, `packages/blocks/src/modules.ts`. `prefetch.ts` and `RuntimeDataProvider.tsx` are not changed.

## What changed for a block

Nothing it can see, except that the first view of a session waits for two files instead of one, loaded side by side. It draws `pending` meanwhile. The hooks do not suspend, as `later`'s own would: the tests of S07 ask for `pending`. So the shell runs the same React hooks as the chunk, in the same order and with as many dependencies (`useUnread`, `useUnreadOne`).

Whose answer: the `OwnCache` is made by the provider, or by `viewAhead` before its wait, never when the chunk arrives. What is kept by client is code and catalogue only.

## Tests

New, `packages/runtime/test/modules/chunk.test.tsx`, 4 cases: pending and the same hooks (React's own warning is listened for); a chunk that fails, is not asked again at once, and is after 5 s; somebody else signs in while it loads, with the real provider; a member and a reading ahead of the first person ask nothing once the second is signed in.

Changed, no expectation changed or loosened:

- `views.test.tsx`, `cost.test.tsx`, `ahead-modules.test.tsx`: beside "no catalogue loaded" they now also expect that the code was not loaded.
- `views.test.tsx`, two cases that build the member by hand with a catalogue ("of the real catalogue ...", "a call of the first that waits ..."): they wait for the chunk and hand it in as `views`.

Five single faults were put into the code (one dependency fewer, one hook fewer, the cache made when the chunk arrives, no check who is signed in, `pending` instead of the error). Each made at least two cases fail; the files were put back.

## Commands

- `pnpm test packages/runtime packages/blocks/test/rows.test.tsx packages/blocks/test/modules.test.tsx packages/blocks/test/contract apps/client`: exit 0, 292 files, 7,086 tests passed.
- `pnpm bundle:report`: exit 0, 349.58 kB.
- `node tools/verify.mjs --only typecheck`: failed once on a type in the new test file. After that repair exit 0, and again exit 0 for `--only lint` and `--only check`, and for the five test files of the views (104 tests). The long test run and the bundle report were before that repair, which touched the new test file only.
- `pnpm verify` was not run, as asked.

## Not taken out

0.86 kB over main stays: the loading itself, the states until the chunk is there, the keys, and the wiring in the provider and the reading ahead. The shell needs them to answer before the chunk comes. Smaller cuts were not looked for, after the coordinator's message.
