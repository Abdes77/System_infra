# For every step of track TIMPU

Read this with your brief. Where they differ, the brief wins; where spec or design differ from the code or from
`docs/design/part-40.md` section 15, `autobuild/CORRECTIONS.md` says what holds.

## What holds in every step

- **No document is read and no picture decoded in the server.** The reader is a port (`OutsideReader` in
  `packages/server/src/intake/document-reader.ts`, TIMPUS01b) that nothing fills before TIMPUS10; track TIMPUR builds
  what goes in, a machine outside the server. Production code takes **types only** of `@erp/intake-docs` (TIMPUS10's one
  file excepted) and never its process: nothing calls `processRunner`, `cutBands`, `wholeImage` or `cropPlace`. There is
  no fallback: a document waits as `reader_unavailable`. `node autobuild/steps/timpu-gate.mjs outside` proves it. Tests
  fill the port with the stand-in of `packages/server/test/intake/document-stand-in.ts`.
- **Every answer of the reader is untrusted**: names cut and cleaned by the server, the stated kind of an attachment
  ignored, `detail` dropped at the port (never stored, logged or shown), numbers and page numbers checked, `resume` kept
  for the same file only.
- **Marked text** (`maybeHidden`, `hidden_unsure`): no table, cell or title is made from it, and it is
  never sent; the person is told how much and on which page. `readPieces` gets all lines unchanged and the notices.
  `bodies_differ` is not marked text: one notice for a whole message, which marks no line; honest e-mails with a table get it
  too (`docs/DECISIONS.md`, TIMPU1S16). It forbids nothing: tables and lines stay, and the person is told. This wins over CORRECTIONS 6.
- **No text of a document and no file name** in a log line, an error, a metric, an audit row, an event, `cursor` or `progress`.
- `intake.documents` stays off in every plan and preset; tests grant it by override (`grantTenantFeature`).
- `packages/intake-docs/`, `adapters/model.ts`, `tools/checks/` and `egress-allow.json` are not this track's.
  `packages/server/src/intake/documents/` (TIMPU2; TIMPU3 changes it now) gets **one** added export, in TIMPUS04, and else
  nothing; `packages/jobs` gets one added field, in TIMPUS03a. New files go beside, as
  `packages/server/src/intake/document-<part>.ts`. Track TIMPS changes `collect.ts`, `store.ts` and `stage.ts` too:
  keep what you change there small.
- **Reuse first** (builder rule 14): the table "Reuse" in the report of TIMPUS01a names what exists.
- No screen (`autobuild/CORRECTIONS.md`, 13), so `tools/checks/blocks-first.mjs` (part of `check`) finds nothing of this track. No row in `autobuild/UI_DEFERRED.md`.
- No limit raised, no test loosened, skipped or given a retry. No model is asked for real; the stand-in answers.
- Builders and the reviewers of steps do not run on Fable. The reviews of tenant isolation, sign-in, permissions and money that
  `autobuild/FABLE_OWED.md` holds for this track are run on Fable, high, by the track session itself at the step boundary after
  TIMPUS08 and again after TIMPUS11, before the track is reported ready. Builders still write their owed lines ("The report").
- Stop only processes you started, by their id.
- **Read by name.** Of `docs/HOWTO.md`, `docs/design/part-40.md`, `part-40-documents.md`, `intake/store.ts` and
  `intake/stage.ts` read only what the brief names: find the heading or function with grep, then read that range.

## Your full run

The gate makes no long run itself (`autobuild/CHAIN_C.md` difference 8); it reads the files one run leaves. Which run a step has stands
in its check in `plan.json`, and the script takes it from there; nobody chooses it (orders 1263 and 1031):

- `verify <id>`: the whole `pnpm verify` (about 82 minutes here). TIMPUS05, 08, 10, 12, 13.
- `verify <id> packages`: **every** test of the packages in scope, in every vitest project (estimated 45 to 70 minutes). TIMPUS03b, 04, 06, 07, 09, 11.
  The script works the scope out: each package changed since the step began, all that depend on one by their package.json, and always `packages/server`;
  and the test files elsewhere (`packages/permissions`, `tools/*`, ...) that reach into these, or read a changed document, by a path. A change
  in a shared file outside of the packages (`vitest.config.ts`, lockfile, root `package.json`, `tools/verify*`, `tools/db`, `templates`, ...) makes it the
  whole run. Typecheck, lint and check are the step's own check `phases`. `timpu-gate.mjs scope <id>` prints what a run would take.
- TIMPUS09b has none.

