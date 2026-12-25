# TPO1S15 · Screen: channels, connect, what was found

## Outcome

An administrator finds *Channels for posts* in Settings, connects a network, sees what was found and adds channels; after a failure the page says in words what happened.

## Read

- docs/design/part-58.md 14.1, 14.3 screen 1 (rows "Before the first channel", "Connect", "What was found"), 14.4; docs/REQUIREMENTS.md section 23; autobuild/designs/vanyre/ (mock-ups 21 v2, 28)
- docs/HOWTO.md, "Add a screen to the shell" (parts 1, 3, 6, 7 and 9) and "Add a settings page with a form drawer"; apps/client/src/screens/settings.legal-entities.tsx (a whole route is this one file); in apps/client/src/views/settings/: data-in-access.ts, legal-entities.tsx with its folder (the nearest model: `loadData`, not-found page, phone, focus), parts/{PageFrame.tsx,FormDrawer.tsx,return-focus.ts,controls.ts}, **oauth-accounts.tsx** (the way to a vendor and back: `ConnectButton`, `useOAuthReturn`)
- e2e/README.md; **e2e/journey.ts** (`adminOfGallery`: one kept sign-in for all files; `goTo`; `scanState`) and e2e/a11y/data-in.spec.ts (English and `ar-XB` with one loaded page): the cheapest form there is
- packages/api-contract/src/contract/posts.ts; e2e/posts-networks.ts (steers the pretended networks). The browser tests use the seeded workspace `gallery`, where posting is on (TPO1S07c), and switch no feature

## Owns

- apps/client/src/views/settings/post-channels.tsx and parts in apps/client/src/views/settings/post-channels/; `postChannelsPage` in data-in-access.ts (`posts.core`, `customize`, `posts:channels.menu`); **apps/client/src/screens/settings.post-channels.tsx**, the route: `default`, `loadData` and `Pending`; apps/client/test/post-channels.test.tsx; one row in `PAGES` of apps/client/test/page-data-chunks.test.tsx, with the answer it needs; e2e/posts-channels.spec.ts; e2e/a11y/posts.spec.ts; e2e/pictures/tpo1.shots.ts; `posts:` texts it needs
- on the server two things only: **one call of `registerShellEntries` in packages/server/src/procedures/posts.ts**, and its rows in packages/server/test/shell/entries.test.ts

## Do not change

- The shell (packages/server/src/shell, packages/runtime/src/nav, apps/client/src/router.tsx, apps/client/src/gate.ts), the tokens, the list of icons: the first load has 10 kB left of K6. Anything else of the server.

## What to build

- **The entry in Settings** (request R1 of design 14.5; track TUI01 built its list): `{ key: 'post-channels', place: 'settings', labelKey: 'posts:channels.menu', icon: 'share-2', opens: { route: '/settings/post-channels' }, feature: 'posts.core', right: 'customize', order: 91 }`, with the text "Channels for posts". No `soldApart`: whether posting is shown with a lock is decided with its menu item (TPO2).
  A screen file whose address no entry has opens for nobody, so both come together. In entries.test.ts `posts.core` joins `KEYS` and `post-channels` stands after `connections` in every row where it is on, and under `customize` alone.
- Who: grant `customize` and `posts.core`; everybody else gets the not-found page. The page and its `loadData` ask `pageAllowed`, and `loadData` never throws an error of the API. The head is `PageHeader` of `@erp/ui`; if the page has one main button, it is a `MainAction`. What may be pressed comes from the server's `can`; the screen computes no right. It calls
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
- One browser file, one flow: through Settings to the page (`openSettings` of e2e/helpers.ts: it is the one load), connect, choose, add; once more at 390 px. States go into the component test. The scan covers the page in its states in English and `ar-XB`.
- **Browser time**: In one piece the browser suite took 2,180 and 2,292 s for 216 tests on 25 December 2026, of 2,400, and `main` has five more since. So until chain F's "repairs 23" are in `main` it is accepted in the three parts GitHub uses (`tools/e2e/shard.mjs`, a file stands in one by a hash of its path), each within 1,800 s. The room is still small, and no limit is raised. This step adds **at most 50 s**, measured: the line `Browser seconds:` in the report. No sign-in
  of its own (`adminOfGallery`), one load of the page for both widths (`setViewportSize`); states belong into the component test. What gives first: each state is scanned twice, desktop in English and phone in `ar-XB`, not four times; then states without a control of their own leave the scan. What is open as a window, or has a switch, is scanned with `scan` of e2e/a11y/scan.ts, which also checks that it stands in its place right to left; the rest with `scanState`. Never the flow. Each of the two files
  makes and removes what it needs (GitHub may run them on two machines), and ends no session.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole takes 80 to 120 minutes here with two test workers (an estimate), and a background command lasts 120 at most.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S15 >> .tmp/verify-TPO1S15.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S15.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes until the last line starts with `exit`.
  **Only a run that was cut off goes on** (time limit, restart, signal): start the same command again. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S15.md`, alone on its line.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S15: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Open the page yourself (`node tools/dev/stack.mjs --target e2e`, stopped again) at 1,280, 390 and 360 px and in `ar-XB`, and compare it with the mock-ups. Is the entry there for exactly who may open the page? Open it with `?oauth=failed&code=<script>alert(1)</script>`.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 80 to 120 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S15.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S15.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the browser flow passes on the desktop and at 390 px; the scan has 0 serious findings in both directions
- Settings shows *Channels for posts* to who may open it and to nobody else; without the right or without `posts.core` its address is not found; a support sign-in sees no button that changes anything
- each code shows its sentence; `<script>` and an unknown one the general one
- each state has its component test
- `pnpm test:pictures tpo1` draws the page before the first channel, what was found and one failure (desktop, phone, one in `ar-XB`) into `.tmp/pictures/TPO1/`, beside the mock-ups; the report has the lines `Pictures:` and `Browser seconds:` (at most 50)

## Out of scope

- The card of a channel beyond its name and state, sign in again, remove, branches (TPO1S16).
