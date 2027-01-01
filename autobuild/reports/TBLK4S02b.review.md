# TBLK4S02b, review

No fault found in the code of the step; `apps/client/src/api.ts` and `apps/client/src/device.ts` are as the builder left them. Two promises of the brief had no test, and now have one.

1. **Low: that a refused save leaves the copy alone was only tested as "no event".** New case in `apps/client/test/api-settings.test.ts`: "leaves the copy alone when the save is refused or gets no answer" (`FORBIDDEN`, `NOT_FOUND`, `TENANT_READ_ONLY`, `SERVICE_UNAVAILABLE`, with a copy open). It fails when the event is raised for a refused save.
2. **Low: a slow answer, and somebody else signed in meanwhile, had no test for `device-mode`.** The builder decided (`docs/DECISIONS.md`) that this event is raised all the same. New case: "empties this browser for a slow answer too, also when somebody else signed in". It fails when the event is held back like those of `settings.module.*`.

## The brief's questions

- **A circle?** None found. A refusal marks the list as old without reading it, and reads `me`, which is no `settings.module.*` call. The list and the form stay mounted while `me` is read, and `retryOnMount: false` keeps a refused list without data from asking again. The runtime's layer does not read a setting again because `me` changed.
- **Is this browser emptied each time?** Yes: from the device page, from a company's page (`call`), with a slow answer, after the page was left, and with an open on its way (`stopped` tells it apart). The device page still waits for a wipe of its own before its message.
- **A preview client** has the same interceptors and raises the same events. Its refusals raise `settings-refused` for the three codes only.
- **Somebody who signed in meanwhile** hears nothing of `settings.module.*`, and does hear `device-mode`, which is the workspace's. With `device` the open is asked for the new `me`, and the server's answer decides.

## Read and left as it is

- After a save or a `TENANT_READ_ONLY` the form of `/settings/modules/<module>` still asks for `me` itself, so that page sends `me.get` twice. `form.tsx` is not to be changed in this step. It costs one request and shows nothing wrong.
- `memory` and then `device` saved from a block are not put in a row with the wipe. A wipe that takes longer than two calls to the server could take the new profile too: this browser would then have no copy until the next start, and would keep nothing it should not. Tried with a server that answers at once: the new profile stayed.
- `personal-settings.test.tsx`: the exact list of requests got the `me/get` the brief asks for and is no looser.

## Commands, after the last change

- `pnpm test` with api-settings, module-settings, device-settings and personal-settings: 4 files, 146 tests passed.
- `bash autobuild/steps/tblk4.sh static`: typecheck, lint and check green.
- Not run: `pnpm verify` (the brief forbids it), the gate over all packages, the browser suites, and the shell size (no shipped code changed in this review).

No frozen contract file and no path the builder was not allowed to change was touched, by the step or by this review. No file was copied from elsewhere.
