# TAS5S18 · The page /shared/<id>, and the way back to it after sign-in

## Outcome

Whoever gets a link to a shared screen opens it in the app: the screen drawn as they may see it, its title, who shared it, and how
many parts are missing for them. Somebody who is not signed in signs in as always and lands on that screen, not on the first page.
Every "no" is the same plain sentence. With `assistant.share` off the app is as it was.

## Read

- `packages/api-contract/src/contract/screens-shared.ts` (`sharedGet`, TAS5S11r) and the lines `Deviations:` and `UI deferred:` of `autobuild/reports/TAS5S11r.md`
- `docs/ARCHITECTURE.md`, "Screens made of blocks (track TAS10)", the paragraph "Drawing."; `packages/runtime/src/render/AnswerScreen.tsx` from `AnswerScreenProps` on
- `apps/client/src/router.tsx`, `page-chunk.tsx`, `page-data.ts` (`loadFresh`, `cachedMe`), `views/login.tsx`, `views/root.tsx` (`forgetSession`, the listener of `unauthenticated`), `views/not-found.tsx`
- as models: `apps/client/src/views/settings/device.tsx` (a small page with all its states) and `apps/client/test/page-data-chunks.test.tsx` (a route with its chunk, mocks and data; its newest entry is `scheduling`), the route `schedulingRoute` in `router.tsx` (pending view, chunk and route in one piece)
- for the look: `autobuild/designs/vanyre/BRIEF.md` sections 3 and 6, `autobuild/designs/vanyre/mockups/ShellDesktop.dc.html` and `BlockOverview.dc.html` (figures and charts on a page). No board shows this page: it is made of the parts of `@erp/ui`

## Owns

- `apps/client/src/shared-link.ts` (new), `apps/client/src/views/shared-screen.tsx` (new, a chunk of its own), `apps/client/src/router.tsx`, `apps/client/src/views/login.tsx`, `apps/client/src/views/root.tsx` (the listener of `unauthenticated` only)
- `packages/i18n/src/init.ts` (the namespace `sharing` in `NAMESPACES`), `packages/i18n/locales/en.json` (group `sharing`, the last one) and `ar-XB.json` (`pnpm i18n:test-language`); in `packages/i18n/test/i18n.test.ts` the one row `'sharing'` at the end of the list of "has the namespaces", nothing else
- `apps/client/test/shared-screen.test.tsx`, `apps/client/test/shared-sign-in.test.tsx` (new); a row in `page-data-chunks.test.tsx` when that file asks for one

## Do not change

- The shell, the navigation and the tokens (`views/shell.tsx`, `packages/ui`): track TUI01 alone changes them. No menu entry.
- `packages/runtime`, `packages/blocks`, `packages/server`, `packages/api-contract`: used as they are. A fault there goes under `For the chain session:`.
- `e2e`: the browser test is TAS5S20.

## Interfaces

**The way back** (`shared-link.ts`): `sharedIdOf(pathname: string): string | undefined` answers the id of `/shared/<id>` when it is a UUID written as the server writes it (lower case, `UUID` in `packages/server/src/share/store.ts`) and nothing else follows it but one slash (the router opens `/shared/<id>/` too and leaves the address as it is).

- `/login` gets one optional search member, `shared`. `validateSearch` keeps it only when it is a UUID; anything else is dropped without a word: it then returns `{ shared: undefined }`, **never `{}`**, because the router lays what `validateSearch` returns over the raw search string, and a member it does not name keeps its raw value (`matchRoutes` in `@tanstack/router-core` 1.172). Other members stay as they are (`error`, which the server sets after a refused company sign-on). **No address is ever taken from the search string**: the page goes to the route `/shared/$shareId` with that id, or to `/`. So the sign-in page cannot be made to lead anywhere else.
- `authRoute` without a session, and the listener of `unauthenticated` in `root.tsx`, go to `/login` with `shared` when the address was a shared screen, and exactly as today in every other case (no empty `?` in the address). A sign-out goes to `/login` without it.
- After the code was accepted `LoginPage` goes to the shared screen, else to `/`. Somebody signed in who opens `/login?shared=<id>` goes there too. On the app host (`isAppHost()`) the member has no effect. The sign-in page asks nothing about the share and says nothing about it: an invented id looks the same as a real one.
- While a sign-out runs a request may still be answered `UNAUTHENTICATED`, and the listener then goes to `/login?shared=<id>`; the sign-out's own way to `/login` comes after it and has to take the member away again.
- **Other ways to sign in.** The app's page knows the mailed code only. Company sign-on, a second factor and passkeys have server routes and no screen here yet, so nothing is wired for them; do not say that they come back to the share. For them write under `For the chain session:`: `/api/sso/start` takes the way back as `next=/shared/<id>` (`safeNext`), and a further step on the sign-in page has to keep `shared` until the session is there.
- A locked workspace still opens only `/billing`. Somebody signed in who is no member of this workspace sees what they see today, and nothing of the share.
- TUI01 rebuilds the sign-in page at the same time on another branch: keep the change in `login.tsx` to the one line after `forgetSession()` and the prop it needs, so that the merge stays small.

