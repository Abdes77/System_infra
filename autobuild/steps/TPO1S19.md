# TPO1S19 · Independent review as an attacker, and hardening

## Outcome

Somebody who did not see the work has read the whole track as an attacker, before it is merged, and what was found is repaired with a test. Sign-in, permissions and tenant isolation
change here, so `docs/REQUIREMENTS.md` section 12 asks for this.

## Read

- autobuild/SPEC.md, "Independent review"; docs/design/part-58.md 7.2, 7.3, sections 8 and 9
- the diff of the track: `git log --oneline --grep '^TPO1S'` gives its first commit; then packages/server/src/{connectors,posts}, routes/oauth-callback.ts, packages/server-admin/src/posts, the migrations 5800 to 5807
- open points of all reports autobuild/reports/TPO1S*.md

## Owns

- Repairs in the track's own files, each with its test; packages/server/test/posts/review.test.ts; the report

## Do not change

- Tests, to make them pass; limits; the frozen lists.

## What to do

Answer each question in the report under its own heading, with what you tried, not only what you read:

1. Can a token, an address with a token, or a network's text appear in an answer, log, error or row?
2. Can one company send as another through any id, wire, callback, reused connection, upload address or pace key?
3. Is the moved sender byte for byte the same for advertising? Make the recording of TPO1S01 again from the commit before it.
4. Can two calls pass the ceiling together, or money leave without a reservation?
5. Does the sweep reach every company, and nothing but what is due? Is there a way for a row to exist without its entry?
6. Can anybody choose where a sign-in comes back to? Does an old state end well?
7. Does any check of advertising, of connections or of a frozen test hold less than before? Read the changed clauses: `ads-pace.test.ts`, `oauth-dialects.test.ts`, `registry.test.ts`, `platform-api.test.ts`.
8. Is `POSTS_FAKE` reachable in production, or anything of it from a browser?

Findings: severity, file and line, the test that shows it, the repair. A high one that needs a new design is not patched: `STATUS: BLOCKED`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S19.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S19.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S19.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S19: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. **Fable at high: this is the independent review before the merge** (`autobuild/COORDINATION.md` section 13; when Fable stands above 70 % of its use it is done on Opus with a line in `autobuild/FABLE_OWED.md`). You have seen neither the work nor this step's. Take the eight questions yourself, starting with 2, 4 and 6, and do not trust the answers in the report. What you change, TPO1S19b reads. Name every changed frozen file by its full path in your report, with your verdict on its clause: `node tools/checks/frozen.mjs --reviewed` looks for it.
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S19.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- the eight headings are in the report, each with what was tried
- every finding is repaired with a test, or listed with its severity and owner
- the suites of the track, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, KPO11 and KPO15 pass after the repairs

## Out of scope

- New features; the documents (TPO1S21).
