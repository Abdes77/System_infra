# TAS5S18 · The page /shared/<id>, and the way back to it after sign-in

## Outcome

Whoever gets a link to a shared screen opens it in the app: the screen drawn as they may see it, its title, who shared it, and how
many parts are missing for them. Somebody who is not signed in signs in as always and lands on that screen, not on the first page.
Every "no" is the same plain sentence. With `assistant.share` off the app is as it was.

## What the page is made of (Blocks first, rule 17)

What is shown is blocks: `AnswerScreen` draws the shared screen with the blocks and the viewer's own rights. The frame around it (title, who shared it, what is missing, the one refusal) is coded: a configured page belongs to the workspace and is the same for everybody, while this screen is somebody's own, comes out of `sharedGet` and is cut anew for each viewer, so no page of the configuration can hold it, and no block or setting could be added for that. The report has the line
`NOT FROM BLOCKS: /shared/<id>: the screen comes out of sharedGet, cut for each viewer, and is no page of the configuration; what stands in it is blocks`.

## Read

- `packages/api-contract/src/contract/screens-shared.ts` (`sharedGet`, TAS5S11r) and the lines `Deviations:` and `UI deferred:` of `autobuild/reports/TAS5S11r.md`
- `docs/ARCHITECTURE.md`, "Screens made of blocks (track TAS10)", the paragraph "Drawing."; `packages/runtime/src/render/AnswerScreen.tsx` from `AnswerScreenProps` on
- **the way back that main has**: `apps/client/src/next-path.ts` whole (`safeNext`, `loginHref`), `authRoute` and `loginRoute` in `router.tsx`, `views/login.tsx` (`next`), the listener of `unauthenticated` in `views/root.tsx`; `apps/client/test/next-path.test.ts`, `signin-callers.test.tsx` (as the model of your sign-in tests)
- `docs/HOWTO.md` "Add a screen to the shell", part 3; `apps/client/src/screens.tsx`, `gate.ts`, `page-chunk.tsx` (`chunkPending`), `views/not-found.tsx`
- as models: `apps/client/src/screens/settings.voice.tsx` (a page found by file), `apps/client/src/views/settings/device.tsx` (a small page with all its states), and in `apps/client/test/shell-entries.test.tsx` "turns a file name into an address and reads a parameter"
- for the look: `autobuild/designs/vanyre/BRIEF.md` sections 3 and 6, `autobuild/designs/vanyre/mockups/ShellDesktop.dc.html` and `BlockOverview.dc.html` (figures and charts on a page). No board shows this page: it is made of the parts of `@erp/ui`

## Owns

- `apps/client/src/screens/shared.$shareId.tsx` and `apps/client/src/views/shared-screen.tsx` (new, together a chunk of their own); in `apps/client/src/next-path.ts` one new function and its import, no line that is there (the gate looks); in `apps/client/src/router.tsx` the one redirect of `authRoute` to `/login` and the comment that lists the addresses; in `apps/client/src/views/root.tsx` the listener of `unauthenticated`
- `packages/i18n/src/init.ts` (the namespace `sharing` in `NAMESPACES`), `packages/i18n/locales/en.json` (group `sharing`, the last one) and `ar-XB.json` (`pnpm i18n:test-language`); in `packages/i18n/test/i18n.test.ts` the one row `'sharing'` (after `'imports'`) at the end of the list of "has the namespaces", nothing else
- `apps/client/test/shared-screen.test.tsx`, `apps/client/test/shared-sign-in.test.tsx` (new); a row in `page-data-chunks.test.tsx` when that file asks for one

## Do not change

- The shell, the navigation and the tokens (`views/shell.tsx`, `packages/ui`): track TUI01 alone changes them. No menu entry.
- The sign-in as main built it: `safeNext`, `nextSearch`, `loginHref` and the rest of `next-path.ts`, `views/login.tsx`, `views/login-second-factor*`, `next-path.test.ts`, `signin-callers.test.tsx`; `screens.tsx` and `gate.ts`.
- `packages/runtime`, `packages/blocks`, `packages/server`, `packages/api-contract`: used as they are. A fault there goes under `For the chain session:`.
- `e2e`: the browser test is TAS5S20.

## Interfaces

**The way back.** Main has nearly all of it since c235e15c7: `/login?next=<path>` keeps `next` only when `safeNext` accepts it (a path of this address: one `/` in front, no `//`, no backslash, not the sign-in pages, not `/api`), the page goes there after the code, a second factor carries it on, and somebody already signed in is sent on at once. **Build no second way beside it**: no search member of your own, no `shared-link.ts`, nothing in `login.tsx`. Two places still go to `/login` without `next`, and only these are yours: `authRoute` without a session, and the listener of `unauthenticated`.

