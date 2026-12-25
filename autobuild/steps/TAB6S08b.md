# TAB6S08b · Documents: how texts are tested, and how to make another mail testable

## Outcome

A builder who needs to make another mail testable, and a staff member's helper who has to say why a company got other words, find it in the documents. Figures are those of TAB6S08a.

## Read

- autobuild/steps/TAB6-common.md; of autobuild/reports/TAB6S*.md the lines `Settled details:`, `For TAB4:`, `Not verified:`, `Deploy:`, `KTB13:`, `KB3:`, `K1:`, `K2:`, `K4:`, `Found:` (with grep)
- packages/server/src/experiments/kinds/{text.ts,text-rules.ts}, packages/server/src/jobs/billing-notice.ts (`wordsFor` and its call)
- in docs/ARCHITECTURE.md the newest section "Tests of everything …" and in docs/HOWTO.md "Make a thing testable" (length and form); docs/README.md

## Owns

- added sections and lines only: docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md, docs/HUMAN_TODO.md, docs/RUNBOOK.md when a line is needed

## Do not change

- packages/**, apps/**, tools/**, e2e/**, docs/contracts/**, docs/REQUIREMENTS.md, autobuild/UI_DEFERRED.md (builder rule 16: "no new row goes into" it; the screen is built)

## What to write

- **docs/ARCHITECTURE.md**, `## Tests of everything: the texts the platform sends (track TAB6)`: groups, content and `ref`, the two tables and the function, who reads what in which process, the way of a notice from the event to the mail, what is sent when something fails (the words in use, else the built-in ones), applying and taking back, the baselines. At most 70 lines; names of files instead of code.
- **docs/HOWTO.md**, `## Make a mail testable`: which mails may never be (Q43.601, quoted: "codes to sign in, security notices, notices of staff access, closing notices, terms, and the sentence that says why somebody gets the mail"); the steps: the group in `TEXT_GROUPS`, `words` through the mail's component, asking once per run before the first mail, `sameKeyMeansSent` only when the key names the notice and the reader, the line in tools/checks/experiments-imports.mjs, golden mails first, the stories to copy, which tests roll back and which go into `ALONE_FILES`, the goals when revenue is not what the mail is for; a company as the unit: the limit at `measureRevenue`, why the goal's days are short, and that a deleted company still counts; the commands that prove it. Every name in it exists: try each command.
  And: **Stop the open test of a group before a deployment that changes one of its built-in words.** Nothing stops it for you: the test runs on with old and new words mixed on both sides, and its winner can then not be put into use (`changed_since`).
- **docs/BUILD_REPORT.md**, `## Final build, track TAB6`: each KPI with target, reading, verdict; what is not verified; what changes for people using the app ("Nothing until a test starts; then some companies get other words in two kinds of mail").
- **docs/DECISIONS.md**, in the track's section: what the reports settled and is not there yet, one line each.
- **docs/HUMAN_TODO.md**: one line only if something is left for the owner. A default to look over is written as such: no word is forbidden until staff save a list (`text_words_never`).

Plain words, short sentences, no line that repeats another document.

## Done when

- `grep -q '^## Tests of everything: the texts the platform sends (track TAB6)' docs/ARCHITECTURE.md`, `grep -q '^## Make a mail testable' docs/HOWTO.md`, `grep -q '^## Final build, track TAB6' docs/BUILD_REPORT.md` succeed
- `git diff origin/main...HEAD --numstat -- docs/HOWTO.md docs/ARCHITECTURE.md` shows added lines only from this step
- nothing outside docs/ and autobuild/ changed in this step
- every figure equals the last reading in autobuild/kpi.json; every file, function and command named exists
- `node autobuild/steps/tab6-checks.mjs phases` and `pnpm test tools/checks` exit 0; no full verify is needed, because no code changes

## Out of scope

- The archive, the pull request, tracks.json (the track session).
