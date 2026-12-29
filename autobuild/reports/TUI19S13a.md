STATUS: DONE

`apps/workspace` (`@erp/workspace`) is the staff's own workspace app: the client app through `@erp/client/app` with the blocks of `@erp/blocks-staff/workspace`, and a server entry that answers at `WORKSPACE_HOST` alone, for the workspace of `WORKSPACE_TENANT_HOST`.

## Done when

**The full run**, by the gate note: `erp_test` dropped, `pnpm db:setup`, `pnpm db:migrate`, then `tui19-checks.mjs start TUI19S13a`, nothing else beside it. It took 5,759 s: 3,204 test files passed and 39 skipped, 143,272 tests passed and 86 skipped. A first run was cut off by a restart of the container and does not count. No code changed after the counted run began.

Verify: exit 0

**503, 404, no host's name in an answer**: `apps/workspace/test/server.test.ts` (first line `// @vitest-environment node`, 13 tests; it seeds nothing and needs no database).
- 503 `workspace-not-configured` by GET and POST on 12 paths at three hosts, with neither name, with each one missing and with each one blank.
- 404 at the tenant's own host, another workspace, `app.` and a name under the workspace host; no answer holds the workspace's or the tenant's host.
- `server/hosted.ts` served over HTTP answers 503 without the names, and does not load with a wrong sign-in configuration.
- Names that are set but wrong (not a hostname, both the same, a platform address) are refused.
- Guards taken out, then put back. The 503 replaced by an app without a workspace: 6 tests red. The option `workspace` left out: 5 tests red, and `deploy-build` red ("GET /api/health at another host (acme.erp.test) answered 200").
- The built function under plain node with no variable but PATH: `/api/health 503`, `/ 503`, `/api/rpc/me/get 503`, each `{"ok":false,"reason":"workspace-not-configured"}`.

**Stylesheet**: `apps/workspace/test/style-sources.test.ts` finds `blocks, blocks-staff, builder, client, runtime, ui`; no class of any is missing, no server package is read, and classes go missing when the client is left out. With the client's and the console's tests and `design-tokens.test.ts`: 6 files, 54 tests passed.

**deploy-config and deploy-build**: `deploy-config ok: the four vercel.json files and their builds are complete`; `deploy-build ok: 4 function(s) built, scanned and served ... (admin 25.9 MB, client 24.6 MB, portal 9.2 MB, workspace 24.6 MB ...; 15.2 s)`. Each new fixture fails for its own reason only:
- `deploy-config/workspace-no-robots`: `/(.*) does not send X-Robots-Tag: noindex, nofollow`
- `deploy-config/workspace-with-cron`: `apps/workspace/server/crons.json must not exist: the staff workspace has no cron`
- `deploy-config/workspace-sw-rule`: `the staff workspace has no service worker, so no sw.js header rule`
- `deploy-build/workspace-imports-staff`: `the bundle holds a file of a staff package: packages/server-admin/src/tenants.ts`
- `deploy-build/workspace-any-host`: `GET /api/health at another host (acme.erp.test) answered 200`

**afterAll(removeSupportStaff)**: no test of this step uses the support of `packages/server/test/workspace`, so none registers it.

**`pnpm dev:workspace`**:
```
dev:workspace ready (dev): http://work.localhost:5175 for acme.ws.localhost:3000
work.localhost:5175      /                     200 text/html
work.localhost:5175      /api/health           200 {"ok":true}
work.localhost:5175      /locales/en.json      200 application/json
acme.ws.localhost:5175   /api/health           404 NOT_FOUND
```
After SIGTERM to the tool (exit 0), after SIGTERM to pnpm, and after an API that refuses to start (exit reason `workspace.host is a platform address`): no process left and nothing listening on 5175 or 3005. A second start while one runs says `port 3005 is in use`.

**en.json**: served in `dev` (above) and in the build: `dist/locales` holds `ar-XB.json` and `en.json`.