**The page**: route `/shared/$shareId` under `authRoute`, `gcTime: 0`, through `pageChunk` with `loadData`; `NotFound` on the app host, and also when `me.features` lacks `assistant.screens` or `assistant.share` (then nothing is asked). Data: `api.screens.sharedGet({ id })` in the app's own query client with a key of its own, asked **exactly once at each visit, by the loader** (the component reads it with `refetchOnMount: false, retryOnMount: false`, as `settings/device.tsx`; only what `loadFresh` takes out, `UNAUTHENTICATED`, is asked again), not polled, `staleTime` 0, `networkMode: 'always'`: without a connection the page says so and does not wait for ever. Each answer has new block ids and `AnswerScreen` is keyed by them, so a second answer at the same visit would throw away open tabs and the focus. (At a start without a connection `me` cannot be read either, and the app's `ErrorView` stands there as on every page: leave it, and name it under `For the chain session:` for TUI01); it goes with the session, as everything `forgetSession` drops. **An error goes before what the cache still holds**: TanStack Query keeps the last answer beside a new error, and a share taken back since the last visit must show nothing of it. An id that is no UUID is not asked for.
Main b069e2035 brought three things that ask nothing of this page: a figure or chart may be answered from stored totals and says itself up to when (`computedAt`); a block names its `audiences` (this page is for members, which every block of a screen is made for); the chat has a part `proposal`, which belongs to the assistant's panel and is no part of a screen.
Main b0f3c081f brought one rule that works for this page without code of its own: when `me` names another user, the app's query client is emptied in the same tick and the shell is drawn anew (`followOwner`, `useOwnerOf`; `apps/client/src/api.ts`, `views/shell.tsx`). So the key of this page needs no user id, and it must not begin with `me` or `branding`, which are kept.
Values of records come only from the blocks inside `AnswerScreen`, through the hooks of `@erp/blocks`, with the viewer's own rights; this page reads no record.

| State | What stands there |
| --- | --- |
| loading | the route's pending view, one line of text; then a `Skeleton` with a text for screen readers while `AnswerScreen` (lazy, in a `Suspense`) loads |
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

- `pnpm test apps/client/test/shared-screen.test.tsx` passes with the real catalog and an API stand-in: `describe('the shared page')`, at least 17 tests: every row of the table; one and two parts missing; owner and colleague; no name; the feature off and `assistant.screens` off (no request); an id that is no UUID (no request); one `h1` in every state; the roles of the number, the refusal and the error; after "Try again" the focus on the button when it failed again and on the `h1` when the screen came; in `ar-XB` the date in that language, and a Latin title and name with `dir="auto"`; a title of 120 characters without a blank and one with markup, shown as text; the blocks read through the runtime's hooks and the page itself calls only `screens.sharedGet`; exactly one call after the first visit and two after the second; opened, left, taken back and opened again in the same session: the refusal, without the title and the name.
- `pnpm test apps/client/test/shared-sign-in.test.tsx` passes: `describe('back to the shared screen after sign-in')`, at least 11 tests: signed out at `/shared/<id>`, and at `/shared/<id>/`; the code accepted leads there; signed out at another page: `/login` with no search and then `/`; the session ends while the page is open; signed in at `/login?shared=<id>`; `shared` as an address with a host, `//host`, `javascript:`, a path, an id with something behind it, twice in the search string: dropped (`useSearch` gives no value for it), and after sign-in `/`; `error` beside it stays; the app host; a sign-out from the shared page, also when a request is answered `UNAUTHENTICATED` while it runs: `/login` with no search.
- `pnpm test apps/client/test packages/i18n/test` and `pnpm test:e2e e2e/signin.spec.ts` pass, unedited but for the two rows named above (`page-data-chunks.test.tsx`, `i18n.test.ts`).
- The report has the lines `Rule 14:`, `Reuse:`, `Screens:` (which parts of `@erp/ui` and which boards were used) and `For the chain session:` (what TUI01 has to keep: the search member `shared` of `/login`, and the two points for the other ways to sign in).
- `pnpm verify` exits 0 (last section).

## Out of scope

- The share form (TAS5S19), one's own shares (TAS5S28), a page that stays open after the share was taken back (F-TAS5-12), the browser test and the accessibility scan (TAS5S20), a menu entry (TUI01).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; everything here is specific to this product or small glue, so no package search is needed. **This step changes where a person lands after signing in**: it is reviewed again by TAS5S14r before it ships.
- No frozen file, no migration, no new dependency, no variable. No text outside the catalog; `pnpm check` runs `literal-text`, `logical-css` and `design-colors`.
- Everything stays behind `assistant.share`, which is off and in no plan.
- Never the id, title or name of a share in a log line or an error text. `me`, the configuration and every other route behave as before.
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`, since the merge of main b069e2035): await it, or write `void` with the reason.
- Each choice this brief leaves to you: one line `- TAS5S18: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; the browser file; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/` or `apps/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