- One function in `next-path.ts`: `sharedNext(pathname: string): string | undefined` answers `pathname` when it is `/shared/<id>` with a UUID written as the server writes it (lower case, `UUID` in `packages/server/src/share/store.ts`) and nothing behind it but one slash, else undefined. On the app host (`isAppHost()` of `host.ts`) it is always undefined: no share opens there, and sign-in ends at the choice of workspaces as today. Both places go to `loginHref(sharedNext(<pathname>))`: a shared screen is asked for again after sign-in, and every other address gives `/login` alone, **exactly as today**. The path only, never the search string or the hash of the address. So the way back leads to `/shared/<uuid>` or to the first page, and what somebody writes into `next` by hand is judged by main's `safeNext`, never by you.
- `authRoute` redirects as it does two lines above for the second factor (`redirect({ href })`). The refused `me.get` raises `unauthenticated` too, so the listener runs beside that redirect; both know the address asked for, and whichever comes last, the address ends at `/login?next=...` of the shared screen. The listener's early return on `/login` and the second-factor page stays as it is.
- A sign-out ends at `/login` without `next`, also when a request is answered `UNAUTHENTICATED` while it runs: the listener may name the shared screen, the sign-out's own way to `/login` comes after it and takes it away again.
- The sign-in page asks nothing about the share and says nothing about it: an invented id looks the same as a real one.
- **Other ways to sign in.** The app has no page for company sign-on or passkeys yet; do not say that they come back to the share. Under `For the chain session:`: whoever builds one carries `next` along, as `/api/sso/start?next=` takes it already.
- A locked workspace still opens only `/billing`. Somebody signed in who is no member of this workspace sees what they see today, and nothing of the share.

