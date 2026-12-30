# Independent review of the sign-in change in the merge (TUI19, main b7b7de539b against ae9b2deb52)

Read only: no file of the tree was changed, nothing was fixed. I did not see the work.

Scope: `git diff b7b7de539b ae9b2deb52 -- apps/client/src/views/login.tsx apps/client/src/router.tsx apps/client/src/app-kind.ts`.

## Answer in short

No changes needed for safety. Nobody gets in, past the second factor, past an invitation or into another workspace who did not before. Main's sign-in is whole and in its order. Two minor points and one test gap are open; none lets anybody in.

## Findings

1. **Minor. A slow or hung chunk leaves a blank page on the invitation link and on the picker.** `apps/client/src/router.tsx:346` (`/accept-invitation`) and `:181` (`/` on `app.<domain>`) now wait for a chunk in the route's loader, and neither route has a pending view. On a first load the app's root draws nothing until the loader ends: the page is empty (`innerHTML` is `""`), also past the router's 1 s pending delay. Before, the invitation page said "working" as soon as the app had started. A request that hangs without failing never reaches the error view, so the page stays blank with no word. `/signup` has a pending view (`SignupPending`, `router.tsx:383`); `/login/second-factor` on main has none either, so this follows main's own pattern. Repair: a pending view on both routes (on `/` for the app host only, since a workspace's `/` must show nothing, QDSN.8).

2. **Minor, test gap.** No test in the tree fails or holds these two chunks, nor shows that the guard runs before the chunk is asked for. `apps/client/test/navigation.test.tsx:303` covers a failed chunk for five settings pages inside the shell only. What I ran outside the tree (below) can be taken over as it is.

3. **Low, test timing.** `apps/client/test/signin-callers.test.tsx:419-431` (`pick()`) and the two invitation cases at `:332-352` wait a fixed 12 turns for a page that is now a chunk; `type()` in the same file got a waiting loop for the signup chunk for this reason. Measured in my own harness, counted from the first render: 12 turns (picker) and 13 (invitation, pending session) the first time in a worker, 1 to 4 after. A page that comes late fails the case loudly, it cannot pass falsely. 9 runs of the file, 4 of them beside four busy loops: 23 of 23 each time. Nothing to do unless it turns red; then `pick()` needs the same loop.

4. **Note, main's own code, not changed by the merge.** A network drop while the code is sent or checked (`views/login.tsx:33-52`, `views/settings/accept-invitation.tsx:63-80`: `try`/`finally` without a `catch`) says nothing: the form is usable again, the typed code stays in its field, the address is unchanged, there is one unhandled rejection (`TypeError: Failed to fetch`) and no refresh prompt. On the invitation page a network failure of the first accept call shows "cannot be accepted" until a reload (`:60`). Same lines on main.

5. **Note.** Only `/login` got a `main` and the 44 px rule (`views/login.tsx:56`). The picker, the invitation page and the second-factor page still have no `main`, as on main. No nested `main`: `AuthLayout` draws none.

6. **Note.** No line in `docs/DECISIONS.md` records that the two pages became chunks; the merge report does. The first load has 0.23 kB of room (merge report, not measured by me: no build).

## What was asked, and what I found

- **Does any path let someone in who was not let in before?** No. `login.tsx` differs from main by the `<main>` element, the line `<SignInNote />` and indentation only (`git diff -w`: 4 added lines). `api.ts`, `next-path.ts`, `host.ts`, `page-chunk.tsx`, `views/root.tsx`, `views/picker.tsx`, `views/login-second-factor.tsx`, `views/settings/accept-invitation.tsx` are main's files byte for byte; `packages/server/src/auth`, `packages/server/src/middleware` and `packages/api-contract/src` do not differ from main either. In `router.tsx` the two static imports became `pageChunk` holders and two loaders were added; no `beforeLoad`, `validateSearch` or redirect changed.
- **Order.** Email, code, `signInWithCode`, then `refused` (stays), `challenge` (`toChallenge` with the checked `next`), else `forgetBefore(next)` and on to `next` or `/`: as on main. `safeNext` still checks `next` in `validateSearch` and in the page.
- **Guards before the chunk.** `authRoute.beforeLoad` runs before the loader of `/`. Seen: nobody signed in on the app host ends at `/login` and the picker chunk is never asked for; a session that still owes its second factor ends at `/login/second-factor`, chunk never asked for; a workspace address never asks for the picker; the app host never asks for the invitation chunk and says "Page not found". The invitation page's own call (`accept`) runs later than before, after the chunk, never skipped: the page is drawn with the id of the address.
- **A chunk that fails.** Invitation link: refresh prompt and the error view ("Something went wrong", "Sign out"), the address keeps `?id=`, no navigation at all, one import; a later visit asks for the chunk again and the page comes. Picker, signed in: the same at `/`; from `/login` while signed in: one step to `/`, then the same. No loop, no blank page, no lost code (the session exists by then). The error view's only button is "Sign out", which for an invited visitor leads to `/login` without the id; the link in the email still works.
- **Token or code in an address or a log.** None added. The router's warning names the route (`/accept-invitation/accept-invitation`) without its search; the chunk error names the file. The client has no error reporter (`console.warn` in `pwa/register.ts` only). The invitation id is in the address as before.
- **The staff workspace app.** `apps/workspace/src/main.tsx` calls `mountClientApp` with `kind: 'workspace'`: the same router module, so every point above holds. Differences that matter here: no service worker, so lazy chunks are not kept on the device and a release under an open page, or a lost connection, gives the refresh prompt and the error view (finding 1 applies when the request hangs); the address is a workspace, so the picker is never asked for and `/accept-invitation` loads its chunk. `apps/workspace/vercel.json` sends a missing asset to `index.html` with `nosniff`, as the client's does: the import fails and the prompt comes. Not checked in a browser. Outside this change: a `WORKSPACE_HOST` whose first label is `app` would make the client take the address for the shared one (`host.ts:46`); the server answers 404 there, so it fails shut.

## What I ran

- `pnpm test --project browser --project browser-isolated apps/client/test/signin-callers.test.tsx`: 23 of 23, nine times (five plain, four beside four busy loops of 75 s).
- The same command with `app-entry.test.tsx`, `page-data-pages.test.tsx`, `navigation.test.tsx`, `next-path.test.ts`, `outgoing.test.tsx`, `sign-out.test.ts`, `main-host-kind.test.ts`: 7 files, 132 passed.
- Three throwaway tests outside the tree, against the real `src/router.tsx` with a fake API (happy-dom, own config, cache outside the tree): `/tmp/claude-0/s/286563974163/scratchpad/t/chunks.scratch.test.tsx` (8 cases: chunk held, failed, tried again, guards), `/tmp/claude-0/s/286563974163/scratchpad/t/margin.scratch.test.tsx` (15 cases, the turns of finding 3), `/tmp/claude-0/s/286563974163/scratchpad/t/drop.scratch.test.tsx` (2 cases, finding 4). Config: `/tmp/claude-0/s/286563974163/scratchpad/t/vitest.config.ts`.
- Not run, as told: `pnpm verify`, a build, a browser, the database.

## Read

`apps/client/src/`: `router.tsx`, `page-chunk.tsx`, `app-kind.ts`, `app.tsx`, `main.tsx`, `host.ts`, `next-path.ts`, `views/login.tsx`, `views/picker.tsx`, `views/settings/accept-invitation.tsx`, `views/root.tsx`, `views/error.tsx`, `pwa/chunk-errors.ts`, `pwa/refresh-prompt.tsx`, the sign-in part of `api.ts`; `apps/client/vite.config.ts`, `vercel.json`; `apps/workspace/` (`src`, `vite.config.ts`, `server`, `vercel.json`, `test/app-files.test.ts`); `packages/server/src/middleware/workspace.ts`; `packages/ui/src/layout/auth-layout.tsx`; `apps/client/test/signin-callers.test.tsx`, `navigation.test.tsx`; the two reports named in the task.

Copied files: none in this change, so no row in `THIRD_PARTY.md` is due. Frozen contract files changed in this scope: none.
