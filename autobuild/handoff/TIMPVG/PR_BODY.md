Title: Final build, TIMPVG and TIMPVM: Google Sheets, Google Contacts and Outlook contacts as import sources

This pull request carries two finished tracks, TIMPVG and TIMPVM; it contains pull request 238.

## What it adds

- Three import sources behind the interface of TIMPV1: the Google sheets a person links, a person's Google contacts with their labels, and a person's Outlook contacts with distribution lists. Reading only; each after a sign-in at the vendor.
- Two connectors for Google and one for Microsoft, notices in plain words, and one live test for each vendor that nobody has run yet.
- One joined cleaning of secrets in the connector gate (`connectors/call.ts`): main and TIMPVG had each rebuilt it. `autobuild/handoff/TIMPVG/JOIN2.md` says which promise is held by what.

## What changes for people using the app

Nothing. The keys `intake.google_sheets`, `intake.google_contacts` and `intake.microsoft_contacts` start off. No workflow can call the import operations: each names `sources: ['import']`.

## Checks

| Check | On | Result |
| --- | --- | --- |
| typecheck, lint, check; frozen and e2e-gate --reviewed | eaba0e7962, main 13d894911d in it | 0 each |
| tests of egress, config, api-contract, i18n, server connectors and intake, the fleet of server-admin, sw-navigate of the client | the same | exit 0: 11,274 passed, 3 skipped, 0 failed |
| `pnpm kpi:k1 --gate` | the same | exit 0 at the first run: 0 leaks, 4,643 cases; tables 157 of 157, procedures 354 of 354, jobs 79 of 79 |

After these runs only documents changed. Not run on this head by the track: the full `pnpm verify`, `pnpm test:e2e`, K6 and every other KPI, the live tests, `test:a11y`. The last full verify was on 2ceb8a7a9 (main of 25 December), the last browser suite on a34641293.

Independent reviews: the joined cleaning of secrets and `sources` (approved, `JOIN2.review.md`); TIMPVM's last repairs (ok with repairs; an older fault that named a living contact as deleted was found and repaired); the first join (`BUNDLE.review.md`, ok). GitHub's jobs: see below.

## Not verified

- Nothing was ever checked against the real Google or Microsoft: every fact is from the notes of part 40, the types of the npm packages or memory.
- Whether the real Google answers a stretch of 64,000 rows within 6 s and 4 MiB is unknown; the reader then falls back to smaller questions.

## Deploy

No migration, no paid service, no new dependency. Two optional variables for the client app and the worker, `OAUTH_MICROSOFT_CLIENT_ID` and `OAUTH_MICROSOFT_CLIENT_SECRET` (the Google pair is main's already). Nothing has to be done for the features to stay off.

## For the owner

`docs/HUMAN_TODO.md`, 12.TIMPVG-2 to -4 (owner) and the rest (Claude) and 12.TIMPVM-1, -2, -3 and -5 (owner): the apps at Google and Microsoft, the terms, the quota, and a trial with a test account and a real sheet before any customer gets the connections.

## Open

- Known limits of the readers are in `docs/ARCHITECTURE.md` ("Reading from Google", "Reading from Outlook contacts"). The one to know: somebody moved into an Outlook folder that was made while the import ran is reported as deleted until the next read of changes.
- An answer nested without end makes the connector call throw instead of a clean refusal, as in main before (TIMPVG-F1).
- The screens for the notices and keys are track TIMPVW's: `NOTICES.md` in both hand-overs.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01Mqro9795BWwa9cvmtVTBKp