**The page**: the file `screens/shared.$shareId.tsx` is the address; no route is written. It exports `default` (from `views/shared-screen.tsx`), `Pending` (`chunkPending('sharing', ...)`) and **`access = 'member'`**, because no menu entry leads here and a file without it opens for nobody. `NotFound` on the app host comes from `screens.tsx`; the page itself answers `NotFound` when `me.features` lacks `assistant.screens` or `assistant.share`, and then nothing is asked. No `loadData`: it is not given the id. The page reads the id with `useParams({ strict: false })` and keys what it draws by it, so that nothing of one share is left when the address changes to another.
Data: `api.screens.sharedGet({ id })` in the app's own query client with a key of its own, read by the page **exactly once at each visit**: `staleTime` 0, `gcTime` 0, never asked again by focus, by a connection that returns or by a timer, no retry of its own, `networkMode: 'always'`: without a connection the page says so and does not wait for ever. Each answer has new block ids and `AnswerScreen` is keyed by them, so a second answer at the same visit would throw away open tabs and the focus. (At a start without a connection `me` cannot be read either, and the app's `ErrorView` stands there as on every page: leave it, and name it under `For the chain session:`); it goes with the session, as everything `forgetSession` drops. **An error goes before what the cache still holds**: TanStack Query keeps the last answer beside a new error, and a share taken back since the last visit must show nothing of it (`gcTime` 0 lets the last visit's answer go; the page still looks at the error first). An id that is no UUID is not asked for.
Main b069e2035 brought three things that ask nothing of this page: a figure or chart may be answered from stored totals and says itself up to when (`computedAt`); a block names its `audiences` (this page is for members, which every block of a screen is made for); the chat has a part `proposal`, which belongs to the assistant's panel and is no part of a screen.
Main b0f3c081f brought one rule that works for this page without code of its own: when `me` names another user, the app's query client is emptied in the same tick and the shell is drawn anew (`followOwner`, `useOwnerOf`; `apps/client/src/api.ts`, `views/shell.tsx`). So the key of this page needs no user id, and it must not begin with `me` or `branding`, which are kept.
Values of records come only from the blocks inside `AnswerScreen`, through the hooks of `@erp/blocks`, with the viewer's own rights; this page reads no record.

| State | What stands there |
| --- | --- |
| loading | `Pending`, one line of text, while the page's own code loads; then a `Skeleton` with a text for screen readers while `sharedGet` is asked and while `AnswerScreen` (lazy, in a `Suspense`) loads |
| a screen | `h1` the title; below it "Shared by {{name}}" (no name: "Shared by a colleague"; one's own: "You shared this screen") and "Can be opened until {{date}}" in the reader's language; the parts missing; then `<AnswerScreen screen={...} />` |
| `removed` above 0 | "{{count}} part(s) of this screen are not shown to you." with `_one` and `_other`. It never says what, nor whether it is hidden or deleted |
| `screen: null` | the title and who shared it, and "Nothing on this screen can be shown to you." No number beside it |
| `NOT_FOUND`, an id that is no UUID | "This shared screen cannot be opened." with "It may have been taken back or have expired, or the address is not complete." One text for all, no title, no name |
| any other error | "The shared screen could not be loaded." and a button "Try again" |

- The title and the name are other people's words: plain text, `dir="auto"`, breaking anywhere (`wrap-anywhere`), never in a link, a class or a log line.
- One `h1` in every state: the title, and in the refusal and the error their first sentence. The stored screen's own title is empty (TAS5S10r), so `AnswerScreen` draws none.
- The number and the errors stand in an `Alert` or a paragraph with `role="status"` (`role="alert"` for errors). "Try again" keeps the focus while it loads and when it fails again; when the screen comes, the focus goes to the `h1` (`tabIndex={-1}`), because the button is gone.
- 390 px wide: nothing but a block's own scrolling area is wider than the page. Start and end only; colours by token classes.
- The title row has room at its end: TAS5S19 puts "Share" there and TAS5S28 the link to one's own shares, for the owner. Draw nothing there in this step.

## Done when

- `pnpm test apps/client/test/shared-screen.test.tsx` passes with the real catalog and an API stand-in: `describe('the shared page')`, at least 17 tests: every row of the table; one and two parts missing; owner and colleague; no name; the feature off and `assistant.screens` off (no request); an id that is no UUID (no request); one `h1` in every state; the roles of the number, the refusal and the error; after "Try again" the focus on the button when it failed again and on the `h1` when the screen came; in `ar-XB` the date in that language, and a Latin title and name with `dir="auto"`; a title of 120 characters without a blank and one with markup, shown as text; the blocks read through the runtime's hooks and the page itself calls only `screens.sharedGet`; exactly one call after the first visit and two after the second; opened, left, taken back and opened again in the same session: the refusal, without the title and the name; from the address of one share to that of another: one call for each and nothing of the first left; a window that gets the focus again asks nothing.
- `pnpm test apps/client/test/shared-sign-in.test.tsx` passes: `describe('back to the shared screen after sign-in')`, at least 12 tests, with the real router as in `signin-callers.test.tsx`: signed out at `/shared/<id>`, and at `/shared/<id>/`: `/login` with exactly that path as `next`; the code accepted leads there; a second factor asked for after the code, and then there; signed out at another page: `/login` with no search and then `/`; an id in capitals, one with something behind it and one that is no UUID: `/login` with no search; a search string behind the shared address is not taken along; signed out at `/shared/<id>` on the app host: `/login` with no search and then the choice of workspaces; the session ends while the shared page is open; the session has ended when a link inside the app leads from another page to `/shared/<id>`; it ends on another page: `/login` with no search; signed in at `/login?next=/shared/<id>`; a sign-out from the shared page, also when a request is answered `UNAUTHENTICATED` while it runs: `/login` with no search. What `safeNext` refuses (another host, `//`, a script) is held by `next-path.test.ts` and `signin-callers.test.tsx`: write none of it again.
- `pnpm test apps/client/test packages/i18n/test` and `pnpm test:e2e e2e/signin.spec.ts` pass, unedited but for the row `'sharing'` in `i18n.test.ts` (and a row in `page-data-chunks.test.tsx`, should that file ask for one).
- The report has the lines `Rule 14:`, `Reuse:` (main's `next`), `Screens:` (which parts of `@erp/ui` and which boards were used), `NOT FROM BLOCKS:` (above) and `For the chain session:` (the other ways to sign in).
- `pnpm verify` exits 0 (last section).

## Out of scope

- The share form (TAS5S19), one's own shares (TAS5S28), a page that stays open after the share was taken back (F-TAS5-12), the browser test and the accessibility scan (TAS5S20), a menu entry, the way back to any other page of the app.

## Rules for this step

- Rules 4, 14, 15, 16 and 17 of `autobuild/RULES.md` hold; everything here is specific to this product or small glue, so no package search is needed. **This step changes where a person lands after signing in**: it is reviewed again by TAS5S14r before it ships.
- No frozen file, no migration, no new dependency, no variable. No text outside the catalog; `pnpm check` runs `literal-text`, `logical-css` and `design-colors`.
- Everything stays behind `assistant.share`, which is off and in no plan.
- Never the id, title or name of a share in a log line or an error text. `me`, the configuration and every other route behave as before.
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`, since the merge of main b069e2035): await it, or write `void` with the reason.
- Each choice this brief leaves to you: one line `- TAS5S18: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; the browser file; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 90 to 100 minutes (93 after the merge of main c235e15c7): in the background with the time limit of the call at 7200000 ms (its default stops at 30 minutes), output in a file, and do not stop it before 115. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/` or `apps/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
