# TOF1S05 · Acceptance of the first half and its documents, for the first pull request

Depends on: TOF1S01a, TOF1S03, TOF1S03b, TOF1S02, TOF1S04. Requirements Q42.101 to Q42.106 of `autobuild/SPEC.md`.

## Outcome

It is proven, not assumed, that S01a to S05 (with S03b) alone can go into `main`: a first pull request of their own, on the go-live list. The documents say what is there. S06 to S10 follow with a second plan and are not begun here.

## How this step is worked

- **A permission check that refuses a command ends that action.** No second tool, no other form of the same change; the refusal goes into the report. Files are edited with Edit and Write, not by scripts that write their text.
- **Anyone can read what is written here:** no secret, no person's address, no account of how a limit could be passed, in documents, reports and commit messages.
- **Trial and free version are first offers to test:** the documents call their numbers start values that staff change. Look once more that no code is named after them and that none of their numbers stands outside the seed and tests.
- **Stripe is never called**, only the stand-in; nothing is bought; no key is asked for.
- **Everything long runs detached**, one after the other, output in `.tmp/`, and is not looked at every few minutes. **You run once each, on the final tree:** the whole `pnpm verify`, `pnpm kpi:k4 --gate`, `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate`, and write a line for each: `Verify: exit 0 in <seconds> s`, `K4: exit 0, <reading>`, `K5: exit 0, <reading>`, `K6: exit 0, <reading>`. The gate does not repeat them; it runs K1 and K2, the review checks and this half's own tests. **The reviewer never runs a whole verify** and reads your numbers instead.
- **They/them** for people, in every document.
- **The whole suite takes 75 to 90 minutes on this machine** (four parts of 1,108 to 1,268 s were measured), and `pnpm verify` as much and more. Give the background run that room (its own time limit too), start it when nothing else is heavy, and do not take a long run for a hanging one.
- **The first half is not ready before GitHub's run over TOF1S01a, TOF1S03 and TOF1S03b is green.** The track session started it after the review of TOF1S03b and writes its line into `autobuild/reports/TOF1-whole-runs.md`: `TOF1S03b: GitHub run <number>, every job green at <commit, 40 characters>`. Look for the line first. If it is missing, change nothing and report `STATUS: BLOCKED: the line of GitHub's run is missing`; never write it yourself. Copy it into your report after `Whole run: `.
- The checks of this step are not changed by this step, nor is any limit, floor or test loosened.

## For the reviewer

This is the one required review of sign-up before the merge. You did not see the work. **Read the whole diff of this half against main, `git diff origin/main...HEAD`**, not only the last step's, and the specification first. Ask above all:
- Can anybody be charged, or start, on terms other than those shown? Is `seen` only compared?
- Does any answer, time limit or text tell a stranger which plan or code exists? Do `terms` and `start` share their limits?
- Can the seed, run twice or late, change or double what staff made? Does it switch on enforcement for anybody?
- The number of users (S03b): is it one number wherever a user is added, in every state of a company, and still compared under the lock?
- `e2e/signup-trial.spec.ts`: would it go red if the terms were missing or a customer were made at the stand-in?
- `offer_get`: rights, search path, and nothing in its answer that a visitor should not see.
- Does an older page of the client that sends no `seen` still sign up?
- Is anything in the way of the second half: the form of `salePriceOf`, `days` null, `after`, the migration number?

Repair what you find with a test, inside this half, and run the checks that cover it. Name every changed frozen file by its full path, or write that none changed. Leave the diff's size and the files you read in the review.

## Read

- `autobuild/SPEC.md` (Q42.101 to 106), `docs/design/part-42.md` 4.1, 4.2; the closing blocks in `autobuild/reports/TOF1S0*.md` and the reviews beside them (`TOF1S01.md` is history, `TOF1S01a.md` counts); `autobuild/reports/TOF1-whole-runs.md`
- `autobuild/CHAIN.md`: "Rules that keep parallel tracks from colliding", "A track is finished when"
- `docs/HOWTO.md` "How to change a frozen contract"; `docs/ARCHITECTURE.md:9659-9685`; `docs/RUNBOOK.md:3318-3340`; the last section of `docs/BUILD_REPORT.md`
- `git diff --stat origin/main...HEAD`

## Owns

Documents, by new sections or lines only; nobody else's text is rewritten:
- `docs/ARCHITECTURE.md`: `### Signup says what it gives (track TOF1)` inside "Plans, trials and billing stages": `signup.terms`, `seen`, `salePriceOf` and who replaces its inside, `offer_get`, the shared limits (that they are shared, not how to use them up), and the one function for the number of users; the sentence on the seat limit near line 3704 gets the running trial
- `docs/RUNBOOK.md`: `## The first trial and the terms of a signup (track TOF1)`: the command, what it prints, what to do when it says that there is no staff owner, where staff change an offer, what `terms_changed` means to a customer who asks
- `docs/THREAT_MODEL.md`: the row of S01a (it names TOF1S01), checked; `docs/HUMAN_TODO.md`: the item `7.TOF1-1`, checked; `docs/README.md` only if a document was added
- `docs/BUILD_REPORT.md`: `## Final build, track TOF1` with the table of the six steps, the measurements, what is open and "Second half: S06 to S10, not built"
- `docs/DECISIONS.md`, lines at its end: (1) `- TOF1S05: ... signup.start ... seen ...`: `signup.start` takes the optional `seen` and the list of `platform_api` functions grows by `offer_get`, both named by the specification as changed clauses; that no frozen file changed, or, if `node tools/checks/frozen.mjs` says one did, the record lines of `pnpm contract:record` with clause, reason and review; (2) that `4200_offer_get.sql` is taken and S06's file is `4201_offers.sql`, if the line `TOF1S01` does not say it already; (3) that the whole browser suite is GitHub's run on the pull request and the recorded local run is owed at the close of the track (S10); (4) every default the steps chose that has no line yet
- `docs/KPI_LOG.md`, `autobuild/kpi.json`: written by the KPI commands. `tools/accept/suites.json` and `docs/acceptance/suites.json` stay as they are
- A fault the acceptance finds: the code of this half that causes it, with a test that is red without the repair

