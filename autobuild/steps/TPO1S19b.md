# TPO1S19b · Second look at the last reviewer's changes

## Outcome

What the last reviewer changed in code for credentials, isolation or money has been read by somebody else.

## Read

- autobuild/reports/TPO1S19.review.md; the commit `TPO1S19: review` and only its diff
- autobuild/SPEC.md, "Rules that hold for every step"

## Owns

- Repairs of what that diff broke, each with a test; the report

## Do not change

- Anything the diff does not touch.

## What to do

1. `git log --oneline --grep '^TPO1S19'` names the commits. When the review changed no code, say so and stop: the report is then one paragraph.
2. Read the diff: does each change do what its finding says, and nothing else? Is there a test that fails without it? Does it weaken a check, a limit or a test?
3. Run the tests of the files it touched, and the list under "Done when".
4. The report has the line `Verdict:` with one of: nothing changed, changes are right, repaired here (with what), blocked (with why).

No full `pnpm verify` here: the acceptance step after this one runs it.

## Done when

- the report has its `Verdict:` line
- the suites of the sender, the module and the sign-in pass

## Out of scope

- A second review of the whole track.
