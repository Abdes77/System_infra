STATUS: DONE

# TUI23S10b · Room in the client's first load

Client first load: base 340.76 kB, after 339.95 kB (0.81 kB under the base; 340.92 kB in a build before this step). Loaded later now: what the members of `print` do (`data/print/access.ts`, 0.98 kB chunk) and the writes of a record's timeline, `post`, `edit`, `remove` (`data/timeline/writes.ts`, 1.07 kB chunk). No limit was touched.

## What changed

- `packages/runtime/src/data/print.ts` keeps `browserTimeZone`, `PrintLanguage`, the types, the constants and `createPrintRuntime`, which now only names the members and loads `data/print/access.ts` at the first use (`live/later.ts`, as the inbox and the files do).
- `packages/runtime/src/data/timeline.ts` keeps the reading; the writes moved to `data/timeline/writes.ts`. They are asked for when the timeline of a record is first read, so a press finds them there and shows the pending entry at once, as before.
- `RuntimeDataProvider.tsx`: one wiring change (`mine: cache.mine` for print).

## Done when

1. `pnpm test packages/runtime/test tools/bundle/test`: `Test Files 148 passed (148)`, `Tests 2858 passed (2858)`.
   - New cases are in `packages/runtime/test/data/loaded-later.test.tsx` (7). For both layers: asked once and only when needed, a failed load that is tried again, and a person who changed while it loaded.
2. `pnpm bundle:report`: exit 0, `Client shell ... gzip: 339.95 kB (target <= 350 kB)`. `node autobuild/steps/TUI23S-gate.mjs client -0.5`: `client first load 339.95 kB of 340.26 kB (main 340.76 kB)`.
3. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: each exit 0.

A whole `pnpm verify` and the browser suites were not run (brief: the track session does that on GitHub).

## Deviations

- The second relief is the timeline writes, not a part of `data/files.ts`. That file is already a chunk of its own, so moving `download` out of it would not shrink the first load. The print move alone gave 340.56 kB, 0.30 kB short.
- The hooks of `print` suspend while loading, and a failed load shows the block's "could not be loaded" (the `later` convention). No block calls `usePrint` today, so nothing on screen changes. Calls (`render`, `download`, timeline writes) reject with `UNKNOWN`, like a call with no answer, and the code is asked for again from 5 s on.
- `packages/runtime/test/data/owner.test.tsx` got a `beforeAll` that imports the writes ahead, as `files.test.tsx` does, because a module transform does not run on a faked clock. Without it, a press in one case was sent later than the test expects. No assertion changed.

Existing code (rule 14): no search, as this is small glue on the platform's own `later` helper.

Skipped: none.

## For the documents

- Developers: `data/print.ts` and `data/timeline.ts` are the shell halves; what a press or a print call does is in `data/print/access.ts` and `data/timeline/writes.ts`, loaded through `live/later.ts`.
- A test on a faked clock that expects a timeline write to be sent at once imports `timeline/writes.ts` in `beforeAll`.
- The client's first load on this branch is 339.95 kB after this step (base 340.76 kB, limit 350 kB).
- Nothing changes for users or admins.
