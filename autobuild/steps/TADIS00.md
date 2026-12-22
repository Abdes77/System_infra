# TADIS00 · The free half together

- Mark: free. Requirements: Q41.1622, Q41.1627. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1622 Q41.1627`

## Outcome

What could be built before the server core works together, is read as one diff, and is written down so that a new session can go
on from the documents alone. After this step the run waits for TADS.

## Read

- `git diff $(git merge-base origin/main HEAD) -- packages templates`, folder by folder, whole
- the reports: `grep -nE -A6 "^[-* ]*(STATUS|Provides|Deviations|Open):" autobuild/reports/TADIS*.md`
- autobuild/SPEC.md: Q41.1605 to Q41.1610, Q41.1621 to Q41.1629
- docs/ARCHITECTURE.md: the last sections, for the form
- "What it gives and what is settled" of autobuild/steps/TADIS05c.md, TADIS07b.md, TADIS09a.md, TADIS10c.md, TADIS11b.md,
  TADIS12b.md

## Owns

- `packages/server/test/advertising/leads/free-half.test.ts`
- `packages/server/src/advertising/leads/**`
- `packages/server/test/advertising/leads/**`
- `packages/server/src/origins/**`
- `packages/server/test/origins/**`
- `docs/ARCHITECTURE.md`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `free-half.test.ts`: a page of leads of Meta and one of LinkedIn from the fixtures, judged by `judgePageLead`, stored by
  `storePage`, written by `writeReceipt` on a tenant of the CRM template: one record each, one origin, one count; the same page
  again changes nothing; the record deleted, the page again: nobody comes back; `origins.keep` a year later.
- Read the diff as a whole: names and shapes that differ between two steps, one thing built twice, a type copied, a rule of a
  platform outside `rules.ts`, a value of a person in a log, an error that swallows. Mend at the cause, with a test.
- docs/ARCHITECTURE.md, a new last section "Leads in, and where a record came from (track TADI)": tables and who writes them,
  receipt before record, the five steps of a receipt, what a proof of time means, what is not connected yet. Added text only.
- `Plan changes needed:` lists every later brief that no longer fits what was built, with the corrected sentence, or "none". Do
  not edit briefs or the plan.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Every function that decides takes `now` as ISO text in UTC. No file below `advertising/` calls `Date.now()` or `new Date()`
  without an argument: after the merge the server core's clock test reads this folder.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS00: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the heading
  once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut, never
  drop a rule.

## Done when

- `free-half.test.ts` and every test of the free half pass together
- the report says under `Read as a whole:` which files were read and what was mended
- `free` passes for the whole diff
- these pass: `pnpm test packages/server/test/advertising/leads/free-half.test.ts`, `pnpm test packages/server/test/advertising
  packages/server/test/origins packages/db`, `pnpm kpi:k1 --gate`, `node autobuild/steps/tadi-checks.mjs attacks --complete`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs scope TADIS00` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS00.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS00.md`) also has `Rule 14:`, `Provides:`, `Plan changes needed:`, `Read as a whole:`, each
  at the start of a line with its text on that line or below it (`Provides:` = exported names with signatures), and under
  `Deviations:` every changed file that "Owns" does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS00
  'Rule 14:' 'Provides:' 'Plan changes needed:' 'Read as a whole:'` finds nothing missing but the line `Verify:`

## Out of scope

- Anything of TADK, TADH or TADS: not even a stand-in.

## Review

Each step was reviewed already. Read this step's own diff and the **seams**: exported names, types and calls between the steps,
and what two steps both write (receipts: TADIS10b, TADIS12a, TADIS05b). Not every file again. The question: what would the first
step after the wait have to undo?

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
