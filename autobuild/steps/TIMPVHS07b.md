# TIMPVHS07b · Repairs from the independent review

## Outcome

Each finding of the independent review of isolation and sign-in is proved and repaired, or refuted with evidence. The reviewer then reads the repairs and closes.

## Read

- autobuild/reviews/TIMPVH-fable-review.md, all of it. **If it is missing or has no line `Reviewed commit:`, stop at once with `STATUS: BLOCKED`**; do not review
  yourself in its place
- autobuild/reviews/TIMPVHS07b-first-try.md: the first try. Its work on F2 and F3 is in `autobuild/failed/TIMPVHS07b.patch`: read it, apply it with `git apply` (leave out what is of F1, if anything), and answer for it as your own
- autobuild/reports/TIMPVHS07.md (a finding may be repaired already); autobuild/SPEC.md, "Changes to the design"
- the files each finding names, whole; packages/server/test/connectors/account-cases.ts

## Owns

- the files S02 to S06 own, for these repairs only; the new test files of those steps and `account-cases.ts`, for added cases
- docs/DECISIONS.md: `- TIMPVHS07b: ...` (at the end of the TIMPVH section, not of the file); autobuild/reports/TIMPVHS07b.md

## Do not change

The review file and its brief, every test that is in `main`, the fixtures of S01, contracts, migrations, `packages/egress`, `packages/db`, advertising. A finding whose
repair needs one of these is `STATUS: BLOCKED` with the evidence.

## Interfaces

For each heading `### F<n> ...` of the review, in its order:

1. Write the test that shows the fault and run it: it must **fail** on the code as it is. Keep its words. Use the fixtures of `account-support.ts` (S03's and S04a's briefs name them).
2. Repair the cause, once, where every caller passes; run the test again.
3. If the test does not fail, the finding is refuted: the test stays when it guards something no other does, and the reason is written down. Never call one refuted
   because a repair is large. One that S07 already repaired is `repaired`, with S07's test and commit.

The report has one line per finding, from the start of the line: `Finding F1: repaired · <test> · before: <the failure's words>` or
`Finding F1: refuted · <test> · <why>`. `accepted` is only for a finding of weight `should` that a ruling below accepts. New cases go on in the numbering of `account-cases.ts`. With no finding (`Findings: none` in the review) the report says so and
nothing else changes.

After this step closes, the same reviewer reads the difference since its reviewed commit (S07 included) and writes the last lines of its file. That is not your work.

**Rulings for the three findings** (no `must` among them; the proof still comes first):

- **F1 is accepted and stays open; do not build the review's repair.** The first builder proved it and proved that its repair cannot be had here (autobuild/reviews/TIMPVHS07b-first-try.md): 37 tests of `oauth-golden.test.ts`, a test of `main`, finish a state without the
  second box and expect `ok`, and no code can tell such a state from a stripped one. That test is not changed to let our repair pass. What is left open: a connection removed and made again under its id with another fixed-host connector while a sign-in of the old code is open (ten minutes after a
  deploy), or a writer of `platform.oauth_states`; one tenant, as before the change. Never for account hosts.
  **Build only the part that no test of `main` holds:** a second box that is there but names no connection (no `connectionId`) is refused for every connector; no deployed code ever wrote one. O04's two cases for it (`the connector alone`, `a box that names no connection`) then expect `oauth_state_invalid` for fixed hosts too. Case
  `none` stays `ok` for fixed hosts. The report line is `Finding F1: accepted · oauth-golden.test.ts · <why, and what is left open>`; a `- TIMPVHS07b:` line says the same, and how it is ended later: `withState` of that test seals the second box, or a platform migration lets `oauth_state_take` answer `created_at`, once no state of the old code can be open.
- F2: with `platformSecrets` every entry of `hosts.fixed` is a full name (`isExactHost`); a case in V03. Connectors without `platformSecrets` keep their wildcards.
- F3: S07's repair; look that a value ending in `%` and one ending in `&` are both refused, and name the test.

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, only if you changed a file under `packages/*/src`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It took 47 minutes in S02 and S03: set the command's own time limit well above that, and wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS07b.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS07b.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the track's seven test files: the command in the briefs of S02 to S06, with your files.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- every finding of the review has its line; each repaired one has a test that failed before; the check of the report takes `accepted` for a `should` since the ruling on F1, and a `- TIMPVHS07b:` line names that change of the check
- all 67 cases and the added ones pass, no test skipped, every test of `main` unchanged
- the change holds only files of this track
- a `- TIMPVHS07b:` line per repair, or that there was none
- the three phases; one full verify if product code changed

## Review

Opus at high, by an agent that did not see the work: it takes out each repair and sees its test fail, and reads each refusal against the code.

## Out of scope

Findings of your own beyond the review (write them in the report as `Seen:`), new features, documents.
