# TADT2S16 · Leads and results

- Mark: after TADM, TADR; TADI and TADC when they are there. They must be in `origin/main`, and `main` merged into this branch, before this step
  starts (`needs`). Read "TADT2: names that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1513, Q41.1579, Q41.1584. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1513 Q41.1579 Q41.1584`.

## Outcome

A lead of TikTok comes once and to the right tenant, and a result goes back once and without plain personal data; or the run says in one line whom it
waits for.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/server/test/advertising/platforms/shared/cases/{leads,results}/`, `shared/run.ts`;
  `packages/server/test/advertising/platforms/tiktok/{speaker-leads,speaker-results}.ts`
- when they exist: `packages/server/src/advertising/leads/read.ts` and its tests; `packages/server/src/advertising/results/`;
  `packages/server/src/advertising/core/owned.ts`

## Owns

- `packages/server/test/advertising/platforms/tiktok/{leads,results}.test.ts`
- `packages/server/test/advertising/leads/` (added cases)

## Do not change

- `packages/server/src/advertising/` as a whole: TADI's reader and state (`leads/`), its proof of a Page, its tables; `owned`; TADC's consent rule; TikTok's notification (Q41.1584 point 4: `leadHook` is not
  registered)
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **Either order works.** `leads.test.ts` and `results.test.ts` look whether `advertising/leads/` and `advertising/results/` exist. There: every case
  runs, and leaving one out fails. Not there: the test prints and the report has the line `leads: waits for TADI` or `results: waits for TADC`, and
  passes. The closing message carries that line.
- **The lead file, of a managed and of a connected account** (decided by the chain session on 24 December 2026; it replaces Q41.1579 point 4):
  - The request that makes the download task names the form: `objectIds` `[form]`, owned by the mirror.
  - The reader keeps the task id that TikTok answered, with tenant, account and form, in its own state.
  - The request that fetches the file, on every page: `objectIds` `[form, task]`. `owned` says yes for a task id only when that state holds it for the
    same tenant, account and form. Never `[]`, and never a task id from another call's answer.
  - **TADI builds the state and the reader, TADS the answer of `owned` for a task. This step builds nothing of it** and does not loosen the door. It
    checks it with attack cases, each with 0 requests sent for the foreign id: B's task id in A's request under one manager, and under one sign-in; a
    task id of A's other account; a task id of another form; a task id that was never stored. Control: the honest read passes for both kinds of row.
  - TADI is in `main` without this, or TADS's `owned` does not answer for a task: `STATUS: BLOCKED` with the exact need. TADI is not in `main` at all:
    the line `leads: waits for TADI` (Q41.1513), and the cases are named in it.
    TADT2S23 carries that line into the "ready" message and into the list of what is open before TikTok is switched on for any customer.
  - When TADI or TADS settled it in another way that the chain session passed on, theirs stands: the same attacks, their shape.
- Leads: over three regions each once; the same twice; a list that breaks off starts again at `cursor: null` with the same `from`; the next `from` is
  never later than the start of the last read; a form of another tenant; a form that changes its tenant between two pages; `ad_id` is a creative's and
  matches none of our ads, and the lead still arrives.
- Results: `crm:<id>` targets only, never `offline:`; without TikTok's lead id `skipped`, `no_id`; older than 27 days `too_old`; at most 650 and
  262,144 bytes; one bad event does not lose the others; 20001 leaves each in doubt; a lost one is sent again only within 40 hours; only hashes and
  click ids in what the speaker hears; a target of another tenant is refused.
- **The planted fault "one lead region left out"** (contract 5.21): when `advertising/leads/` exists, a wrapped copy of `listLeads` that skips the
  second region runs through TADI's reader, and `leads.test.ts` finds that leads are missing. Not there: it is named in the `waits for` line of the
  report.

## Done when

- `node autobuild/steps/tadt2-checks.mjs waits` passes: the cases ran, or the line stands in the report, and never both
- with TADI: T1's reader asked for T2's form sends nothing, on the first page and in the middle; the other platforms' lead tests pass unchanged; every
  attack with a foreign task id sends nothing
- no plain e-mail address or phone number in any request, log line or row outside TADI's sealed fields
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/leads.test.ts packages/server/test/advertising/platforms/tiktok/results.test.ts`, `node
  autobuild/steps/tadt2-checks.mjs cases --step TADT2S16`, `node autobuild/steps/tadt2-checks.mjs waits`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S16` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S16` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Leads and results:`

## Out of scope

- Making forms (by hand, TADT-4); subscribing to notifications; the consent rule itself.

## Review

By an agent that did not see the work, on Opus at high effort. Take away the question to `owned` in your head: which test fails? Give the reader a
form that belonged to T1 yesterday and to T2 today. A reviewer does not run the full `pnpm verify` (contract section 1).
