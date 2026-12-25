# TPO1S15 · Screen: channels, connect, what was found

## Outcome

An administrator opens `/settings/post-channels`, connects a network, sees what was found and adds channels; after a failure the page says in words what happened.

## Read

- docs/design/part-58.md 14.1, 14.3 screen 1 (rows "Before the first channel", "Connect", "What was found"), 14.4; docs/REQUIREMENTS.md section 23; autobuild/designs/vanyre/ (mock-ups 21 v2, 28)
- docs/HOWTO.md, "Add a settings page with a form drawer"; in apps/client/src/views/settings/: data-in-pages.tsx and data-in-access.ts, legal-entities.tsx with its folder (the nearest model: `loadData`, not-found page, phone, focus), parts/{PageFrame.tsx,FormDrawer.tsx,return-focus.ts,controls.ts}, **oauth-accounts.tsx** (the way to a vendor and back: `ConnectButton`, `useOAuthReturn`); apps/client/src/router.tsx lines 294 to 300
- e2e/README.md; **e2e/journey.ts** (`adminOfGallery`: one kept sign-in for all files; `goTo`; `scanState`) and e2e/a11y/data-in.spec.ts (English and `ar-XB` with one loaded page): the cheapest form there is
- packages/api-contract/src/contract/posts.ts; e2e/posts-networks.ts (steers the pretended networks). The browser tests use the seeded workspace `gallery`, where posting is on (TPO1S07c), and switch no feature

## Owns

- apps/client/src/views/settings/post-channels.tsx and parts in apps/client/src/views/settings/post-channels/; its entry in data-in-pages.tsx (address, chunk, loading text) and in data-in-access.ts (`posts.core`, `customize`, a menu label nobody shows yet), one route in apps/client/src/router.tsx; apps/client/test/post-channels.test.tsx; one row in `PAGES` of apps/client/test/page-data-chunks.test.tsx, with the answer it needs; e2e/posts-channels.spec.ts; e2e/a11y/posts.spec.ts; `posts:` texts it needs

## Do not change

- The shell, the navigation, the settings menu, the tokens (design 14.5): the page is reached by its address until the track of the shell takes request R1. The server.

## What to build

- Who: grant `customize` and `posts.core`; everybody else gets the not-found page. The page and its `loadData` ask `pageAllowed`, and never import data-in-pages.tsx (K6). What may be pressed comes from the server's `can`; the screen computes no right. It calls
  `posts.channels.*` only: no `posts.settings.get`, no number of held posts (TPO2).
- **Before the first channel**: "Connect the pages your company posts on.", one card per network with *Connect*. A network whose feature is off is not shown; one that is not
  configured or not built says "Not available yet", without a button.
- **Connect**: a sentence on what the network will ask, then the sign-in in the same window; where `usable` offers an advertising sign-in, that comes first with *Use this sign-in*. As `ConnectButton` does it: works once; the answer sends the browser away only while the cache is still `mine()`, so nobody lands in a sign-in the person before began; *Back* (`pageshow`, `persisted`) makes the button usable again.
  The address must be `https:`, **or have the origin of our own app host**: the pretended networks answer with our own callback, which is `http:` on a developer's machine and in the browser tests.
- **Back with `?oauth=ok`**: opens what was found, from `unfinished`. **With `?oauth=failed&code=`**: the sentence the table of TPO1S13 names (most are `connectors:oauth.failed.<code>`) and *Try again*; an unknown code gives the
  general sentence and its text is never shown. The address is cleaned after reading.
- **A sign-in without a channel** (`unfinished`) is shown with its network: *Choose pages* and *Take it away* (`remove({ connectionId })`), and that it goes by itself after 7 days. `unfinished_limit` points there.
- **What was found**: name and network, all unticked, *Add 2 channels*; what cannot be added says why (no right on the page, no professional account) and what to do there.
  Nothing found: the same. The answer has no picture to show, so none is shown.
- States: loading, empty and error with *Try again* come from `PageFrame`; not connected; `blocked` said once on top (`support`, `stage`) and no button that changes anything.
- Phone from 360 px in one column, nothing scrolls sideways; all by Tab and Enter; the focus goes into the sheet and back (`useReturnFocus`); a page's name of 200 signs without a space breaks (`wrap-anywhere`); `start` and `end` only; every text from the catalog;
  tokens only; the page is a chunk of its own (K6).
- **A save that writes its answer or a rollback into a query cache** does so through `ownCache(queryClient)` of `@erp/runtime`, taken in `onMutate` before anything else (models: `views/settings/members.tsx` line 92, `device.tsx` line 61): an answer that comes after somebody else signed in lands nowhere. One that sends a second call asks `mine()` before it. A test does that with a held answer. When a later read of the list is refused, the page shows the refusal and nothing of the list before (the app's cache keeps the old answer; finding K7-F2).
- One browser file, one flow: connect, choose, add; once more at 390 px. States go into the component test. The scan covers the page in its states in English and `ar-XB`.
- **Browser time**: `pnpm test:e2e` has little room: 2,180 s for 216 tests on 25 December 2026 of the 2,400 its suite allows, and one suite differs by 200 s between two containers. This step adds **at most 50 s**, measured: the line `Browser seconds:` in the report. No sign-in
  of its own (`adminOfGallery`), one load of the page for both widths (`setViewportSize`); states belong into the component test. What gives first: each state is scanned twice, desktop in English and phone in `ar-XB`, not four times; then states without a control of their own leave the scan. Never the flow. Each of the two files
  makes and removes what it needs (GitHub may run them on two machines), and ends no session.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S15.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S15.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S15.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S15: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Open the page yourself (`node tools/dev/stack.mjs --target e2e`, stopped again) at 1,280, 390 and 360 px and in `ar-XB`, and compare it with the mock-ups. Open it with `?oauth=failed&code=<script>alert(1)</script>`.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S15.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the browser flow passes on the desktop and at 390 px; the scan has 0 serious findings in both directions
- a member without the right gets the not-found page; a support sign-in sees no button that changes anything
- each code shows its sentence; `<script>` and an unknown one the general one
- each state has its component test
- pictures (desktop, 390 px, `ar-XB`) lie in `.tmp/screens/TPO1S15/`; the report has the lines `Pictures:` and `Browser seconds:` (at most 50)

## Out of scope

- The card of a channel beyond its name and state, sign in again, remove, branches (TPO1S16).
