# TPO1S15 · Screen: channels, connect, what was found

## Outcome

An administrator opens `/settings/post-channels`, connects a network, sees what was found and adds channels; after a failure the page says in words what happened.

## Read

- docs/design/part-58.md 14.1, 14.3 screen 1 (rows "Before the first channel", "Connect", "What was found"), 14.4; docs/REQUIREMENTS.md section 23; autobuild/designs/vanyre/ (mock-ups 21 v2, 28)
- apps/client/src/router.tsx lines 110 to 300 (a page as its own chunk) and apps/client/src/views/settings/connections.tsx lines 1 to 110 (data, not-found page); e2e/connections.spec.ts; e2e/README.md
- packages/api-contract/src/contract/posts.ts; the test function that steers the pretended networks (TPO1S07c)

## Owns

- apps/client/src/views/settings/post-channels.tsx and parts in apps/client/src/views/settings/post-channels/; one route in apps/client/src/router.tsx; apps/client/test/post-channels.test.tsx; e2e/posts-channels.spec.ts; e2e/a11y/posts.spec.ts; `posts:` texts it needs

## Do not change

- The shell, the navigation, the settings menu, the tokens (design 14.5): the page is reached by its address until the track of the shell takes request R1. The server.

## What to build

- Who: grant `customize` and `posts.core`; everybody else gets the not-found page. What may be pressed comes from the server's `can`; the screen computes no right. It calls
  `posts.channels.*` only: no `posts.settings.get`, no number of held posts (TPO2).
- **Before the first channel**: "Connect the pages your company posts on.", one card per network with *Connect*. A network whose feature is off is not shown; one that is not
  configured or not built says "Not available yet", without a button.
- **Connect**: a sentence on what the network will ask, then the sign-in in the same window; where `usable` offers an advertising sign-in, that comes first with *Use this sign-in*.
- **Back with `?oauth=ok`**: opens what was found, from `unfinished`. **With `?oauth=failed&code=`**: the sentence of the catalog and *Try again*; an unknown code gives the
  general sentence and its text is never shown. The address is cleaned after reading.
- **What was found**: name and network, all unticked, *Add 2 channels*; what cannot be added says why (no right on the page, no professional account) and what to do there.
  Nothing found: the same. The answer has no picture to show, so none is shown.
- States: loading (skeleton in the shape of the content), empty, error with *Try again*, not connected; `blocked` said once on top (`support`, `stage`) and no button that changes anything.
- Phone from 360 px in one column, nothing scrolls sideways; all by Tab and Enter; the focus goes into the sheet and back; `start` and `end` only; every text from the catalog;
  tokens only; the page is a chunk of its own (K6).
- One browser file, one flow: connect, choose, add; once more at 390 px. States go into the component test. The scan covers the page in its states in English and `ar-XB`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S15.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S15.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S15.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S15: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Open the page yourself (`node tools/dev/stack.mjs --target e2e`, stopped again) at 1,280, 390 and 360 px and in `ar-XB`, and compare it with the mock-ups. Open it with `?oauth=failed&code=<script>alert(1)</script>`.
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S15.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- the browser flow passes on the desktop and at 390 px; the scan has 0 serious findings in both directions
- a member without the right gets the not-found page; a support sign-in sees no button that changes anything
- each code shows its sentence; `<script>` and an unknown one the general one
- each state has its component test
- pictures (desktop, 390 px, `ar-XB`) lie in `.tmp/screens/TPO1S15/` and the report names them for the owner's page

## Out of scope

- The card of a channel beyond its name and state, sign in again, remove, branches (TPO1S16). Side by side: TPO1S17.
