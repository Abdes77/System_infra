# TBLK4S02b · The app follows what the settings say

## Outcome

Whatever saves or is refused a module's setting, from whichever query client, the app around it shows the truth at once: the menu, the rights, the stage of the workspace, the list of modules, and what this browser keeps on the device. Nothing new is drawn.

## Read

- apps/client/src/api.ts lines 20 to 65 and 125 to 200 (events and the interceptor; `personal-refused` is the model), the listeners at lines 280 to 320; apps/client/src/views/shell.tsx lines 118 to 165
- apps/client/src/device.ts lines 150 to 190 (`stopDeviceCopy`, `resumeDeviceCopy`, its listeners); apps/client/src/views/settings/device.tsx (what its save does)
- apps/client/src/views/settings/module-settings/form.tsx lines 150 to 230 and 465 to 490; apps/client/test/api-personal.test.ts, device-settings.test.ts; packages/runtime/src/data/module-settings.ts (TBLK4S02: the runtime's own `me`)

## Owns

- apps/client/src/api.ts, apps/client/src/device.ts (one listener); apps/client/test/api-settings.test.ts (new); docs/DECISIONS.md

## Do not change

- apps/client/src/module-call.ts; form.tsx, list.tsx, device.tsx; packages/**; docs/contracts/**; autobuild/steps/tblk4*

## Interfaces

- `settings-saved` after a `settings.module.set` or `.reset` that succeeded: the app's client reads `['me']`, and marks `['settings-module']` as old.
- `settings-refused { code, module }` after `NOT_FOUND`, `FORBIDDEN` or `TENANT_READ_ONLY` of `settings.module.*`; `module` from the input of the call. The app's client reads `['me']` and marks `['settings-modules']` as old. One reading for several refusals together, and none that asks for another: the reading of `me` is no such call. `read-only-refused` goes on as today.
- `device-mode { mode }` after a `device.settingsSet` that succeeded, with the mode the server answered: device.ts stops and empties the copy at once for `memory`, or lets it begin again for `device`. That is the promise of Q13.15 ("this browser at once"), and it now holds wherever the setting is saved, also for the block on a company's page. The device page keeps its own two calls and its message; both together do the same as one (a test).
- The events are raised in the interceptor, which every client of the app has, the preview clients too; a preview that refuses to write raises `settings-refused` only for the three codes.

TBLK4S09 listens to `settings-refused` in its route, to lead from a module that is gone to the list.

## Done when

- apps/client/test/api-settings.test.ts over the real client with a faked link: each event with its detail, from `api`, from `previewApi` and through `call`; `me.get` asked once for one save and once for three refusals together; no event for another procedure; `device-mode` with both modes, twice, and beside the device page's own save
- `pnpm test apps/client/test/module-settings.test.tsx apps/client/test/device-settings.test.ts` passes unchanged
- the report has `Shell:` (before, after)
- the gate's commands exit 0

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). The gate then runs them beside all tests of the packages this step touches and of those that use them (`tblk4.sh gate apps/client apps/workspace`), so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Is there a circle: a reading that is refused and asks for a reading? Save `memory` from the device page, from a page of the company and with a slow answer: is this browser emptied each time, and never by a refused save? What does a preview client raise? Which event reaches somebody who signed in meanwhile?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- The route that leads to the list (S09); the runtime's own `me` (S02).
