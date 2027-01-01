# TBLK4S12d · The second reading, of the repair alone

## Outcome

An agent that saw neither the work nor the repair being made says whether each finding of the review is closed and whether the repair opened anything. You change no product code. This step is in the plan only after TBLK4S12c.

## Read

- autobuild/reports/TBLK4S12b.md (the findings, and `Reviewed:`); autobuild/reports/TBLK4S12c.md and TBLK4S12c.review.md
- the repair alone: `git diff <the commit after Reviewed: in TBLK4S12b.md> HEAD -- packages apps tools`; around it only what a line needs to be judged

## Owns

- your report

## What to ask

- For each finding: is the way closed, and its neighbours? Does the test fail without the repair?
- Is anybody shown, offered or refused more or less than the finding asked? Did the repair touch a place the first reading passed?

## How it ends

As TBLK4S12b: `STATUS: DONE` with `Verdict: pass`, or `STATUS: BLOCKED` with `Verdict: fail` and what is still open. Then the track stops here and its session plans the next repair; nothing is merged meanwhile.
A fault `main` already had: number, area and severity only, the way to it in your last message as `PRIVATE FINDING`.

## Done when

- the report has, each at the first column: `Verdict: pass`, `Reviewed: <the 40 characters of git rev-parse HEAD>`, and one line per finding
- `git status --short` shows nothing but your report
