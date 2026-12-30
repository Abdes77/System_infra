# TPO1S17 · Staff page: switches and ceiling

## Outcome

Staff see on `/posts` what posting may do and may cost, stop it for all, one network or one company, and set the ceiling.

## Read

- docs/design/part-58.md 14.3 screen 8, 14.1; docs/REQUIREMENTS.md section 23
- apps/admin/src/routes/credits/page.tsx and queries.ts (form), apps/admin/src/router.tsx lines 215 to 296, apps/admin/src/views/shell.tsx lines 40 to 100 and shell.test.tsx
- apps/admin/src/staff-session.ts and `setFeature` in apps/admin/src/routes/plans/page.tsx (a save beside another staff member's sign-in)
- packages/api-contract-admin/src/posts.ts; e2e/admin/credits.spec.ts, e2e/admin/helpers.ts; e2e/a11y/admin.spec.ts

## Owns

- apps/admin/src/routes/posts/** (`apps/admin/src/routes/posts/page.tsx` is the page); one route in apps/admin/src/router.tsx, one menu line in apps/admin/src/views/shell.tsx (and its test); apps/admin/test/posts.test.tsx (the states, *on* with its reason, `month_over`, `stale`, `other_staff`); e2e/admin/posts.spec.ts; one page in e2e/a11y/admin.spec.ts; a test of its own in e2e/pictures/tpo1.shots.ts (this step begins the file, TPO1S15 adds to it: docs/HOWTO.md, "Pictures for the owner's page"); the admin texts it needs; when `tools/checks/blocks-first-allow.json` exists at your start: one line in it, and its `ceiling`

## Do not change

- The server; anything else of the admin shell. `packages/blocks-staff` stays free of it.

## What to build

- **Blocks first** (builder rule 17): hand-coded, step 4 of the ladder in docs/HOWTO.md, because switches and ceiling are rows of the platform changed by staff procedures, which no block reads or calls today (looked at on 29 December 2026: the staff console has no block at all). They are no settings of a module either: the registry holds a company's values, these are for all companies and count what was spent. The report has the line `NOT FROM BLOCKS: /posts (staff console): <that reason>`; in the allow file as TPO1S15 does it (docs/design/part-60.md, 4.10).
- Who: `posts.read` sees the page and its menu line; without `posts.manage` there is no switch and no field, not a greyed one. Without `posts.read`: as the other pages do it.
- **Switches**: all, each of the seven networks, and the companies that are switched off with their reason, who and when. Off asks for a reason (3 to 500 characters) and
  asks first, with the number of companies it touches (`posts.status`): "Nothing is sent to {network} for {count} companies, taking back included. Works within 10 seconds." A company is added by the search the console has.
  **On asks for a reason too**, since the server takes none without (TPO1S10), but no second question. Never a fixed text of ours: the audit row would name a reason nobody gave.
- **Networks**: configured, not configured, or "Not known yet: no company has opened the page", with the time (5806). No variable's name or value.
- **Ceiling** per purpose (X, pictures): ceiling, used, of it not settled, the month. Entered in US dollars with at most six decimals, sent as whole millionths: 12.34 is
  12,340,000, computed on the digits and not with floating point; 0.0000001 is refused in the field. "No ceiling: nothing that costs money is sent" when there is
  none. Lower than used: a sentence says that everything stops now. The month shown goes along with the change; when it is over, the server answers `CONFLICT` `month_over`: the page loads the new month, says so and keeps what was typed.
- **Both saves send `staffId`**: `knownStaffId()` taken when the question or form opens, else at the first key, never when it is sent (form: `typedBy` in apps/admin/src/routes/email/page.tsx; its test apps/admin/test/typed-by.test.tsx). `CONFLICT` `other_staff`: the page says that another staff member is signed in now, and nothing was changed, and reads `me` again, as that page does, so that it learns who.
- `CONFLICT` `stale`: says that somebody changed it meanwhile, keeps what was typed. States: loading, error, empty; 360 px; keyboard; tokens; catalog; `ar-XB`.
- **A save that writes its answer or a rollback into a query cache** has `onMutate: sameSession` and writes only when `isMine()`: an answer that comes after another staff member signed in lands nowhere.
- **Browser time**: In one piece the browser suite took 2,180 and 2,292 s for 216 tests on 25 December 2026, of 2,400. `main` 287ac68c80 has 250; its "repairs 23" took waits out, and nobody has written down a reading since. So it is accepted in the three parts GitHub uses (`tools/e2e/shard.mjs`, a file stands in one by a hash of its path), each within 1,800 s. The room is still small, and no limit is raised. This step adds **at most 40 s**, measured: the line `Browser seconds:` in the report. One sign-in and
  one load of the page serve several assertions; states belong into the component test. What gives first: `support` reads the page in the component test alone, with the matrix of TPO1S10 as the proof of the right; then the conflict goes there. Never the switch and the ceiling. A scan waits by itself until the page is at rest; put an `expect` of what is scanned before it, no wait.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. **You never run the full verify and never wait for one**, whatever `autobuild/RULES.md` says: the track session runs it for the group (`autobuild/RUN.md`, "One full verify for a group") and puts its line in.
  Run the commands this step's gate has and the tests of every package you touched, and write in the place of that line, alone on its line, `Verify: shared, not run by the builder`.
- A new test file that mocks, stubs, spies, sets an environment variable or changes module state starts and ends with the undo block of `packages/server/test/connectors/social-connectors.test.ts`; `pnpm test tools/test/vitest-projects.test.ts` proves it. The count baseline is the session's.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report, for the session's run. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S17: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Open the page as both roles. Ask its forms the three questions of docs/HOWTO.md, "For whoever reviews a form": is an empty or missing ceiling ever read as "no limit"? Is a figure of a single company, a token or a name of a variable anywhere in the page's requests?
- **You do not run the full verify either.** If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S17.review.md`: `Verify: not run, <the commands you ran>`.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the browser flow: switch LinkedIn off with a reason after the question that names the number of companies, on again with a reason, set a ceiling, meet a conflict; as `support`: everything read, nothing to press (in the component test where the seconds need it)
- 12.34 is stored as 12,340,000; 0.0000001, a negative one and a text are refused by the form and by the server
- the scan of the page has 0 serious findings, English and `ar-XB`
- a change from a page of last month: the sentence, the new month, the typed amount kept (component test)
- the shell's test knows the line for `posts.read`
- `pnpm test:pictures tpo1` draws the page too, desktop and phone, into `.tmp/pictures/TPO1/`; the report has the lines `Pictures:` and `Browser seconds:` (at most 40) and `NOT FROM BLOCKS:`

## Out of scope

- `posts.overview` and the tab of a company (TPO2).
