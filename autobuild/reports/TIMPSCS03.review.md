# Review of TIMPSCS03: `FileDrop`, `StepNav`, sending a file

No changes needed. This review changed no file but this one; the full verify of the step is green (exit 0, 172,532 tests), so no new run was started. The step and this review changed no frozen contract file, and the step copied no file.

## Findings, none of them corrected

1. **Low, for S05. An `onProgress` that throws at the very end could leave `putFile` waiting for ever.** In `packages/runtime/src/files/send.ts`, `onload` calls `tell(body.size)` before `end()`; if that call throws, the promise never settles. It takes a browser that never told the whole size before the answer. In Chromium 159 the whole size had been told already, so with an `onProgress` that throws there, `putFile` still ended well. It is left because it needs a fault of the caller too, and a change of `packages/runtime` asks for another full run of an hour and a half. S05: `onProgress` should only set state.
2. **Low. A cause from `fetch` is kept unless its message holds the exact address or a header's exact value.** A browser that quoted only the host, or an address written another way, would get through. Chromium 159 did not: see "In a real browser". Only the way without progress, used by the assistant, has a cause at all; the way with progress, which the import page will use, never has one.
3. **Note. First load is 341.19 kB in my `pnpm bundle:report`**, where the report says 341.16 (the row: 341.16). That is 0.03 kB apart, inside the 0.3 allowed. I did not look for the reason; the build holds nothing of the three new files.

## Faults planted

One at a time, against `file-drop`, `step-nav`, `files/send` and `assistant/files`; each file was put back after its run, and `git diff` of `packages` is empty. The first four rows are the brief's.

| Fault | Red | One test that saw it |
| --- | --- | --- |
| the address in an error: message of a refusal; cause with progress; cause without | yes, all three | send: a refusal (403) gives its status and nothing else; an address the browser does not take; a refusal and a failure tell nothing |
| progress after a cancel | yes | send: cancelled in the middle stops the request |
| two current steps | yes | step-nav: keeps to one when it is given several |
| not reachable by keyboard: button out of the tab order; button that opens nothing | yes, both | file-drop: is reached by keyboard |
| the headers (with the hash) logged | yes | send: a broken line is network |
| a cancel that does not stop the request | yes | send: cancelled in the middle |
| the listener left on the signal after the end | yes | send: cancelled before it starts, and after it ended |
| `aria-current="page"` | yes | step-nav: has exactly one current step |
| a drop taken while disabled | yes | file-drop: takes nothing while disabled |
| a folder given as a file | yes | file-drop: gives no file for a folder or a text |
| the assistant throws `SendError` in place of the browser's error | yes | assistant/files: stops at a failing put |

## In a real browser

A scratch page, since removed, in Chromium 159 with the real stylesheet:
- Mouse, Enter and Space each open the browser's choice; two files, one of a wrong kind, came through it.
- Drags sent through the browser's own drag input: a file beside a folder gives the file only; a folder alone and a text give nothing; while disabled nothing is given and the page is not left. The words for "held over" stay when going onto the button and go when leaving.
- Names a screen reader gets: "Files Done", "2 Match", "3 Check", "4 Result".
- `putFile`, with and without progress: sent, 403, closed port, unknown host, an address with a password in it, headers that cannot be sent. Codes and status were right, and no message or cause held the address or a header.
- Pictures at 900 points, and at 360 points mirrored: the steps wrap, the page does not scroll sideways, the held state and the focus ring show.

## Commands

- `pnpm test packages/ui/test packages/runtime/test/files packages/runtime/test/assistant tools/bundle/test`: 44 files, 949 tests passed.
- `node autobuild/steps/timpsc-gate.mjs`: `load TIMPSCS03`, `owns TIMPSCS03`, `untouched`, `verify TIMPSCS03`: ok.
- `pnpm bundle:report`: 341.19 kB; no file of `apps/client/dist/assets` holds the marks of either part or the texts of `SendError`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## Read and found right

- The deviations of the report hold: the assistant's unchanged tests do ask for the exact `fetch` call and the browser's own error, and TanStack Router's `Link` does write `aria-current="page"` on an active link (read in its source), so S04 needs the host the report gives.
- The interfaces are those of the brief, with the additions the report names (`over`, `doneLabel`, `link`). No text and no module name in either part, logical directions, colours from tokens.
- `send.ts` is reached only by the loader and by the assistant's late file; the index exports types beside it.

## Not checked

- That K6 was read before any change: the row is there and its figure fits, but nothing in the tree shows the order.
- Safari and Firefox, and a real screen reader: none is on this machine.
- `pnpm verify` as a whole: `_common.md` leaves it to the builder's run when a review changes nothing.
