# TWS8S02n · The two halves together

## Outcome

The form half (S01b, S02, built and reviewed on claude/final-build-tws8-f-b) and the lead half (S01a, S03, S05, built here) are one: a person fills in a form on a page and a lead stands in the CRM. The track session merged the other branch's reviewed head before this step began; this step proves the joint and repairs what does not fit.

## Read

autobuild/SPEC.md Q45.802 to Q45.805 and Q45.811; autobuild/handoff/TWS8/NOTES.md and NOTES-B.md; autobuild/reports/TWS8S01b.md, TWS8S02.md, TWS8S03.md, TWS8S05.md with their reviews; packages/server/src/sites/entries/**, packages/site/src/parts/form/**, apps/site/server/routes/form.ts.

## Owns

packages/server/src/sites/entries/**, packages/site/src/parts/form/**, apps/site/server/routes/form.ts and their tests; packages/server/test/sites/entries/joined.test.ts (new); docs/DECISIONS.md (end). Files of TWS1, TWS7 and TWS18 only where the briefs of S01b, S02, S03 and S05 named them.

Also packages/site/src/client/ticket.ts and its test (TWS7's file; allowed by the chain session, 1 January 2027), for this alone: **a 429 without `x-door` says no more than a 5xx, so the ticket stays.** Today any answer below 500 drops it, and the same words then go out with a new one. Of packages/site nothing else but the form.

## Done when

- The ticket: a try that got no answer, then a 429 of a route, then a third try: the same ticket all three times, one entry; any other answer below 500 drops the ticket as before. The script stays inside its size (`node tools/checks/site-script.mjs`).
- The privacy text of S02 says what S05 does (12 months without a lead, else as long as the record), in every language.

- joined.test.ts, through the real route and the queue's own runner: a form sent from a page with questions becomes one lead with its outcome; the same sending twice, one; corrected words on a used ticket are asked again; a suspect one makes no lead; the site in `pages` and in a preview takes nothing; a tenant in `restricted` takes the form and gets the lead; a person erased, or a consent taken back, between the answer "sent" and the job.
- No name, rule or helper stands twice in the two halves (look for it); what was written against a stand-in in either half now uses the real thing.
- The answer to the sender is the same, in words and in the work done before it, with and without a lead of that person.
- `pnpm test packages/server/test/sites packages/site apps/site` passes; `pnpm kpi:k1 --gate` exits 0.

## For the reviewer

You did not see the work and try to break it. Read the merge itself: `git diff` of the merge commit against both parents; no line of either half may be lost. Send forms by hand against the route: hostile words, foreign ids, both languages of a page, twice at once.

## Proving it

- When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command; experiments on erp_test only; made-up people under `.example.test`; nothing is sent, goes online or is bought; nobody is asked.
- This step has a whole verify, and you do not run it: the track session runs `autobuild/handoff/TWS8/verify-run.sh S02m` between build and gate. Say in your final message that the code is final. A reviewer who changes code says so in the first line of the report.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S02m: `. The report (autobuild/reports/TWS8S02n.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has lines that BEGIN with `Used:`, `Deviations:`, `Refused:`, `Other tracks' files:` and `For the chain session:`.
- The repository is public: a way past a limit that is still open is told in the final message only.
- Do not commit or push. Take every mutation out again.

## Out of scope

Reading, notices, accepting and discarding (S04); KWS8 and the browser test (S06).

## Besides (rulings of the chain session, 1 January 2027, 09:18 UTC)

- Check that `POST /_s/form` has its route limit, that a refused request costs no database statement and draws no page, that the door applies the rule of Q45.811, and the limit on waiting entries. A gap is repaired here; one in the door itself (TWS18's) is reported.
- Without script a 429 of the route is a bare answer: it becomes a page of the site with a sentence from the catalog, as the other refusals are.
- A database that does not answer (`NoAnswerError` of @erp/db, with TWS1 and main): the person is told to try again, never that it was sent. A case for it.
- `packages/server/test/sites/entries/store.test.ts`, "refuses to erp_admin another visitor, a consent after a withdrawal and a landing that is not cut", ran into the 5 s of a test once in a gate under load and passed on the repeat. Divide it or make it do less at a time, with every expectation kept and no limit raised.
- The run files and the reports of both halves are in the branch: reports TWS8S01b and TWS8S02 are the second machine's; NOTES-B.md ends with its hand-over.
- **Two merges to read**, both made by the track session before this step: bac5a776a5 (the two halves) and 2b0ea2c34f (main 5a021f0f7d with TWS1). Read `git show --cc` of each and the files both sides changed; what does not fit is repaired here. docs/contracts/permissions.md 6.1 and 6.2 join main's twelve importers and ours.
- The reviewer begins with the isolation of tenants and the privacy of visitors: no answer, log, audit row, event or error holds another tenant's or another visitor's words, and what a stranger sends names no tenant by itself.
- The gate has K2 too.

## This step takes the place of TWS8S02m (chain session, 1 January 2027, 17:41 UTC)

The work of TWS8S02m is done and the whole verify passed on it (autobuild/handoff/TWS8/verify-S02m.txt, in the patch). Its gate refused it because the plan forbade it two files. Brief, checks and review are the same; the plan's `protect` differs in two things:

- **packages/server/src/sites/serve.ts may change**, for this alone: the route's own 429 is the page of the site for a POST that asks for text/html, same status, same Retry-After, everybody else the bare 429; and the import of the refusal page with its new name. The page names nothing a stranger could not know and echoes nothing of the request.
- **Tenant migration 3817** (`3817_restore_rule_site_entries.sql`: the function of 3816 whole, `site_entries` refused by name in point 1), with packages/db/test/restore/{rule,functions}.test.ts. Every other migration stays protected.

What the builder does: `git apply autobuild/failed/TWS8S02m.patch`; the two files the gate had put back are in git at 19f87c1735458f5957caa4bddf81d86ec3d5e4a8 (`git show <commit>:<path>`); take both over byte for byte. Then `bash autobuild/handoff/TWS8/verify-check.sh S02m` must exit 0: the code is the code of the whole verify. Change nothing in packages, apps, tools, templates, e2e or docs/contracts afterwards. Run the step's tests and write the report anew (what was built is told in docs/DECISIONS.md, lines `TWS8S02m`, and in the patch).

The reviewer reads the plan's difference too, and by name serve.ts (the limit still comes before any work of the database; no other caller's answer changes) and 3817 against 3816 line by line.
