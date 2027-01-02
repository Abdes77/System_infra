# TOF1S08c · Acceptance of the part that lands early: versions, kinds and amounts

**Used only when S09b would wait for TOF2 for more than about two days.** It is not in `plan.json`; `NOTES.md`, "Landing S06aa to S08b first", says how it is put in. S09a to S10 then follow in a pull request of their own.

Depends on: TOF1S08b, and with it S06aa to S08a. Requirements Q42.104, Q42.108, Q42.113, Q42.114.

## Outcome

It is proven that staff can make offers with versions, kinds and amounts that hold, that two run side by side, and that nobody who pays, or is on no offer, notices anything. An offer without an end cannot be given yet, and the documents say so. This pull request can land.

## How this step is worked

- **A command the permission check refuses stays refused**, in every form; it goes into the report. Files are edited with Edit and Write.
- **The repository is public:** no secret, no person's address, no account of how a limit could be passed, in documents, reports and commit messages.
- **Stripe is never called**, only the stand-in; no key is asked for.
- **Everything long runs detached**, one after another, output in `.tmp/`, not looked at every few minutes. **You run once each, on the final tree:** `pnpm verify`, `pnpm accept:run --only test:e2e,test:a11y`, `pnpm kpi:k4 --gate`, and write a line for each: `Verify: exit 0 in <seconds> s`, `Browser suite: exit 0, <n> passed`, `K4: exit 0, <reading>`. The gate runs K1, K2, KOF1, KOF2, the review checks, the server packages in six parts and the other packages. **The reviewer runs no whole verify** and reads your numbers.
- **GitHub's two runs come first.** `autobuild/reports/TOF1B-whole-runs.md` must hold a line for TOF1S07a and TOF1S08b: `<step>: GitHub run <number>, every job green at <commit, 40 characters>`. The track session writes them. If one is missing, change nothing and report `STATUS: BLOCKED: the line of GitHub's run is missing`; never write it yourself.
- **The pull request is merged only after a green run of GitHub on its final head**, the review's repairs in it.
- **They/them** for people. No check, limit, floor or test is loosened.

## Read

- `autobuild/SPEC.md` (Q42.104, Q42.108, Q42.113, Q42.114, KPIs, frozen clauses); `docs/design/part-42.md` 7, 8; the closing blocks and reviews of S06aa to S08b; `autobuild/archive/TOF1A/reports/TOF1S05.md`
- `autobuild/CHAIN.md`: "Rules that keep parallel tracks from colliding", "A track is finished when"; `docs/HOWTO.md:915-930`
- `e2e/offers.spec.ts`; what track TOF1 already has in `docs/{ARCHITECTURE,RUNBOOK,BUILD_REPORT,THREAT_MODEL,HUMAN_TODO}.md`; `git diff --stat origin/main...HEAD`

## Owns

- `docs/ARCHITECTURE.md`: `### Offers: versions and kinds (track TOF1)`, with the order of locks by a pointer to the header of `4201_offers.sql` (S10 adds "no end" and changes the heading); `docs/RUNBOOK.md`: making, changing, publishing and ending an offer, what a company above a limit sees; `docs/THREAT_MODEL.md`: the rows checked; `docs/HUMAN_TODO.md`: `7.TOF1-2` says that the free version can be published only after the next part has landed; `docs/BUILD_REPORT.md`: this part under `## Final build, track TOF1`; `docs/HOWTO.md`: one entry "Add a limit an offer can hold" if it is not said there
- `docs/DECISIONS.md`, lines at its end: every default of these steps that has no line yet; the frozen clauses that changed, with clause, reason and review
- `docs/acceptance/suites.json`, `tools/accept/suites.json` by the commands only; `docs/KPI_LOG.md`, `autobuild/kpi.json` by the KPI commands
- a fault the acceptance finds: the code of these steps that causes it, with a test that is red without the repair

## Interfaces

- **The recorded run of the whole browser suite is owed here:** `pnpm accept:run --only test:e2e,test:a11y`, then `node tools/accept/run.mjs --floor --raise`; `Floor: <before> to <after>`.
- K3, K5, K6 and K7: say whether one of these steps touched what they measure. Without a reason they are not run; S10 runs K5 and K6.
- A KPI that is missed is compared with `origin/main` on this machine before anything is said about its cause.
- `Deploy:` the migrations 4201 and 4202 before the new code; by hand `7.TOF1-1`. `Deleted files:`, `Not verified:`, `For the chain session:` what the pull request says in plain words: customers notice nothing until staff publish an offer, and what comes with the next part.

## Done when

- a table in the report names for each of Q42.104, Q42.108, Q42.113 and Q42.114 the test that proves it, by file and test name, each opened and read; Q42.108 with one line for each way a record is made; what of them waits for S09a to S10 is named
- the two lines of GitHub's runs are there; `pnpm verify` and the browser suites ran to their end on the final tree; the floor is raised by the command
- K4 once by you; K1, K2, KOF1, KOF2 in the gate; all inside their targets
- an offer without an end is refused at a save and at publishing (`not_yet`), and no document, page or mail promises one
- `Browser time: <seconds> s` is the time of `e2e/offers.spec.ts`, at most 25
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` pass
- every document above has its part, and every command, path and name in it was tried; the diff against `origin/main` holds no file outside the briefs of S06aa to S08b without a reason
- the report `autobuild/reports/TOF1S08c.md` holds the lines `Whole runs:`, `Verify:`, `Browser suite:`, `Browser time:`, `Floor:`, `K4:`, `KPIs:`, `Deploy:`, `Deleted files:`, `Not verified:`, `For the chain session:` and `## Closing block`
- every short command of this step in `autobuild/plan.json` exits 0; no server is left running

## For the reviewer

**This is the one required review of this pull request before the merge**, for permissions (S07a) and the exact number of records (S07b). You did not see the work. Open the `## Closing block` of each step's report and the drawings of the locks in the reviews of S06aa and S06b first. Read the specification, then **the whole diff, `git diff origin/main...HEAD`**, then the steps' reviews. Ask above all:
- Every way a record is made or changed: does it go by the narrowed policy and, where a number holds, by the exact one? Is any configuration answered for other kinds than it was made for?
- The order of locks: is there a circle between signing up, provisioning, a payment event and staff's changes? Can the numbers of a family come apart?
- `tenant_take_offer` is in the database and no procedure calls it yet: is it right for who will?
- Does any statement change what a version gives?
- Does a failure (the read of the kinds, the count) ever end in "allowed"?
- Do the database and the code of before work with each other during the release, both ways round?
- What do S09a, S09b and TOF3 need that is now hard to change?

Repair what you find with a test and run what covers it. Name every changed frozen file by its full path, or write that none changed. Leave the size of the diff and the files you read in the review.

## Out of scope

- An offer without an end, going on with the next offer, `/billing` (S09a to S09c), the third offer in the browser (S10); the merge of `main`, the pull request and the release: the track session does them.
