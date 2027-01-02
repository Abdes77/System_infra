# TOF1S10 · Acceptance of the second half, its documents and numbers

Depends on: every step of this plan. Requirements Q42.104 and Q42.107 to Q42.114.

## Outcome

It is proven that offers of any kind work, on the server and in a browser, and that nobody who pays, or is on no offer, notices anything. The documents say what is there. The second pull request can land.

## How this step is worked

- **A command the permission check refuses stays refused**, in every form; it goes into the report. Files are edited with Edit and Write.
- **The repository is public:** no secret, no person's address, no account of how a limit could be passed, in documents, reports and commit messages.
- **Stripe is never called**, only the stand-in; no key is asked for.
- **Nothing whole runs twice** (board orders 995, 1031 and 1454). GitHub's run on the head of the track's draft pull request is the whole `pnpm verify`, all server tests and the browser suites of this step; `node autobuild/steps/tof1-whole.mjs` asks GitHub for it and compares the tree. You do not run them here. The report says `Verify: GitHub run <number>, every job green at <commit>` and `Browser suite: GitHub run <number>, <n> jobs green`.
- **You run once each, on the final tree, detached and one after another**, output in `.tmp/`, not looked at every few minutes: `pnpm kpi:k4 --gate`, `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate`, `pnpm accept:run --only test:a11y`. A line for each: `K4: exit 0, <reading>` and so on. The gate runs K1, K2, KOF1, KOF2 and `e2e/offers.spec.ts`; you take their readings from it. `node tools/accept/run.mjs --help` is no help: without a flag it starts the whole list.
- **The order:** build and documents; your own runs; the review; its repairs with the tests they need; one push without `[skip ci]`; GitHub's run; the track session writes its line `TOF1S10: GitHub run <number>, every job green at <commit, 40 characters>` into `autobuild/reports/TOF1B-whole-runs.md`. After that only files under `autobuild/` change, or the run is made again. **The reviewer runs no whole verify.**
- **The pull request is merged only after a green run of GitHub on its final head**, the review's repairs in it. Your report says so under `For the chain session:`. TOF2 lands first: S09b and S09c stand on it.
- **They/them** for people. No check, limit, floor or test is loosened.

## Read

- `autobuild/specs/TOF1/SPEC.md`, the same as `autobuild/SPEC.md` unless a merge of `main` put another track's there (Q42.107 to Q42.114, KPIs, frozen clauses); `docs/design/part-42.md` 7, 8; the closing blocks and reviews of this plan's steps; `autobuild/archive/TOF1A/reports/TOF1S05.md`
- `autobuild/CHAIN.md`: "Rules that keep parallel tracks from colliding", "A track is finished when"; `docs/HOWTO.md:915-930`
- `e2e/offers.spec.ts`, `e2e/signup-trial.spec.ts`; what track TOF1 already has in `docs/{ARCHITECTURE,RUNBOOK,BUILD_REPORT,THREAT_MODEL,HUMAN_TODO}.md`
- `git diff --stat origin/main...HEAD`

## Owns

- `e2e/offers.spec.ts`: the third offer (no end, 5 users, two kinds), made in the admin app and walked by its link to the workspace: a record of a listed kind, no "New" for another, `/billing` says that nothing ends. The file stays at 25 s or less (20.1 s before it). **It gets a client address of its own:** the browser suites already use every start without a card that one address has in a day (`offers`, `plan-and-settings`, `signup-trial`)
- `docs/ARCHITECTURE.md`: `### Offers: versions, kinds, no end (track TOF1)`; `docs/RUNBOOK.md`: making, changing, publishing and ending an offer, what a company above a limit sees, how to switch it off for one and for all (design 7); `docs/THREAT_MODEL.md`: the rows checked; `docs/HUMAN_TODO.md`: `7.TOF1-2` checked; `docs/BUILD_REPORT.md`: the second half under `## Final build, track TOF1`; `docs/HOWTO.md`: one entry "Add a limit an offer can hold" if it is not said there
- `docs/DECISIONS.md`, lines at its end: every default of this half that has no line yet; the frozen clauses that changed, with clause, reason and review
- `docs/acceptance/suites.json`, `tools/accept/suites.json` by the commands only; `docs/KPI_LOG.md`, `autobuild/kpi.json` by the KPI commands
- a fault the acceptance finds: the code of this half that causes it, with a test that is red without the repair

