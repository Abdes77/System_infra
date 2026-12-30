# TPO10S15a: Documents and acceptance

**TPO10S15 did this work, and it is in the tree and committed.** Only the check `docs` could not pass, for it counted what a merge of main had brought; the check is repaired (`docs/DECISIONS.md`, "TPO10 (keeper)"). So here:

- Take the documents as they are, and the text of `autobuild/reports/TPO10S15.md` for your report, without its finding for the keeper. Compare ten statements of the new sections of `docs/ARCHITECTURE.md` and `docs/HOWTO.md`, of your choice, with the code; repair what is wrong, by added lines or in lines of this track alone.
- Main 4117a9995 was merged after TPO10S15 (`92c7814aa`; only documents and `autobuild/kpi.json` were in conflict, both sides kept, no file of this track's code changed). Look also whether the merge left this track's sections whole and in the right place, and whether `packages/server/src/posts/wires.ts` exists now (item 5 below).
- **The session runs the full `pnpm verify`**, detached, in a worktree of the merge commit, while you work, and writes the line `Verify: exit <n>` into your report itself (rule of `autobuild/COORDINATION.md`: no agent waits for a full verify). So start **no** `pnpm verify`, no `tools/verify.mjs`, no `pnpm test`, no `tools/db/*` and no mode `step`, `kpi` or `live` of the checks: they share the CPUs and the test database with that run. The gate runs them all after it. You run `node autobuild/steps/tpo10-checks.mjs docs`, `node tools/checks/kpi-log.mjs TPO10-K1`, and reading and `grep`. Leave the place `Verify: pending` in the report. Change documents and your report only; if code must change, say so under `Finding for the keeper:` and end with `STATUS: BLOCKED`.
- Write the report as if for a reader who never saw TPO10S15's: whole, with its table and all its `For ...` lines, no account names, no session ids.
- What follows is the brief as TPO10S15 had it. Where it says otherwise, the lines above hold.

## Gate

`node autobuild/steps/tpo10-checks.mjs docs`, `… kpi`, `… step TPO10S14b`, `node tools/db/ensure.mjs && node autobuild/steps/tpo10-checks.mjs live`, `node tools/checks/kpi-log.mjs TPO10-K1`, `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and the report line `Verify: exit 0`.

**You run the full `pnpm verify`, last, to its end, as `TPO10-COMMON.md` section 4 shows.** Only `Verify: exit 0` counts here, not the second form. A test outside the track that is red and passes alone allows the one repeat of section 4; still red after it: `STATUS: BLOCKED`, with both runs. After the run change no file but your report.

## Outcome

Whoever uses, changes or connects the wire finds how it works, written from the code as it is; the track is proven as a whole and its reading is recorded.

## Read

Long documents never whole: `grep -n` for the heading, then `sed -n`.

- `autobuild/steps/TPO10-COMMON.md`; `autobuild/SPEC.md`; `packages/posts-wire-meta/src/**`; the head comment of `tools/posts/live-meta.mjs`
- `ls autobuild/reports/TPO10S*.md | grep -v review | xargs grep -nE -A 6 '^(Deviations|Skipped|Finding|Not verified)'`; `grep -nE 'For TPO(1|2|6|7|9)\b' autobuild/reports/TPO10S*.md`, **the reviews too** (that of TPO10S04 has one for TPO1), each read to its end; `git log --format='%h %s' --grep=TPO10S`
- `docs/ARCHITECTURE.md`: `grep -n 'ads-wire-meta'` (the row, the import line), `## Wire: Meta (track TADF)` for the form, and what `grep -n 'track TPO9'` finds; `docs/HOWTO.md`: `## Move the Meta wire to a new API version`; the last section of `docs/BUILD_REPORT.md`; `docs/HUMAN_TODO.md`: `grep -n '12.TPO-8'`; the last 5 lines of `docs/KPI_LOG.md`

## Owns

`docs/{ARCHITECTURE,HOWTO,BUILD_REPORT,HUMAN_TODO,KPI_LOG,DECISIONS}.md`, **added lines only**; `autobuild/kpi.json` (written by the command alone); only if `packages/server/src/posts/wires.ts` exists: that file, `packages/server/package.json`, `.dependency-cruiser.cjs` (one entry), `pnpm-lock.yaml`. A fault of this package is repaired there with its test and named in the report.

## Do not change

- The paths under `protect` of this step.

## What is done, in this order

1. `docs/ARCHITECTURE.md`: a row of `packages/posts-wire-meta` in the table of section 1 (pure; no app or package imports it yet); `posts-wire-meta -> posts` in the import list; a section `## Posts on channels: the wire for Facebook and Instagram (track TPO10)`: the two wires and their files; what each form of a post asks of Meta, call by call; which first step nobody sees and how a look asks for it; the classes of an error and why `later` and `not_found` are so few; `accountOf` and the requests where the token alone is the guard; what the caller must do himself (do the second step again only after `not_public` at two looks 5 minutes apart; begin anew only after `draft_gone`, or `not_found` while preparing, only so many times, and after a sending whose end is not known at Instagram only when the list was read once more without a fit (a Reel at Facebook that was never sent also after its fifth wait); look after `already_public`; take a wait of a Reel once a sending has begun as "not yet", and after the fifth look for it instead of beginning anew; use an id only when it is stored for this channel; ask `accountOf` before a placeholder is filled; sign and seal addresses, serve files so that Meta may fetch them, hand `sent` to `errorOf`, ask `comments.one`, use the Facebook wire for an Instagram account's webhook fields, look again after `duplicate`, take an error in answer to a look for no word about the post, read on past the first old comment at Facebook, stop after 100 pages of a list, take at Facebook only `ours: true` for found, look once more before a person's *send it again*); how recorded answers work.
2. `docs/HOWTO.md`: `## Move the posting wire of Meta to a new API version`: changelog, research page, constant, recorded files first, code, `pnpm test packages/posts-wire-meta`, the live check; and how one fact is corrected after the live check: research page, recorded file, code, the rule file of `@erp/posts` where it has the number. Name no command under `autobuild/steps/`: it is archived.
3. `docs/HUMAN_TODO.md`, under 12.TPO-8, one added line: `node tools/posts/live-meta.mjs --yes`, its variables by name and where each is found, what must be true before, that it posts on the Page and deletes again; and that the 18 questions marked `(by hand)` in `docs/research/posting-meta.md` are answered beside it, four of them with a person's token.
4. `node autobuild/steps/tpo10-checks.mjs kpi --record`; the row at the end of `docs/KPI_LOG.md`: `| <day> | TPO10S15 | TPO10-K1 | 38 of 38 (100 %) | target met; packages/posts-wire-meta/test/recorded.test.ts; Meta was not called |`.
5. **The line in `posts/wires.ts`.** That file is `packages/server/src/posts/wires.ts` and belongs to track TPO1. Design section 12: "a wire is entered in `posts/wires.ts` with one line by whichever of the two merges second". If it is there: enter `facebook` and `instagram` in its form, `@erp/posts-wire-meta` in the package's dependencies, `T('posts-wire-meta')` for `packages/server` in `.dependency-cruiser.cjs`, `pnpm install`, its tests. If not, make nothing: the report says `Wires: handed to TPO1`, with the line to write and these places.
6. `docs/BUILD_REPORT.md`: `## Final build, track TPO10` in the form of the last track (what was added, steps, commands, the KPI, what is not verified, `Deploy: nothing`; for the KPI name `pnpm test packages/posts-wire-meta/test/recorded.test.ts`, which prints the count, and no command under `autobuild/steps/`: it is archived at the closing). `docs/DECISIONS.md`: the defaults of spec and briefs are all there; add what is missing, no line twice; among them the difference to design section 6 for TPO2 (a Reel's unseen first step is the unfinished upload, no `DRAFT`).
7. `git diff --name-status origin/main...HEAD` and the working tree: only what the spec owns, documents, the shared lists, what was merged from TPO9, and `autobuild/`; nothing of another track is deleted. The report lists the rest, or `none`.

## Done when

- The gate's commands exit 0, and the full `pnpm verify` ended with exit 0, with its line.
- Every name of a file, function, command or variable in the new text exists (`grep` each; the report says so).
- The report has a table, one row for each of Q58.1001 to Q58.1010 (`docs` reads it): the requirement, the test file that proves it with its path from the root and the name of the test, the command that ran it, what only the live check can prove (Q58.1003: departed from `DRAFT`, see the spec; Q58.1008: a Reel at Facebook has neither people reached nor clicks, see TPO10S11's line in `docs/DECISIONS.md`).
- The report has the lines `Deploy: nothing`, `Wires:`, `Not verified:` (Meta was never called), `For TPO1:`, `For TPO2:`, `For TPO6:`, `For TPO7:`, `For TPO9:`, each with what that track must know, gathered from the reports.

## Out of scope

New code but item 5; `docs/design/**`, `docs/REQUIREMENTS.md`, `docs/plan/**`, `docs/README.md`; `pnpm test:e2e`, the merge of `main` and the pull request (the session, at the closing, which runs the full verify again).

## Review

As `TPO10-COMMON.md` section 5, items 1 to 3 on five requirements of your choice: does the named test really prove the sentence of the spec? Then compare each statement of the new sections with the code, and look for a sentence from which another track would build something wrong. The report lists what you ran and which statements you compared with which file. No full `pnpm verify`; if you change code, say so in the report: the closing runs it again.
