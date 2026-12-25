# TUI01S14b · The offline queue waits for a sign-in instead of giving up

## Outcome

A change that was made offline and is refused because the sign-in is too old or too weak stays in its place. It is sent after the person has signed in again, and nobody has to repair it by hand.

## Read

- autobuild/steps/TUI01B-DESIGN.md, sections 4, 5, 7; autobuild/steps/TUI01S14.md and its report
- packages/runtime/src/offline/classify.ts (41 lines from line 20), types.ts line 62, replay.ts lines 260 to 300 (`auth` halts the run and calls `onAuth`), queue.ts lines 340 to 400
- packages/runtime/src/offline-app/binding.ts: its head and lines 390 to 545 (`confirm`, `notConfirmed`)
- apps/client/src/sign-in-again.ts and api.ts (S14: event `signin-again`)

## Owns

- packages/runtime/src/offline/classify.ts, replay.ts, queue.ts, types.ts, packages/runtime/src/offline-app/binding.ts, packages/runtime/test/offline/**, packages/runtime/test/offline-app/**
- apps/client/src/sign-in-again.ts, api.ts and apps/client/test/sign-in-again.test.tsx, only the queue's way to the window; lines at the end of docs/DECISIONS.md

## What to build

1. `classify`: `SIGNIN_REQUIRED` gives the outcome `auth`, as `UNAUTHENTICATED` does. Today it falls through to `refused`. The change stays `pending` in its place with its write id, and the run halts; the changes behind it keep their order.
2. The way on is told apart by the reason: `fresh` opens the window of S14, `second-factor` leads to the set-up, both **once** for a run, however many changes wait. No session was ended, so nothing is wiped on the device: `UNAUTHENTICATED` alone does that, as today.
3. The run goes on when `me` names the queue's own person again and the sign-in is newer. The same sign-in is not tried again by a timer, so the window cannot come back for ever. Another person sends nothing; the queue stays for its owner.
4. The person closes the window: the changes stay pending, the page says so in the queue's usual place, and the next sign-in or the ordinary "send again" goes on.
5. While tabs rest between two factors (S14, point 6), the queue sends nothing and asks nothing.
6. The other reasons of a refusal, `FORBIDDEN` among them, stay as they are.

## Done when (do NOT run `pnpm verify`)

- `pnpm test packages/runtime/test/offline packages/runtime/test/offline-app apps/client/test` passes, with tests: three waiting changes, the first refused with `fresh`: one window, the order kept, all three sent once after the sign-in; the same with `second-factor`; the window closed; another person signed in; a second refusal after a fresh sign-in; a restart of the app in between; the device copy untouched; no sending while a tab rests
- `pnpm test:second-factor` passes unchanged
- `node autobuild/steps/tui01-checks.mjs light` exits 0; the report has the lines `Shell: ...` and `Verify: by TUI01S15`

`NOT FROM BLOCKS`: no screen of its own.

## Out of scope

The window itself (S14); changes made on the page while online, which are not sent again by themselves.
