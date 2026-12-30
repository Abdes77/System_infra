# Review of TUI19S13a

No changes needed. This is the independent review of sign-in and tenant isolation (docs/REQUIREMENTS.md section 12); I did not see the work and judged it from code, tests and my own runs.
No code changed, so no second full verify. Every "Done when" item holds. No frozen contract file changed, and none of the paths the builder was barred from (`git diff b907cd000 acfd6867b` over the whole list is empty; `autobuild/steps`, `autobuild/plan.json` and the hand-over changed in `dc37cf575`, the chain session's commit before the step).

## What the entry does, checked

- `apps/workspace/server/index.ts` makes one app only, `createApp({ routes, workspace })`, and both callers (`hostedFetch`, `start`) reach it only with two non-blank names. Without them the hosted function answers 503 `workspace-not-configured` on every path and the process entry refuses to start. Nothing hands a request to the client's own app that `apps/client/server/index.ts` builds when it is imported.
- A set but wrong name stops the function while it loads (fails closed; decision recorded).
- The hostname comes from the request's URL alone: `X-Forwarded-Host` and `Forwarded` move nothing (asked, below).

## Found

1. **Note, no change (not this step's code).** At the workspace host `GET /api/signin/options` says `session: "full"` for a session issued on the tenant's own host, while `get-session` there says none and every procedure answers 401. Cause: `packages/server/src/app.ts` gives the `host` routes `deps.auth` (undefined, so the shared instance) and not the instance it made for the alias. It is T19W's code in a protected path. It cannot be reached in a browser (the cookies are host-only; I had to copy one by hand), and it shows one word about the same person in the same tenant. For the chain session and the Fable second look.
2. **Note, no change.** A session issued at the workspace host is accepted on the tenant's own host by the client deployment (200 on `me.get`): tenancy §6.2 asks only for the same tenant, and §4.4 limits what the workspace host accepts, not the reverse. On another tenant's host and on `app.<domain>` it is 401. The head comment of `packages/server/test/workspace/session.test.ts` ("no session anywhere else") says more than the contract and its tests do.
3. **Note, no change.** `designDefault` is in the route list as the brief says, but it is an `open` route and the workspace app mounts only `health` of those: `/api/design/default` answers 404 at the workspace host. The app there takes its design from `/api/branding/colors` (200). `/api/manifest.webmanifest` answers 200 there; `index.html` does not link it.
4. **Note, no change.** The ten older `deploy-config` fixtures hold three apps, so each now also reports `apps/workspace/vercel.json is missing`. All ten have an `expect.txt`, so each is still held to its own reason (run one by one, below).
5. **Note, no change.** `tools/e2e/reset.mjs` frees every port of `PORTS`, so it now also ends what listens on 5175 and 3005. That is right for S14, which starts the tool after the reset.

## Run

- **The step's checks:** `pnpm --filter @erp/workspace build` built (`dist/locales` holds `en.json` and `ar-XB.json`; both `STAFF_WORKSPACE::` marks, no `STAFF_ONLY::`, no `sw.js`, no manifest link, no `serviceWorker.register`). `pnpm test --project browser apps/workspace apps/client/test/design-tokens.test.ts apps/client/test/style-sources.test.ts apps/admin/test/style-sources.test.ts`: 6 files, 54 tests passed. `flock /tmp/erp-test.lock pnpm test packages/server/test/workspace packages/server/test/isolation/workspace.test.ts tools/dev`: 6 files, 52 tests passed. `node tools/checks/deploy-build.mjs`: ok, 4 functions, 15.8 s. `node tools/checks/deploy-config.mjs && node tools/checks/layout.mjs`: ok. `pnpm check:selftest`: ok, 248 fixtures of 45 checks, 23.6 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (89 s): each ok.
- `node autobuild/steps/tui19-checks.mjs report TUI19S13a`, before this file existed: exit 0; the build's `Verify: exit 0` agrees with its log (`exit 0 in 5759 s`) and test record.
- **Each new fixture alone**, whole output read: the three of `deploy-config` print one line each, their own; `deploy-build/workspace-imports-staff` one line; `deploy-build/workspace-any-host` two lines, one per other host asked.
- **`pnpm dev:workspace`** (target `dev`): ready in under a minute. At `work.localhost:5175`: `/` 200 html, `/api/health` 200, `/locales/en.json` 200. `/api/health` at `acme.ws.localhost:5175`, `acme.ws.localhost:3000`, `localhost:3005`, `127.0.0.1:3005`, and with `Host: evil.localhost` plus `X-Forwarded-Host: work.localhost:5175`: 404 each. After SIGTERM to pnpm, and in a second run after SIGTERM to the tool: no process left, nothing listening on 5175 or 3005. A second start while one runs: `port 3005 is in use`, exit 1.
- **The entry against real tenants** (a throwaway test in `packages/server/test/workspace`, deleted again; it called `hostedFetch()` with the two names set, on tenants seeded by the support of that folder, with `afterAll(removeSupportStaff)`): 5 cases passed.
  - Sign-in by emailed code at the workspace host: the session row has tenant A and the workspace host; `me.get` answers A.
  - `x-tenant`, `?__tenant=` (with `APP_ENV=development`), `X-Forwarded-Host` and `Forwarded` naming tenant B: still A.
  - With that session at A's own host, B's host, `app.<domain>` and a name under the workspace host: 404 on `me.get`, `get-session`, `branding/colors` and `health`.
  - A session of A's own host and one of B's host at the workspace host: 401. Somebody who is no member of A: 403.
  - Stripe webhook, cron, hand-off redeem, `v1/openapi.json`: 404 at the workspace host.
  - The names pointed at a tenant without the feature `staff`: 404 on everything but `health`, sending a code included. A workspace host that is itself a tenant's address: 404.
- **Import rules**, 14 forbidden imports written into `apps/workspace` and removed again: all 14 reported (`not-allowed:workspace` 4, `subpath:workspace->blocks-staff` 2, `workspace-client-app` 4, `workspace-client-server` 2, `workspace-server-only-in-entry` 2); a file with the five allowed imports was not. Clean tree: 0.
- **`fc.assert`:** the only lines without `await` or `return` are two strings in `tools/checks/test/floating-promises.test.ts`; none floats.

**Attempts to break the tests.** Each change was made alone, turned at least one test or check red, and was put back; `git status` showed nothing of mine afterwards.

| Change | Red |
|---|---|
| `workspace` left out of `createApp` in `server/index.ts` | 5 tests of `server.test.ts` |
| no 503: the plain client app when the names are missing | 6 tests |
| 503 only when both names are missing | 4 tests |
| the names not trimmed | 1 test |
| `assertSigninConfig()` out of `server/hosted.ts` | 1 test |
| `import '@erp/blocks-staff/workspace'` in the real `server/hosted.ts` | `deploy-build`: a file of a staff package |
| `__SERVICE_WORKER__` as the client's | 1 test of `app-files.test.ts` |
| all the client's plugins taken, the PWA one too | 2 tests |
| `microphone=(self)` in `vercel.json` | 1 test, and `deploy-config` |
| `@erp/blocks-staff` out of the dependencies | 2 tests of `style-sources.test.ts` |
| `STRIPE_SECRET_KEY` not emptied in `tools/dev/workspace.mjs` | 3 tests of `workspace.test.ts` |
| the shell's variables after the database URLs | 1 test |
| no `secretsEnv('client API')` | 2 tests |

## Callers followed

- `workspaceNames`, `workspaceApp`, `hostedFetch`, `start`: `server/hosted.ts`, the entry's own last line, `tools/dev/workspace.mjs` (as a process), `server.test.ts`. No other.
- `folderOf` (`packages/ui/tailwind.ts`) and `srcOf` (`tools/test/style-sources.ts`): the style build and style tests of the client, the console and the workspace app, and `design-tokens.test.ts`; all green. No existing app names a package without a folder under `packages/`, so nothing changes for them.
- `FORBIDDEN_INPUTS` in `deploy-build.mjs`: the portal's message is word for word as before; its two fixtures pass.
- `closed` in `deploy-config.mjs`: the portal keeps all four of its rules; `Referrer-Policy: no-referrer` stays the portal's alone.
- `PORTS.workspaceApp`, `PORTS.workspaceApi`: `tools/dev/workspace.mjs`, and `tools/e2e/reset.mjs` through `Object.values(PORTS)` (finding 5).
- `hostedApps()` now finds four apps: `deploy-build.mjs` and `tools/build/test/functions.test.ts`, both green.

## Forms and state kept on the client

The step adds no form: the three questions have nothing to ask. It adds no state in the browser: `src` holds `main.tsx`, `index.ts` and `marker.ts`, and `main.tsx` writes only the mark on the root element. Sessions of two people in one browser are the server's: the cookie is host-only and the session stage decides.

## Other rules

- Nothing was copied from elsewhere; `THIRD_PARTY.md` needs no row. No package is new: the lockfile gained only the links of `apps/workspace`.
- The three sentences of SPEC "Decisions" marked (S13a) stand at the end of `docs/DECISIONS.md` as written, with the builder's five lines; nothing above them changed.
- I started `pnpm dev:workspace` twice and stopped it both times; nothing I started is running.

## Files read

`autobuild/steps/TUI19S13a.md`, `autobuild/SPEC.md` (QU19.9, QU19.10, sections 5 and 11, Decisions 13 to 15), `autobuild/reports/TUI19S13a.md`, `docs/design/part-19.md` 2.35 to 2.38, `docs/contracts/tenancy.md` §4.4, §6.1 to §6.9, §7; the whole diff but the fixtures' copied `vercel.json` files (compared by `diff` instead); `apps/workspace/**`; `apps/client/{server/index.ts,server/hosted.ts,vite.config.ts,tailwind.ts,index.html,package.json,tsconfig.json}`; `packages/server/src/{app.ts,middleware/workspace.ts,middleware/host.ts,middleware/session.ts,routes/types.ts,testing.ts}` and the parts of `routes/{handoff,signin,sso,scim}.ts` and `auth/instance.ts` that take the sign-in instance or the alias; `packages/server/test/workspace/{support.ts,session.test.ts,host.test.ts}`; `packages/ui/tailwind.ts`, `tools/test/style-sources.ts`; `tools/checks/{deploy-config,deploy-build,selftest,imports}.mjs`; `tools/build/functions.mjs` (where it finds the apps and names its inputs); `tools/dev/{lib,stack,vite-app,workspace}.mjs`, `tools/dev/workspace.test.ts`, `tools/e2e/reset.mjs`; `.dependency-cruiser.cjs`; `vitest.config.ts`; `autobuild/steps/tui19-checks.mjs` (`report`, `reviewed`).