## Interfaces

- **KPIs:** `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` (a new procedure and function) are the gate's; `kpi:k4` (a migration), `kpi:k5` and `kpi:k6` (the signup page), run by you alone. The line `KPIs:` names your three with their readings and `K1, K2: by the gate`. A target that is missed is compared with `origin/main` on this machine before anything is said about its cause.
- **The whole browser suite** is GitHub's run on the final head of the pull request (board order 1031). You do not run it. The report says `Browser suite: GitHub's run on the pull request`, and nothing is called ready before that run is green; `For the chain session:` repeats this.
- **The floor** (`minPassed`) is raised only from a recorded run of the whole suite, so it is left: `Floor: unchanged`, with the number of tests added. The recorded run is owed at the close of the track (S10).
- `Deploy:` one additive migration (`4200_offer_get.sql`) before the new code, no variable, no online step; then by hand, once, `7.TOF1-1`.
- `Deleted files:` every file `origin/main...HEAD` deletes, or none. `Not verified:` what only the live service can show. `For the chain session:` what the pull request must say, in plain words: what a customer notices, what the owner may want to change.

## Done when

- a table in the report names for each of Q42.101 to Q42.106 the test that proves it, by file and test name, each opened and read
- the line of GitHub's run over the first three steps is there and green, and `pnpm verify` ran to its end with exit 0 on the final tree
- K4, K5 and K6 pass with `--gate`, each run once, with its line; K1 and K2 pass in the gate
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` pass
- every document above has its part, and every command, path and name written there was tried
- the diff against `origin/main` holds nothing of S06 to S10 and no file outside the six briefs without a reason in the report
- the report `autobuild/reports/TOF1S05.md` holds the lines `Whole run:`, `Verify:`, `K4:`, `K5:`, `K6:`, `KPIs:`, `Browser suite:`, `Floor:`, `Deploy:`, `Deleted files:`, `Not verified:`, `For the chain session:` and `## Closing block`
- every short command of this step in `autobuild/plan.json` exits 0; the gate runs the long ones; no server is left running

## Out of scope

- The pull request, the merge of `main` and the release: the track session does them. The second half's steps, and wishes for them beyond a line in the closing block.