**The other checks of the step**
- `pnpm --filter @erp/workspace build`: built. The bundle holds both `STAFF_WORKSPACE::` marks and no `STAFF_ONLY::`.
- `pnpm test packages/server/test/workspace packages/server/test/isolation/workspace.test.ts` (with `tools/build` and `tools/dev`): 10 files, 152 tests passed.
- `layout ok: 5 apps, 53 packages`. `selftest ok: 248 fixtures of 45 checks` in 25.6 s (limit 60 s).
- `--only typecheck` and `--only lint`: ok. `--only check` alone failed once on two findings in this step's own tests (an import of the client's Vite configuration, an `import()` with a variable). Both tests were corrected, and `pnpm check` then passed inside the full run.
- Import rules, on a scratch tree: 17 forbidden imports each reported, the allowed ones not.
- The `fc.assert` grep: the only unawaited lines are fixture strings in `tools/checks/test/floating-promises.test.ts`.

**In a real browser** (a throwaway script, Chromium, target `e2e`, acme given the feature `staff`; the database `erp_e2e` was dropped afterwards): the sign-in page shows its sentence, sign-in by emailed code works, the page "Today" is drawn with its styles, the session row has host `work.localhost`, there is no manifest link and no service worker, and `acme.ws.localhost:5175` answers 404. The kept proof is S14's suite.

**Existing code (rule 14)**: nothing generic was written, so nothing was searched for. No package is new to the repository.

**Forms and state kept on the client**: the step adds no form and no state of its own. No screen is hand-coded: the pages are the client app's.

## Closing block

Deviations:
- `vite.config.ts` takes the constants, the build options and the `public` folder (icons) from the client too, not only the catalogs, so there is no second copy.
- `tools/dev/vite-app.mjs`: its usage line names `workspace`. `tools/dev/workspace.test.ts` is new: it holds the environment of `workspace.mjs` against that of `stack.mjs`.
- `pnpm dev:workspace` also stops when the shell pnpm started it from is gone, because a SIGTERM to pnpm never reaches the tool.
- `deploy-build/workspace-any-host` is one fixture more than the brief lists, for the rule "404 at another host".
- One test asks `/api/health` at the workspace's own host and takes 200 or 503, so it passes with and without a database.

Plan changes needed:
- S13b: the import rules `workspace-client-app`, `workspace-client-build`, `workspace-client-server`, `workspace-server-only-in-entry` and `subpath:workspace->blocks-staff` stand already, without fixtures. Left for S13b: those fixtures, and `apps/workspace` left out of what the client and the console may import.
- S13b: `apps/workspace/test/app-files.test.ts` already holds `src` to its three files; the rule in check:markers is still to be built.
- S14: `tools/dev/workspace.mjs` takes `WORKSPACE_HOST` (with its port) and `WORKSPACE_TENANT_HOST` from its environment and prints `dev:workspace ready`. The workspace needs the feature `staff` first: without it every path of the API but `/api/health` is 404. `node tools/dev/workspace.mjs --target e2e` is the form to spawn.
- S16: docs/ARCHITECTURE.md "Staff workspace host" still says that no code reads the two variables, that `apps/workspace` is deferred and that `.env.example` has no line for them; docs/HOWTO.md has no row for `pnpm dev:workspace`.

Browser seconds: none

For the chain session:
- Row for `autobuild/FABLE_OWED.md`: `| TUI19 | TUI19S13a | independent review of the staff workspace app's server entry done on Opus at high: it decides which tenant answers at an address and issues sign-in cookies there (option workspace always set, 503 without its names, 404 elsewhere); Fable second look owed | <commit> |`
- `server/index.ts` imports `apps/client/server/index.ts` for its two routes, as the brief says; that file also makes the client's own app when it loads. No request is ever handed to it.
- In the target `dev` without the stack running, the API logs that the Google stand-in cannot be reached; sign-in at this address is by emailed code and works.
- `autobuild/wip/TUI19S13a/` (snapshot commit `1baa8d952`) shows as staged deletions; this step did not touch it.