## Interfaces

- **The floor of the browser suites.** `test:e2e` does not end within its 2,400 s on these machines and is not run again for that (order 1186; main's own record says the same): `node tools/accept/run.mjs --floor` may name `test:e2e` and nothing else, and GitHub's run proves the tests. `test:a11y` is recorded here. `Floor: <before> to <after>`, or why it stays. No number is set by hand.
- K3 and K7: say whether a step of this half touched what they measure; KOF1 is the measure of the list. Without a reason they are not run.
- A KPI that is missed is compared with `origin/main` on this machine before anything is said about its cause.
- `Deploy:` the migrations 4201, 4202, 4203 and 5998, before the new code; `pnpm seed:platform` for the new feature key; by hand `7.TOF1-1`, `7.TOF1-3` **before** the release, and, when it is wanted, `7.TOF1-2`. `Deleted files:`, `Not verified:` (what only the live service shows), `For the chain session:` what the pull request says in plain words: what a customer notices (nothing, until staff publish an offer), what the owner may want to change.

## Done when

- a table in the report names for each of Q42.104 and Q42.107 to Q42.114 the test that proves it, by file and test name, each opened and read; Q42.108 with one line for each way a record is made
- `node autobuild/steps/tof1-whole.mjs` exits 0; the floor is as above
- K4, K5, K6 and `test:a11y` once by you; K1, K2, KOF1, KOF2 in the gate; all inside their targets
- the third offer is walked in the browser; `Browser time: <seconds> s` is the time of `e2e/offers.spec.ts`, at most 25, and the whole track's new browser time is at most 60 s
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` pass
- every document above has its part, and every command, path and name in it was tried
- the diff against `origin/main` holds no file outside this plan's briefs without a reason in the report
- the report `autobuild/reports/TOF1S10.md` holds the lines `Whole runs:`, `Verify:`, `Browser suite:`, `Browser time:`, `Floor:`, `K4:`, `K5:`, `K6:`, `KPIs:`, `Deploy:`, `Deleted files:`, `Not verified:`, `For the chain session:` and `## Closing block`
- every short command of this step in `autobuild/plan.json` exits 0; no server is left running

## For the reviewer

**This is the one required review of this half before the merge**, for permissions (S07a, S09ab, `members.remove`, `members.revokeInvitation`) and money (S07b, S09a, S09ab, S09b). It runs on Opus at high; its row in `autobuild/FABLE_OWED.md` stays open (order 1438). You did not see the work. `TOF1S10.review-brief.md` beside this brief says where to begin and what was found in the steps. **Open the `## Closing block` of each step's report and the drawings of the locks in the reviews of S06aa, S06b and S09b first**: they name what to look at. Read the specification, then **the whole diff, `git diff origin/main...HEAD`**, then the steps' reviews. Ask above all:
- The order of locks: does the code still agree with the header of 4201 and the drawings, all steps and `main` joined?
- Every way a record is made or changed: does it go by the narrowed policy and, where a number holds, by the exact one? Is any configuration answered for other kinds than it was made for?
- Can a company get, keep or lose a plan, an offer or a limit by an order of events nobody named: paying, cancelling, taking an offer, a late event, a change by staff, at the same moment?
- `billing_state`: is every answer for everybody else the one before? Who reads it and now meets a new case? Is use before a first subscription never charged (`meter_note`)?
- Can anything be reached with `lockExempt` that could not before, beyond `billing.takeOffer`, `members.remove` and `members.revokeInvitation`?
- Does any statement change what a version gives? Can the numbers of a family come apart?
- Does a failure (the read of the kinds, the count, the next offer) ever end in "allowed"?
- Do the database and the code of before work with each other during the release, both ways round?
- What does TOF3 need that is now hard to change?

Repair what you find with a test and run what covers it. Name every changed frozen file by its full path, or write that none changed. Leave the size of the diff and the files you read in the review.

## Out of scope

- The merge of `main`, the pull request and the release: the track session does them. TOF3.
