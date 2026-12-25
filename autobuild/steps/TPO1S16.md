# TPO1S16 · Screen: a channel, its states, sign in again, remove

## Outcome

An administrator sees the state of each channel in words, signs in again, sets its branches, pauses it and takes it away knowing what will happen.

## Read

- docs/research/posts-sign-in.md: "Taking a sign-in away", "Signing in again"
- docs/design/part-58.md 14.3 screen 1 (rows "A channel", "States", "Remove"), 14.1, 14.4; D26; mock-ups 21 v2 and 28 of autobuild/designs/vanyre/
- apps/client/src/views/settings/post-channels.tsx and its parts (TPO1S15); in the same folder org-pages.tsx (choosing units), parts/{FormDrawer.tsx,return-focus.ts}
- packages/api-contract/src/contract/posts.ts; e2e/posts-networks.ts (steers the pretended networks). The browser tests use the seeded workspace `gallery`, where posting is on (TPO1S07c), and switch no feature

## Owns

- apps/client/src/views/settings/post-channels.tsx and post-channels/; apps/client/test/post-channels-states.test.tsx; e2e/posts-channels.spec.ts, e2e/a11y/posts.spec.ts, e2e/pictures/tpo1.shots.ts (added); `posts:` texts it needs

## Do not change

- The shell, the navigation, the tokens, the server.

## What to build

- **A channel**: name, network, state as icon and word, "Sign-in ends on 3 March", who connected it, the branches that may use it, comments on or off, automatic posting allowed or
  not (a switch; what it does comes with TPO5, and the text says so).
- **States**: *Connected*, *Sign-in ends in {n} days* (from 7 days on; on the last day with the hour; also for a sign-in that was given for a few days only), *Sign in again* ("Nothing is posted here until then"; the button does the sign-in and nothing else), *Paused*, *Not checked yet*, and
  the reason when the network or the feature is off. *Sign in again* is the button of TPO1S15 (once, only while the cache is `mine()`, usable again after *Back*). A **note** beside *Connected*, never a state of its own: Google is checking this place at the moment (`not_verified`); the page was not in the network's last list and is asked for again (`account_missing`). *Comments are received by another workspace* is built as a state of the component; no server answers it before TPO6.
- **Back from signing in again** with `?oauth=ok`: the page asks `posts.channels.test` for the channel. It answers for every channel of that sign-in. Only one that it lists shows *Connected*;
  else: "You signed in, but this sign-in cannot post for {name}", with *Try again* and one line on what to do: at LinkedIn, whoever is signed in there in this browser is taken without a question, so sign out there first; at Meta, choose the page in the dialog. A channel that had used advertising's sign-in is found again under what was found.
- **Remove**: a dialog (`useReturnFocus`; it does not close while the removal runs; afterwards the focus goes to the sentence that says it is gone, since its button is gone too) from `removePreview`: what stops, what is deleted, and when the permission has to be taken away at the network by hand: the place from the server's answer, a link only for Google, words for Meta and LinkedIn. For Meta it says that removing our app there ends advertising too. No number
  before TPO2 and TPO6 give one.
- A **paused** channel stays paused after a sign-in; its button is *Go on*, which asks the network and says why when it cannot. With the network switched off for the company *Pause* and *Remove* still work, *Sign in again* is not shown.
- **Pause** and **branches** with `rev`: on `CONFLICT` the page says that somebody changed it meanwhile, keeps the choice and shows the new state. **An archived or gone branch stays in the list, marked**, as `member-org.tsx` shows an archived unit: an archived one can stay chosen; a gone one has to be taken out before saving, since the server refuses it. When no branch is left, *Save* is off until another branch or *Everybody* is chosen on purpose; *Everybody* is a choice of its own and sends `'everybody'`, never an empty list (TPO1S06b). The channel of a gone branch is closed, not open. A refusal marks the branches it names.
- A change that arrives by itself is said once in a polite live region. Phone, keyboard, focus, direction, catalog and tokens as in TPO1S15.
- **A save that writes its answer or a rollback into a query cache** does so through `ownCache(queryClient)` of `@erp/runtime`, taken in `onMutate` before anything else (models: `views/settings/members.tsx` line 92, `device.tsx` line 61): an answer that comes after somebody else signed in lands nowhere. A test does that with a held answer.
- The browser file grows by: lose the sign-in, sign in again, remove, in the same session and page as the flow of TPO1S15.
- **Browser time**: In one piece the browser suite took 2,180 and 2,292 s for 216 tests on 25 December 2026, of 2,400, and `main` has five more since. So until chain F's "repairs 23" are in `main` it is accepted in the three parts GitHub uses (`tools/e2e/shard.mjs`, a file stands in one by a hash of its path), each within 1,800 s. The room is still small, and no limit is raised. This step adds **at most 30 s**, measured: the line `Browser seconds:` in the report. It goes on in the
  session and page of TPO1S15; states belong into the component test. **One scan for the states**: the pretended networks give one page with channels in the different states side by side; it is scanned twice, desktop in English and phone in `ar-XB`, and so is the dialog *Remove*, both with `scan` of e2e/a11y/scan.ts (it also checks the place of windows and of the knobs of switches, right to left). What gives first: *Pause* and the branches
  are proven in the component test alone. Never the flow.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole takes 80 to 120 minutes here with two test workers (an estimate), and a background command lasts 120 at most.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S16 >> .tmp/verify-TPO1S16.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S16.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes until the last line starts with `exit`.
  **Only a run that was cut off goes on** (time limit, restart, signal): start the same command again. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S16.md`, alone on its line.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S16: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Open the page yourself in each state (as in TPO1S15). Ask the form of branches and switches the three questions of docs/HOWTO.md, "For whoever reviews a form". Is anything said by colour alone? Does every sentence say what to do next?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 80 to 120 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S16.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S16.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the flow connect, choose, add, lose the sign-in, sign in again, remove passes on the desktop and at 390 px
- a sign-in without the page leaves the channel as it was, with the sentence for it
- a channel whose only branch is archived: saving something else sends no `orgUnitIds`, the branch stays; whose only branch is gone, or whose last one is unticked: *Save* is off until a choice is made, and no request ever holds an empty list
- every state has its component test; the page with the states side by side and the dialog have 0 serious findings, in English and `ar-XB`
- a support sign-in and a company in `restricted` see no button that changes anything, and why
- `pnpm test:pictures tpo1` draws the states side by side and the dialog too, into `.tmp/pictures/TPO1/`; the report has the lines `Pictures:` and `Browser seconds:` (at most 30)

## Out of scope

- Consent to the automatic mode (TPO5); taking over comments (TPO6); numbers of held posts (TPO2).
