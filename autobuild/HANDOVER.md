# Hand-over note, track TAS12

Kept true on the branch. A session that continues: read CHAIN.md ("A track session, step by step") and CHAIN_C.md (differences 5 to 9), then this note.

- Branch from main 261b64f3a. Spec copied to `autobuild/SPEC.md`. Check-in at minute 19 exists.
- Plan and briefs are written (8 steps, helper scripts in `autobuild/checks/`) and went through round 1 of the plan review (`autobuild/PLAN_REVIEW.md`). Next: `ab.mjs init` and `ORCHESTRATOR.md`, with the differences below.
- At the end: close as CHAIN.md step 6 a to c, no pull request, one message to `@parent`.

## The orchestrator's sequence (differs from ORCHESTRATOR.md step 3)

A full `pnpm verify` takes 30 to 60 minutes on this machine. No agent waits for it, and **the gate comes after it, never before**: both use the test databases, and the first check of the gate refuses while it runs.
`V` is `bash autobuild/checks/verify-apart.sh`, `A` is `bash autobuild/checks/accept-apart.sh`. Run each `wait` as one background command with a time limit of 7,200,000 ms, and end the turn.

**Steps S01a, S01b, S01c, S02, S03, S04** (`<step>` is `TAS12S01a` and so on):

1. The build agent ends. It started the run itself.
2. `V wait <step>`: waits for the end, prints `VERIFY-END … exit <n>` and writes the line `Verify: …` into the report.
   It says there is no run, and the report says DONE: `V start <step>`, then `V wait <step>`.
3. `node autobuild/ab.mjs gate --wait 540`. Take what it prints under `next`.
4. The review agent ends. `V start <step>r`, then `V wait <step>r`. When the review changed no code it says "already passed on this content" and there is nothing to wait for.
5. The gate again. Only then the next step.

**Step S05**, after the review of S04 is through its gate and committed:

1. `A start`, then `A wait`. One to three hours. Everything that is code must be committed.
2. It ends with 0: start the agent of S05 as `next` printed it. Not with 0: do not start it; see "Red".
3. The agent ends: the gate. **Step S06** goes by ORCHESTRATOR.md as it stands; no full verify.

`ab.mjs` prints the action of S05 as soon as S04 is closed: hold it until the acceptance has ended. Between two steps never run `pnpm test`, K1 or K2 while `V` or `A` runs.

## Red

- **A red full verify is a failed attempt of its step.** Run the gate: it fails at its first check, names the failed tests, and the script goes on to the next attempt. Do not start the run again.
- **A red run after a review** (`<step>r`): the same; the gate gives it back to a reviewer.
- **Only when the cause is shown to lie outside the track** may the same content run again: `V start <step> --again "<cause>"` (or `A start --again "<cause>"`). Shown means: the failing test fails in the same way on the commit of main
  the branch stands on, or the log names the machine (disk full, killed, no connection to the database). "It passed the second time" shows nothing. Write it down as a finding first: a line here under "Runs", and
  one on the board for the track that owns the test. Never pass over it.
- **A red suite of the acceptance**: the run stops there. A fault of the track goes to `rescue` or a repair step; the repair is code, so K1, K2, verify and the browser suite run anew on it. Outside the track: as above;
  then only the suites that did not end well run again, and S05 lists both runs.
- **`died without an end`** (the machine restarted): `--again "machine restarted at <time>"`. **`stopped`**: the same with its cause.
- **"missed on time" is not red.** The suite ran to its end without a failure, over its limit. It is written so, never as "pass" or "met".
- After a red acceptance `autobuild/kpi.json` holds the readings of that run; `git checkout -- autobuild/kpi.json` before a repair step.

## What stays open after S05

GitHub's `e2e` and `verify` on the head of the pull request are the remaining proof. They must be green before the merge; the chain session sees to it.

## Runs

(One line for each red, stopped or died run: its id, the cause, the finding.)
