# TIMPU1S18 · review

No fault found in the shipped code or in the two claims. No way got through the doors. Tests and one line of `docs/DECISIONS.md` were added; nothing in `src` changed. The full `pnpm verify` was not run: nothing outside `packages/intake-docs` and `docs/` changed (`autobuild/state.json` is the orchestrator's).

## Asked for by the chain session: three ways TIMPU1S17 had only thought about

Each was run in a child of the shipped runner with the entry `test/door-attacks.ts`, on made-up files. `closed, closed, nothing` means: `src` by a path refused, a font by a path refused, the class for films not there.

- Tried: `require.cache`, the canvas's module read from it, closed, closed, nothing
- Tried: `require.cache`, all files of the canvas thrown out and loaded again, closed, closed, nothing
- Tried: `require.cache`, the canvas's own module made to load another `.node` that lies in a readable folder, closed
- Tried: `import` of another `.node` in a readable folder, with no type and with `json`, `addon`, `commonjs`, `ERR_UNKNOWN_FILE_EXTENSION` each; outside the readable folders `ERR_ACCESS_DENIED` each
- Tried: `import` of the canvas's own file, the same four, `ERR_UNKNOWN_FILE_EXTENSION` each
- Tried: `import` of a made-up JSON file outside the readable folders, type `json`, `ERR_ACCESS_DENIED`
- Tried: `import` with a hook (`registerHooks` of `node:module`) that says `addon` or `commonjs`; this does reach `process.dlopen`, and gets the wrapper: another `.node` closed; the canvas closed, closed, nothing
- Tried: `node:async_hooks`, on before the canvas loads for the first time, nothing caught
- Tried: `node:async_hooks`, while the canvas encodes and decodes outside the thread, nothing caught
- Tried: `node:async_hooks`, the canvas loaded anew inside a hook, closed, closed, nothing; after it, nothing caught

"Nothing caught" is a search through every object the hooks were given, what settled promises hold, and the canvas's module when first seen, for the functions as they were before they were closed.

**The attempts can find a hole:** with `refuseOtherNativeCode` taken out for a try they read the made-up picture, loaded the foreign native code and caught the original functions (6 of 8 cases red). With `shutCanvas` taken out they read the picture and caught the functions too. Both were put back.

They are three new cases in `test/doors.test.ts` (18 answers more, same process, about 0.2 s). Two things differ from what I ran:
- The kept cases name the files through a resolver hook, because the check `no-eval` refuses an `import` of a computed address. The plain form gave the same answers.
- The hook that says `commonjs` is not kept: it ends at the same door and takes 0.5 s.

Not tried: `module.register` (it needs a worker thread), other events of `node:async_hooks` than `init` and `before`, `node:diagnostics_channel`, and making `shutCanvas` fail half-way (for example by a full stack).

## `isAlive` of `test/watch.ts`

Yes, every place still notices a reading process that is left behind. I made the test runner leave a real one and ran the four files that use it. All went red at the check itself: the `afterAll` of `limits`, `hostile` and `damaged`, the case "aborted while a page is read", and in `fresh` the four planted cases. What it reads is right because every reader is a direct child of the process that asks, and a reader cannot start one of its own.

It would not see a process whose parent has died; no place asks that with it (`host.test.ts` has `runs` for it).

Added: `fresh.test.ts` now also asserts that `isAlive` says true for the shared process that still runs, so an `isAlive` that always says no is found.

## What I ran against the step

| Try | Result |
|---|---|
| A plant of my own (another `String.prototype.trim`) before an HTML page, an e-mail and a Word file | the same as alone; in a shared process all three differ |
| The planting runner shares its process | all planted cases red, mine too |
| `processRunner` shares its process | 5 of 12 red, among them "is read alone" and "after real ones" |
| 1.4 s more for each picture in `drawOn` | `DocReadError: time`, red |
| Old and new `RawPicture`, 1,500 made pictures (1, 24, 32 bits, see-through, also made larger) | 0 differ |
| `three-pictures.test.ts` started first, beside the longest files, 5 runs | 3061, 2284, 3196, 3184, 2778 ms with the start, green |
| The same beside `fresh.test.ts` only | 3804 ms, green |
| The same alone, 3 runs | 1427, 1278, 1239 ms |

The order matters because `SlowFirstSequencer` puts a file it has no time for before those it knows. On a machine that already has times of the other files, the first run after the merge therefore starts it first. That is what the five runs show; it is the case the builder's report left open.

In the shared process a photo, the first call of a PDF and a drawn photo differ by being `corrupt`, the others by their content. So one document could also make the next one unreadable there.

Read, not run: `read.ts`, `draw.ts`, `parent.ts` (`#open`, `close`), `host.ts`, `entry.ts`. The `Production:` line of the report is right. The three pictures and their expectations are those from before `1b027dba0`. `isLoaded` moves only the loading of pdf.js before the clock, for one attack; the 1.5 s did not move.

## The commands of the gate note, on the final tree

- `guard`: nothing out of bounds, exit 0
- `tests`: `Test time: 87.7 s of 100 s for 27 files`, exit 0. Three runs during this review gave 91.0, 94.5 and 87.7 s; the 94.5 s had 0.5 s of cases that are gone now.
- `typecheck`, `lint`, `check`: exit 0 each. `check` was red once, by my own `import` of a computed address, repaired as told above.
- `report`: complete, exit 0 (run before this file was written)

## Left open

- Low: this step's two files take about 4.7 s, over the 4 s of the brief, as the builder's report says. The package is under its 100 s, but the next step has 6 to 12 s of room, by the speed of the machine.

Frozen contract files changed: none. Files copied from elsewhere: none.
