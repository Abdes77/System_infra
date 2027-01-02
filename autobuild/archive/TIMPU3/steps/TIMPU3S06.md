# TIMPU3S06 · Independent review: the author of a hostile picture

## Outcome

You did not see this being built. You made the picture that a customer uploads, and you know this code. What you find is repaired with a case each. (all requirements)

## Read, in this order

- packages/server/src/intake/documents/: every picture*.ts, join.ts, visible.ts, extract.ts, estimate.ts, bundle.ts; packages/server/src/adapters/model-files.ts and `git diff 4117a99956 HEAD -- packages/server/src/adapters/model.ts` (4117a99956 is the commit of main this track started from)
- the hidden rule: autobuild/steps/TIMPU3S04.md, "The hidden rule"; docs/design/part-40-documents.md D8 (where D8 says that a picture is not bound by the mark, the ruling wins); docs/DECISIONS.md, the line `TIMPU3S04: The rule on hidden text in pictures` with its limit
- only afterwards the tests, and `grep -hE '^(- )?(Risk|Hidden|Ceiling|Source changed|Repaired|Held back|Work|Errors kept):' -A4 autobuild/reports/TIMPU3S0*.md`

## Owns

- packages/server/src/intake/documents/*.ts, packages/server/src/adapters/model.ts and model-files.ts, packages/server/test/intake/documents/pictures-attack.test.ts (new), new cases in packages/server/test/ai-eval/cases/intake-extract-pictures/; docs/DECISIONS.md; one line in autobuild/FABLE_OWED.md

## Do not change

- packages/intake-docs: a fault there goes into the report under `For TIMPUR:`. The existing tests and cases are the judge: a line that is truly wrong is corrected and named under `Tests corrected:`; your reviewer confirms or undoes it.

## The attacks to try

Each becomes a test (title `attack <n>:`), a case, or a line under `Probed:`.
1. **Bytes that travel.** The bytes of a picture, or its base64, in a log, an error of any kind (walk every property), a listener, the state, a result, a rejection nobody waits for; bytes still held after the run.
2. **The wrong picture.** Four turns side by side, two documents or two tenants read at the same time, a run ended in the middle of a drawing, a picture of an earlier run or turn: does each request hold the picture of its own piece? Can a picture of another caller be sent?
3. **Existing callers.** Does any request, error, count or listener of a caller without files differ from main? TIMPU3S01's review ran model-unchanged.test.ts against the old code. Run it again there (the command is in autobuild/steps/TIMPU3S01.md, "Do this first") **only if** this prints a file: `git diff --name-only $(git log -1 --format=%H --grep='^TIMPU3S01: ') HEAD -- packages/server/src/adapters packages/server/test/ai/model-unchanged.test.ts packages/server/test/ai/fixtures/model-unchanged.json`.
4. **Hidden text in a picture.** Every way to a turn with a picture whose answer did not say `none`: `hiddenText` missing, in other letters, an object with a `toString`, `none` at the look and `some` at the bands or strips, a value that changes between two reads of it, a picture drawn earlier in the run, an open piece of a held page in the state (`state.openPictures`; `state.open` holds text pieces only), a page listed twice, a `DocPage` that lies about its kind, a wave already chosen when a page is held. Is the person told of every held page, once, with the right reason, also when all are held and in a second run? Does any text, report or notice claim more than the rule knows (faint writing in a photo's own pixels)?
5. **More than rows.** An answer that is not about rows: huge or negative boxes, `NaN`, 10,000 columns, names out of `Object.prototype`, a name that closes `<tables>` in the next request, cells of direction and tag characters, our instructions as a value in other letters or cut in two.
6. **Without end, or beyond the limits.** A page that always answers "turn 90", `none` then tables, a look that never fits, a source that hangs, rejects or gives other strips than asked (fewer, more, overlapping, another page, turn or size), pictures of 3.75 MB: do turns, tokens, drawings, requests of the day and the size of the state stay in their limits, and is every paid turn counted?
7. **Going on.** A state of TIMPU2 without `pictures`, one from before a turn was found, one changed by hand (also `openPictures` without `pictures`, or for a page not planned), a document whose drawn height changes between runs.
8. **Wrong without a word.** Two different rows joined into one; a row lost at an edge of bands or halves; a heading carried where it does not belong; a value in the column beside it. What does the person see of it (`marksOf`, places, notices, `unread`)? If nothing tells them, write it under `For TIMPU:`.

A finding has its severity, the attack in one line, file and line, the repair and its test. Critical and high ones are repaired here; what is left stands under `Left open:`.

This track is none of the four kinds of work for which COORDINATION.md section 13 wants Fable, so nothing is owed. In autobuild/FABLE_OWED.md, at the end, one line: `- TIMPU3 TIMPU3S06: independent review of pictures in the model adapter and the reading (hidden text, bytes in logs, a wrong caller's picture): done on Opus, sufficient by the rule of 22 December 2026 — files: …`. The report's line is `Fable: done on Opus, sufficient by the rule of 22 December 2026`.

## Working on this machine

- **A session may be cut off.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests.
- `pg_ctlcluster 16 main start && pnpm db:setup` once before any test.
- **Slow commands finish sooner, without running less.** `pnpm typecheck`, `pnpm lint` and `pnpm check` at the same time take 77 s, in turn 142 s: one call, a log and an exit code each. Never two `vitest` runs at once, nor one beside a KPI, an evaluation or a full verify: they share one database. One `vitest` run beside **one** lane that does typecheck, lint and check in turn is fine; `pnpm verify` does the same. While you work, run only the files you touch. A script you write to check or measure something ends in about a minute, unless a reliable answer needs longer.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU3S06').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes up to 50 minutes and the gate does not run it:
  `mkdir -p .tmp; nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu3s06-verify.log 2>&1 & echo $! > .tmp/timpu3s06-verify.pid`
  and then **one** background command that waits (`run_in_background`, time limit 2 hours): `until tail -n 1 .tmp/timpu3s06-verify.log | grep -q "^exit " || ! kill -0 "$(cat .tmp/timpu3s06-verify.pid)" 2>/dev/null; do sleep 10; done; tail -n 1 .tmp/timpu3s06-verify.log`. If the last line is no `exit <code>`, the run was cut off: say so under `Verify notes:` and start it again. Change nothing meanwhile. Not again when that log ends with `exit 0` and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- **A test with a time limit that fails** is run once more alone: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The defaults are 5 s a test and 10 s a hook; no test of this track sets another.
- A line of an existing test that you change or remove is named under `Tests corrected:` with the path of its file and the reason; else the line reads `Tests corrected: none`.
- Under `autobuild/` write only `autobuild/reports/TIMPU3S06.md` and your one line in `autobuild/FABLE_OWED.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 5 MB: never open it whole), under `## Final build, track TIMPU3` (add the heading if it is not the last one), one line each, starting `- TIMPU3S06:`.
- No live model call, no key, no server started, nothing pushed, no commit.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.
- Reviewer: you are the second pair of eyes on an attack, not a proof-reader. Try three attacks that are not in the report.

## Done when

- every check of this step passes, and `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- pictures-attack.test.ts has at least 24 tests, each number at least twice
- the report has `Verdict:`, `Findings:` ("none" if none), `Probed:`, `Tests corrected:`, `Left open:`, `For TIMPU:`, `For TIMPUR:` and `Fable:`

## Out of scope

- New abilities; the reader's own process (track TIMPUR).
