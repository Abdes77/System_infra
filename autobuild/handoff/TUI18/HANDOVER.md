# Hand-over of track TUI18 (channels, AI replies, knowledge base, website chat; part 59, chain C)

Written 25 December 2026, between S17 and S18, on `claude/final-build-tui18`. The rules are `autobuild/CHAIN_C.md`, then
`autobuild/CHAIN.md`, "A track session, step by step", on the chain session's branch `claude/keen-brahmagupta-qnntx5`.

## Where it stands

- `node autobuild/ab.mjs status` and `autobuild/state.json` say which step is next; every closed step is built, reviewed and pushed.
  18 of 26 are closed (S01 to S17 and S12A). The run is not archived.
- The three settings pages are complete (S01 to S12A). The website chat has its client, build, bubble, form, messages and
  accessibility (S13 to S17); files (S18), the served script (S19), the isolation test (S20) and the browser tests (S21) are missing.
- Main 1a4435b2d is merged (dc1d476d0). No migration, procedure, feature key or variable so far.

## What comes next, in order

1. S18 to S21 by the loop: `node autobuild/ab.mjs next`, the agent with exactly the printed fields, `gate --wait 540`.
2. **Before S22**: pause, merge main in one merge commit (it holds the repair of the warm start and `networkMode: 'always'`), measure
   its first load again (the limit is main plus 1 kB: S22, S24 and `plan.json`), see whether TUI01's `registerShellEntries` is in it.
3. S22 to S25, then the close of `CHAIN.md` with the differences of chain C, and "ready" to the chain session.

## For the ready report, beside the step reports

- `Deploy:` the two changes of `apps/client/vercel.json` word for word (S19); the storage bucket's CORS rule must allow `PUT` from any
  origin (`docs/HUMAN_TODO.md` 2.11): a visitor's file goes from the customer's website.
- Not verified: Meta itself (no account), a real bucket (412, signed headers, CORS), the hosting rewrite, a real phone, a real screen reader.
- Open: a lost answer to "Add" can create a second website chat; no answer of the API shows `sender_proven` or `leadIsTheirs`; the server
  faults of `autobuild/specs/TUI18/FORMS_LOOKBACK.md`; the tests seen red once, in `autobuild/specs/TUI18/KNOWN_FLAKY.md`.
- UI_DEFERRED row TKNW2S10 "Tenant, the playbook of its segment by section" is not in this plan: a step of its own later.

## Before any run

`pg_ctlcluster 16 main start` (down after every restart of the container). Nothing beside a full verify. Never `playwright install`.
