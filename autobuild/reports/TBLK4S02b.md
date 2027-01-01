STATUS: DONE

# TBLK4S02b · The app follows what the settings say

The interceptor of `apps/client/src/api.ts` raises `settings-saved`, `settings-refused { code, module }` and `device-mode { mode }`. The app's client follows the first two there, and `apps/client/src/device.ts` follows the third with one listener. Nothing new is drawn.

## Done when

- `apps/client/test/api-settings.test.ts` (new, real oRPC client, only the link's `fetch` faked): each event with its detail from `api`, `previewApi` and `call`; `me.get` once for one save and once for three refusals together (the list refused beside them is not read again); a reading of `me` asked before a refusal is dropped; no event for other codes or procedures, nor for the calls of a user somebody else replaced; `device-mode` with both modes, twice, beside the device page's own two calls, and with an open under way.
- `pnpm test apps/client/test/api-settings.test.ts apps/client/test/module-settings.test.tsx apps/client/test/device-settings.test.ts`: `Test Files 3 passed (3)`, `Tests 99 passed (99)`; the last two files are unchanged.
- Shell: line below.
- The gate's commands: `bash autobuild/steps/tblk4.sh gate apps/client apps/workspace`: `Test Files 121 passed (121)`, `Tests 3605 passed (3605)`, `typecheck, lint and check: green` (`static` once more at the end: green on this very code). `bash autobuild/steps/tblk4.sh shell`: exit 0.

Shell: before 342.86 kB, after 343.17 kB (main 342.26; 0.91 over it, at most 2.0)
Rule 14: nothing searched, the step is platform-specific. Used what is installed: oRPC's link interceptors, TanStack Query, the runtime's `ownCache`.
NOT FROM BLOCKS: none

Deviations:
- A `settings.module.*` call that ends after somebody else signed in, or after the session ended, raises no event (the brief does not say). This keeps the existing case "nothing is asked anew" true. `device-mode` is raised all the same: the mode is the workspace's.
- `apps/client/test/personal-settings.test.tsx` (outside "Owns"): one case listed every request after a save of the personal page; `me/get` is now among them, as the brief's `settings-saved` asks. The list stays exact.
- `apps/client/src/device.ts` has, beside the listener, a small guard in `resumeDeviceCopy` (and a callback of `followWithoutCopy`): without it the event and the device page together asked `device.open` twice.
- A refusal drops a reading of `me` asked before it; the refusals that arrive while that new reading is under way share it. One that arrives after it ended reads again.
- `call` refuses `settings.module.*` with the shipped catalogue (no entry keeps its settings as `module` yet), so the test hands it a catalogue of its own.

Skipped: none. `pnpm test:e2e` and `pnpm test:a11y` were not run: nothing is drawn and the gate does not name them.
