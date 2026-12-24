# TPO1S17 · Staff page: switches and ceiling

## Outcome

Staff see on `/posts` what posting may do and may cost, stop it for all, one network or one company, and set the ceiling.

## Read

- docs/design/part-58.md 14.3 screen 8, 14.1; docs/REQUIREMENTS.md section 23
- apps/admin/src/routes/credits/page.tsx and queries.ts (form), apps/admin/src/router.tsx lines 215 to 296, apps/admin/src/views/shell.tsx lines 40 to 100 and shell.test.tsx
- packages/api-contract-admin/src/posts.ts; e2e/admin/credits.spec.ts, e2e/admin/helpers.ts; e2e/a11y/admin.spec.ts

## Owns

- apps/admin/src/routes/posts/**; one route in apps/admin/src/router.tsx, one menu line in apps/admin/src/views/shell.tsx (and its test); e2e/admin/posts.spec.ts; one page in e2e/a11y/admin.spec.ts; the admin texts it needs

## Do not change

- The server; anything else of the admin shell. `packages/blocks-staff` stays free of it.

## What to build

- Who: `posts.read` sees the page and its menu line; without `posts.manage` there is no switch and no field, not a greyed one. Without `posts.read`: as the other pages do it.
- **Switches**: all, each of the seven networks, and the companies that are switched off with their reason, who and when. Off asks for a reason (3 to 500 characters) and
  says what it does: "Nothing is sent to {network}, taking back included. Works within 10 seconds." A company is added by the search the console has.
- **Networks**: configured, not configured, or "Not known yet: no company has opened the page", with the time (5806). No variable's name or value.
- **Ceiling** per purpose (X, pictures): ceiling, used, of it not settled, the month. Entered in US dollars with at most six decimals, sent as whole millionths: 12.34 is
  12,340,000, computed on the digits and not with floating point; 0.0000001 is refused in the field. "No ceiling: nothing that costs money is sent" when there is
  none. Lower than used: a sentence says that everything stops now.
- `CONFLICT`: says that somebody changed it meanwhile, keeps what was typed. States: loading, error, empty; 360 px; keyboard; tokens; catalog; `ar-XB`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S17.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S17.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S17.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S17: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Open the page as both roles. Is a figure of a single company, a token or a name of a variable anywhere in the page's requests?
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S17.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- the browser flow: switch LinkedIn off with a reason, on again, set a ceiling, meet a conflict; as `support`: everything read, nothing to press
- 12.34 is stored as 12,340,000; 0.0000001, a negative one and a text are refused by the form and by the server
- the scan of the page has 0 serious findings, English and `ar-XB`
- the shell's test knows the line for `posts.read`
- pictures lie in `.tmp/screens/TPO1S17/`, named in the report

## Out of scope

- `posts.overview` and the tab of a company (TPO2). Side by side: TPO1S15, TPO1S16.