A builder whose step has one:

1. finishes the code, runs the tests of "Done when" and `timpu-gate.mjs phases`, until they pass;
2. runs `node autobuild/steps/timpu-gate.mjs start <id>` as the last command that touches code or database. It comes back at
   once. The started command prunes the test database, makes the run and writes exit code, seconds, start, tenant
   counts and the copy of the report to `.tmp/timpu-verify-<id>.*` itself;
3. writes the report and ends. It does **not** wait, and says nothing of the result: that stands in the files.

When a run was red: a file of this track is repaired by its cause, by the builder of the next attempt. The log is
`.tmp/timpu-verify-<id>.log`.

A **reviewer** never makes this run nor a whole `pnpm verify`, and none of the gate's commands when no code is changed: the gate ran them
just before. The reviewer reads, and runs attacks of their own. One who repairs something runs the tests of what was touched and
ends; the session makes the run again.

## For the session

After **every** agent of a step has ended, builder or reviewer, and before `ab.mjs gate`, one background command:

    node autobuild/steps/timpu-gate.mjs wait <id>        (run_in_background: true, timeout: 7200000)

It ends when the run ended, or when its process is gone; it makes the run (again) when the code is no longer the one the last run
saw or the scope grew, so after a review with repairs or a merge of main; it ends at once when there is nothing to wait for. Then `node autobuild/ab.mjs gate --wait 540`
as ever, also after a red run: the gate then counts the attempt. Only this comes in between: `wait` names red test files that
the track did not touch. Then once `node autobuild/steps/timpu-gate.mjs again <id>` in the background (they alone, then one run
more; the first is kept in the files and shown), then `wait <id>` again.

- **After TIMPUS08, and again after TIMPUS11**, before the builder of the next step is started: run the owed reviews of this track (`autobuild/FABLE_OWED.md`, lines `| TIMPU |`; isolation, sign-in,
  permissions, money) yourself on Fable, high, by an agent that did not see the work. Findings are repaired with a test each.
  A gate that passes issues the next step at once. After TIMPUS08 let it: the repairs then belong to TIMPUS09 and its run covers them. After TIMPUS11 run `ab.mjs pause` before its last gate and commit the repairs before
  `resume`: TIMPUS12 protects `packages/jobs` and `intake/documents/`, and its run is whole. The track is not reported ready before both are done. The `owed` checks stay.
- **Before TIMPUS10:** TIMPUR has to be in main and merged. If the script of its image is neither `tools/reader-*` nor a file of `tools/build`
  with "reader" in its name and `outside` is red for it, that one path is added to `outside`; nothing else of it changes.
  If TIMPU3 is in main by then, a step that joins the picture pages (`document-extract.ts`, `document-confirm.ts`: the bytes of a picture
  piece, the drawing, `picturePages`, `setting_text`) is added after TIMPUS10 with `replan`. If it is not, TIMPU3 joins them
  itself (CORRECTIONS 10); the board gets that line.
- **Before TIMPUS11:** TIMPS has to be in main and merged. TIMPUS10 and TIMPUS11 do not depend on each other: when TIMPS comes first,
  TIMPUS10 moves behind TIMPUS12 in `plan.json`, then `replan`; its owed review is then run after it, before TIMPUS13.

## Speed

- `node autobuild/steps/timpu-gate.mjs phases` runs typecheck, lint and check side by side. Tests that share the
  database run one after another; do not start two vitest runs at once.
- Name test files with `node autobuild/steps/timpu-gate.mjs tests <file>...`: `pnpm test` says nothing of a file that is not there.
- A measuring script finishes in about a minute unless a reliable reading needs longer; then the report says why.
- Tests: set a workspace up once per file, few rows, scripted reader where the parser is not what is tested (a real
  reading starts a process and costs about a second). Long measures go into `*.slow.test.ts`.
- Test files that change something of the whole process undo it, and `tools/test/count-baseline.json` is written anew
  when the check asks for it (its message names the command).

## The report

`autobuild/reports/<id>.md`, line 1 `STATUS: DONE` (`autobuild/RULES.md`). Then what was built, the labels the brief asks
for, each at the start of a line, `Deploy:` (what a merge does to the hosted app, or `Deploy: nothing`) and `Not verified:`.

The line of `autobuild/FABLE_OWED.md` that `timpu-gate.mjs owed <id>` asks for, at the end of the file, for each step that changes
isolation or permissions and is reviewed on Opus:
`| TIMPU | <id> | independent review of isolation and permissions, done on Opus at high: <what changed> | <commit or range> |`
