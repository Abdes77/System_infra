# TPO1S19b · Second look at the last reviewer's changes

## Outcome

What the last reviewer changed in code for credentials, isolation or money has been read by somebody else. This step reads and changes nothing.

## Read

- autobuild/reports/TPO1S18.review.md; the commit `TPO1S18: review` and only its diff
- autobuild/SPEC.md, "Rules that hold for every step"

## Owns

- The report alone

## Do not change

- Anything. A wrong change is `STATUS: BLOCKED`, with file, line and what is wrong; the track session decides who repairs it.

## What to do

1. `git log --oneline --grep '^TPO1S18'` names the commits. When the review changed no code, say so and stop: the report is then one paragraph.
2. Read the diff: does each change do what its finding says, and nothing else? Is there a test that fails without it? Does it weaken a check, a limit or a test?
3. Run the tests of the files it touched. A new script of your own goes into the scratch folder, not into the repository.
4. The report has the line `Verdict:` with one of: nothing changed, changes are right, blocked (with why). It also has the four lines `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`, each with its text or `none`.

No full `pnpm verify` here: the gate of the next step runs it.

## Done when

- the report has its `Verdict:` line
- `git status` shows no change but the report

## Out of scope

- A second review of the whole track.
