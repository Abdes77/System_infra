# TIMPU2S08 · Harden: what the reviews left

## Outcome

Every point the reviews left open has an answer, and the evaluation has been run again on the documents package as it is now. (Q40.430 to Q40.439)

## Read

- autobuild/reports/TIMPU2S07.md and TIMPU2S07.review.md whole; `grep -hE '^(- )?(Left for|Deviations|Case findings|Tests corrected|Risk|Verify notes):' -A6 autobuild/reports/TIMPU2S0*.md`
- the files of packages/server/src/intake/documents that those lines name

## Owns

- packages/server/src/intake/documents/*.ts, packages/server/test/intake/documents/harden.test.ts (new), packages/server/test/ai-eval/intake-extract-run.ts and intake-extract-sizes.ts, new cases in cases/intake-extract/, tools/kpi/intake-extract.mjs with its test; docs/DECISIONS.md

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.
- **The judge** (the cases, case.ts, intake-extract-case.ts, intake-extract-checks.ts, the existing tests) is not changed to get a pass. If a line of it is truly wrong against this brief, the design's rule or the document itself, correct that line and name file, old and new line and the reason, all on lines that start with `Tests corrected:` in your report. Your reviewer confirms each one or undoes it. New cases and tests go into new files or are added.

## Interfaces

- Known gap of the lookup (review of TIMPU2S03): the sign rule covers only a digit at the edge, so `$5` is accepted from `-$5` (also `€ 5` from `-€ 5`, `kr 5` from `-kr 5`, and an opening bracket used as a minus). A sign that stands before the currency sign or code of the value and that the value lacks refuses the match. Repair it in answer.ts with a `left:` test for each example, unless TIMPU2S07 already did; no expected value of the 24 `text` documents may be lost.
- Known gap of the reading (review of TIMPU2S04): the provider answers an account without credit with a 400 `invalid_request_error` whose message says that the credit balance is too low. Today a 400 is a failure of the piece (design 10.2, which stays the rule for a request refused as bad), so every piece would be halved to `unread` and the reading would end as finished. A refusal that concerns the account and not the request (billing or credit named by the error's type or message; status 401, 402, 403) must end the run the way an unavailable provider does, with no piece's `tries` raised, nothing marked unread and nothing counted. Look at how the adapter hands these errors on and what extract.ts does with 401, 402 and 403 today; decide by code and message pattern inside extract.ts, never log or keep the message. A `left:` test for each status, one for the 400 with the credit message, and one for an ordinary 400 that stays a failed piece. The wording of the message is not verified against the live provider: say so in the report.
- Every line under `Left for TIMPU2S08:` gets an answer in the report: repaired, with a test titled `left:` in harden.test.ts, or not, with the reason. If one needs judgment about turns side by side that the review did not settle, do not guess: list it under `Left open:` with what you saw.
- **The documents again.** packages/intake-docs may have been merged anew since the evaluation was written (its steps S10 to S12 repair readers, so lines may have moved). Run the evaluation on what is there now: the ceiling per half beside TIMPU2S06's, each difference with its cause. A new loss that is ours is repaired; one of the reader goes under `For TIMPU1:`. If its entry `./process` with `processRunner` is there, say under `For TIMPU:` that the caller reads documents with it; the tests here stay on read-many.ts.
- **Small and plain**: no unused export, no second copy of a helper the server has, each file's header says what it is for; nothing in these files names an object of the CRM template.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S08').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s08-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s08-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S08.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S08:`.
- **A test with a time limit that fails** is run once more alone, with nothing else running: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- all tests under packages/server/test/intake pass, with one `left:` test for each point repaired
- `pnpm test packages/server/test/ai-eval tools/kpi/test/intake-extract.test.ts` passes and `node tools/kpi/intake-extract.mjs --print --gate` exits 0
- the report has `Settled:` (each open line and its answer; "nothing was left" if so), `Tests corrected:` ("none" if none), `Ceiling:` and `Left open:`

## Out of scope

- New abilities, another model or effort, the documents (TIMPU2S09), the two edits in the packages (TIMPU2S08B).
