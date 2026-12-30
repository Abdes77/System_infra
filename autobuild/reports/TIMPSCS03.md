STATUS: DONE

# TIMPSCS03: `FileDrop`, `StepNav`, sending a file; the first reading of K6

`@erp/ui` has `FileDrop` and `StepNav`. `@erp/runtime` has `files/send.ts` (`sha256Hex`, `putFile`, `SendError`), reached through `loadFileSending()`, and the assistant's files use it. No screen uses the two parts yet.

First load: 341.16 kB gzip in the row of `TIMPSCS03` (measured before any change), 341.16 kB now by `pnpm bundle:report`; difference 0.00 kB.
Navigation p95 of that row: 114.7 ms (visited 93.4, hovered 114.7). K6 was measured once.

## Done when

1. `pnpm test packages/ui/test packages/runtime/test/files packages/runtime/test/assistant tools/bundle/test`: `Test Files 44 passed (44)`, `Tests 949 passed (949)`. `packages/runtime/test/assistant/files.test.ts` is unchanged. The named cases:
   - several dropped and chosen, disabled, keyboard: `file-drop.test.tsx`. happy-dom does not turn Enter into a click, so the test holds that the button is native, enabled and in the tab order, and that its click opens the choice; Enter itself was tried in Chromium (below).
   - one `aria-current`: `step-nav.test.tsx`, also when several steps are given as current
   - progress in order, a cancel in the middle, a refusal without the address in message, stack, any member or a log: `send.test.ts`
2. `node autobuild/steps/timpsc-gate.mjs load TIMPSCS03`: `first load 341.16 -> 341.16 kB`, `timpsc-gate load: ok`.
3. `pnpm bundle:report`: no file in `dist/assets` holds `file-drop`, `step-nav` or the text of `SendError` (searched with grep), so none is in the shell. Nothing in the client uses them yet; the steps that do have to look again.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The gate's `owns TIMPSCS03` and `untouched`: ok.
5. The full run is started by this step's last command, `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS03 --detach`. It had not run when this was written.
6. The reviewer's faults. All four were planted in one run, each in a place that only its own test looks at, then taken out:

| Fault | Red | Test that saw it |
| --- | --- | --- |
| the address in an error (as its `cause`) | yes | send: a refusal (403, 500, 302) gives its status and nothing else |
| progress after a cancel | yes | send: cancelled in the middle stops the request and tells no more progress |
| two current steps | yes | step-nav: keeps to one when it is given several |
| not reachable by keyboard (the button out of the tab order) | yes | file-drop: is reached by keyboard |

7. More than asked: `pnpm test:e2e e2e/assistant-files.spec.ts`: 1 passed.
   A scratch page, since removed, in real Chromium against a local server: 12 MB sent with rising progress to 12,000,000; a 403; a cancel after the second progress event (the server had about 9 MB, no progress after it); a closed port and an address that cannot be read, both `network` without the address. Tab and Enter opened the browser's choice, and two files came from it and two from a drop.

Pictures: both parts were looked at on that scratch page at 900 points, and at 360 points mirrored. The page does not scroll sideways, the steps wrap, and the held state shows. Corrected: a screen reader got "FilesDone" and "2Match" as one word; there are spaces now. No file was added to `e2e/pictures`, as this step has no screen.

Rule 14: looked for a drop zone and an upload with progress. None is installed. `react-dropzone` 20.2.3 (MIT, maintained) was not taken: it sorts files by `accept` itself, while this part must judge nothing; it brings two more packages; and `_common.md` allows no package from outside. No other package was looked at. Reused: `Button`, `cn`, lucide icons, and the hidden-input pattern of `PictureButton`. No copied file.

Deviations:
- `putFile` uses `XMLHttpRequest` only when `onProgress` is given, else `fetch`. The brief names `XMLHttpRequest` alone, but the assistant's tests, which may not change, run without it and hold the exact `fetch` call.
- Those tests also hold that a failed request throws the browser's own error. So `SendError` `network` from `fetch` carries it as `cause`, and `sendFile` throws that. The cause is left out when its message quotes the address or a header value; the assistant then throws the `SendError`, where before the address could stand in the message.
- `StepNav` has a required `doneLabel` (the word for a done step; the part has no text of its own) and an optional `link`, an `<a>` by default. The props of each link are in `render`.
- `FileDrop` has a fourth text, `over`, said and shown while files are held over it. Without `multiple` a drop still gives all its files, since the number is the caller's rule.
- `packages/runtime/src/index.ts` also exports three types beside the loader; they are gone after compiling.
- A command runs after the report, the detached `run-verify`, as the brief asks and rule 13 does not foresee.

Skipped: nothing.

Plan changes needed:
- TIMPSCS04: `StepNav` wants `doneLabel`, so a text for "done". The `Link` of TanStack Router cannot be given to it as it is: it writes `aria-current="page"` on an active link, over `step` (seen in Chromium). This host was tried and gives `step`: `createLink((p: ComponentProps<'a'> & { 'data-state'?: string }) => <a {...p} aria-current={p['data-state'] === 'current' ? 'step' : undefined} />)`.
- TIMPSCS05: `FileDrop` wants the text `over`. `putFile` tells progress only when `onProgress` is given. Progress can reach the whole size before a refusal comes, so a full bar is not yet a sent file.

For S10: HOWTO, "Take files on a screen": `FileDrop` and its four texts, judging is the caller's; `loadFileSending()` and its three codes; the link host for `StepNav`.
Tenants: 0 -> 0
Verify: exit 0 in 5386 s, 172532 tests
