# What holds for every step of track TIMPSC

Read this file and your brief. Of `autobuild/SPEC.md` read only what the brief names. In paths: `S` is `packages/server/src`, `T` is `packages/server/test`, `A` is `apps/client/src`, `D` is `apps/client/src/views/settings/data-imports`.
"The gate" is `node autobuild/steps/timpsc-gate.mjs`. Where a brief and the spec differ, the brief holds: it was compared with the code of main 29de9b5eee.

## Facts that differ from the spec or are easy to miss

- `savePlan` (`S/intake/store.ts`) already has a member `open`: the whole list, given by the rules' job and by a turn of the model. What a person's save leaves open is another member, **`leavesOpen`**. In the contract the input of `plan.save` is called `open`.
- No file of the client imports a value from `@erp/api-contract` itself (it would bring the whole contract); types only. Constants come from a path of their own, as `@erp/api-contract/schedule` does. Ours is **`@erp/api-contract/intake-codes`** (S01).
- The server refuses a change of an import while **any** run is queued, running or paused, and when the import is closed or being removed. A closed one can be renamed and deleted, never opened again.
- `Badge` has the variant `signal`, kept for what an AI made. `LeaveGuard` (dialog, focus back, the browser's own question) exists.
- `@erp/intake` is allowed in the client by `.dependency-cruiser.cjs`; `@erp/intake-files` is not.
- `money.context` answers every member `defaultEntityId`, and per company `baseCurrency` and `timeZone`; it has **no country**, and `baseCurrency` is `USD` where no company is. So currency and zone are filled in only when `defaultEntityId` is not null, and country starts empty.
- The page of a file in `A/screens/` is its own late chunk; its search part is read with `useSearch({ strict: false })`. `A/router.tsx` needs no line for it.
- `pageAllowed` in `data-in-access.ts` always asks a grant; this page has none (every member).
- Slow tests (`*.slow.test.ts`) are only collected with `ERP_SLOW_TESTS=1`.
- `intake.core` stays off. No migration, no feature key, no package from outside, no frozen clause (`docs/contracts`, `**/test/contract/**`). If one seems needed: `STATUS: BLOCKED` and name it.

## Other tracks at work on the import

- TIMPC (set-up), TIMPS (preview, load), TIMPS2 (undo) and later TIMPSB (their screens) change some of the same files: `S/intake/store.ts`, `S/procedures/intake/{index,projects}.ts`, `S/assistant/rules/intake.ts`, `T/isolation-inputs/intake.ts`, `T/billing-stage/matrix.test.ts`, the contract's `intake/index.ts`.
  **Add lines; reorder and reformat nothing.** No existing member of `intake.*` changes its meaning.
- Never change what is TIMPC's alone (`S/intake/setup*.ts`, contract `intake/setup.ts`, `S/procedures/intake/setup.ts`, `S/intake-setup/**`) or TIMPS2's (`S/intake/undo.ts`, `S/jobs/intake-undo.ts`, contract and procedures `intake/undo.ts`). The gate's `untouched` looks.

## Lists that something new enters

- **A procedure**: feature `intake.core`, `effect`, its row in `S/assistant/rules/intake.ts` (class `never`), `T/isolation-inputs/intake.ts`, the read list of `T/billing-stage/matrix.test.ts` when it only reads. `docs/ARCHITECTURE.md` is S10's: say in your report what it has to write.
- **A text**: `packages/i18n/locales/en.json`, namespace `dataImports`, then `pnpm i18n:test-language`; never edit `ar-XB.json` by hand. **A code of the server**: its line in `refusals.ts`.

## Screens

- `autobuild/RULES.md` rules 16 and 17; `docs/REQUIREMENTS.md` section 23; the look of `autobuild/designs/vanyre/BRIEF.md` (boards 13, 21 v2, 25, 28).
- Every screen: loading, empty, error with "Try again", no permission; from 360 points wide; keyboard and screen reader; `start/end`; colours from tokens; both locales. Reuse `A/views/settings/parts/` (`PageFrame`, `PageStateView`, `problem.ts`, `return-focus.ts`, `FormDrawer`, `controls.ts`); the pattern is `A/views/settings/imports.tsx` with `imports/`.
- A screen that writes after a wait does so through `ownWork()` (`A/own-api.ts`): an answer for another user, or after the page changed hands, shows and keeps nothing.
- **Text of the customer's file is drawn as text**: never markup, never a link. It never goes into a log, an address or stored browser data; nor do an upload link or a hash. A refusal is our text by its code, an unknown code the general one, never the server's words.
- Only the frame's `useActiveRun` (S04) asks after a run; no step polls by itself.
- The two shared query keys are `['intake','project',id]` (`projects.get`) and `['intake','plan',id]` (`plan.get`). No step makes one of its own for the same answer.
- The page is late code: nothing of it, nor `FileDrop`, `StepNav`, `@erp/intake`, may reach the first load. A new dynamic part goes through `pageChunk` (`A/page-chunk.tsx`). No `URL.canParse`.
- **Pictures**: each step that draws a screen adds it to `e2e/pictures/timpsc.shots.ts` (wide, 360 points, mirrored) and runs `pnpm test:pictures timpsc`; builder and reviewer look at every picture beside its board, and the report says what was seen and corrected (`Pictures:`).
- Each screen step has the report line `NOT FROM BLOCKS: <screen>: <reason>, later TBLK12` with the reason of SPEC section 4; if a file `blocks-first-allow.json` is in the tree, its line there too.

## Words on the screen

Plain words of somebody who has a file, never those of the plan or the code: no "record type", "mapping", "option", "reference", "decimal sign", "parse", "propose", "run". The English texts say, and later steps keep to it:
- Steps: Files, Match, Check, Result. An import: open, closed, being deleted. A run: waiting, at work, paused, done, stopped by you, not finished.
- A run by its kind: reading the files, matching, checking, bringing in, taking back.
- How sure: sure, likely, please check, you chose this, left out by you, chosen by the AI.
- Questions, each with a value of the person's own column: "Is 03/04 the 3rd of April or the 4th of March?", "Is 1.234 one thousand two hundred and thirty-four, or a little more than one?", "1.234,50 or 1,234.50?", "Which currency are these amounts in?",
  "Which country are the numbers without a country code from?", "Which words mean yes, and which no?", "Which table does this column point to, and by which of its columns?", "Is "Won" one of your choices, or a new one?"
- What the AI chose has `Badge` `signal` **and** the word; colour alone never says it.

## A file that is not yours

Before you change a code file that is not in your list `Owns`, ask the gate: `owner <file>`.
- Yes: change it and name it with the reason on a line `Outside Owns: <file>, <reason>`.
- No: change nothing there. Finish the rest, then `STATUS: BLOCKED` with `Not mine: <file>` and the exact change needed. It can only say no in S09 and S10, which share a full run (board order 159): S09 leaves S10's files alone, S10 repairs S09's and no others.

## Tests

- Vitest beside the code, small workspaces, no fixed waits, an injected clock. Work is counted with `tools/test/work.ts`, never timed, except in KIMP62.
- A test file that changes something process-wide (mocks, environment, registries, globals) undoes it at its end; where it starts and ends with fresh modules, it carries the block "This file shares its worker" as `T/intake/collect-job.test.ts` does.
- Never drop, skip or weaken a test or a check, never raise a limit. `tools/test/count-baseline.json` is S10's.

## Running things

- `pg_ctlcluster 16 main start` first. Stop every server you started, by its own process id, and only those. Never `playwright install`. Never two vitest runs at once (one test database); typecheck, lint and check may run beside each other.
- **The full verify runs only through the gate, and only where your brief says so.** The builder writes the whole report first, then as last command `node autobuild/steps/timpsc-gate.mjs run-verify <id> --detach`, and ends: this is allowed after the report. Do not wait and change nothing after it. The tool prunes the test tenants, vacuums, runs, and writes `Verify: exit <code> in <s> s` and `Tenants:` into the report. Never write those lines by hand.
- The first check of every step with a full run is the gate's `wait <id>`: it ends when the run has ended, so no other check starts beside it. The session just runs `ab.mjs gate --wait 540` again while it says `running`.
- Every step from S01 to S08 has its own full run; S10 holds the one of S09 and S10. A reviewer starts one in one case only ("Reviews").
- A red run comes back as a new attempt with the failing tests: repair the cause, write the report, start the run again. "Chance" is said only after the log and the database's log were read.
- **K6 is read once.** A red one is explained, never measured again until it is green; after a repair the report says on a line `K6 again:` why there is a second reading.
- When the session merged main after S03: the first load of that main is the new base. On a clean checkout of it, `K6_STEP=TIMPSC-main pnpm kpi:k6 --gate`, and its row carried over.
- Before `pnpm kpi:k1` or `kpi:k2`: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`.

## Reports

Labels the gate looks for stand at the very start of a line (`Rule 14: …`, never `- Rule 14:`). Every report has `Rule 14:` (what was looked for and reused), `Deviations:` and `For S10:` (what the documents have to say); "none" is an answer.

## Reviews

- The reviewer did not see the work. It reads the change against the brief, plants the faults the brief names one at a time (each must turn a named test red), removes them, and writes what it planted, which test saw it, and what it could not check.
- **A reviewer never runs the full verify, but for the case of the next line.** This replaces line 4 of its prompt. After a change: the touched tests, the step's own tests, and `node tools/verify.mjs --only typecheck`, `lint`, `check`.
- **The case: it changed a code file that the step of the next full run may not change**, for if that run were red, nobody there could repair it. The next step's `protect` in `autobuild/plan.json` says which; of the files of the steps themselves it concerns:
  S02 `packages/server`, `packages/api-contract`, `packages/intake`; S03 `packages/ui`, `packages/runtime`; S04 `packages/server`; S05 `packages/i18n` and `e2e/pictures`; S06a its two tests and the lock file; S08 every code file that is not in S09's `Owns`.
  Then the reviewer does as a builder: the whole review report first, then as last command `node autobuild/steps/timpsc-gate.mjs run-verify <id> --detach`, and ends. The gate waits for it and judges it in the review; a red one comes back to the review of the same step: repair the cause, write `<id>.review.md` anew, start the run again.
  **Whoever reviews a step whose `autobuild/reports/<id>.verify.json` is red (`exit` not 0) starts the run too, also when nothing was changed**: after two red reviews their changes are taken out, but the red record stays, and without a new run the third review is thrown away as well.
- If the step has a full run and a code file was changed, `<id>.review.md` has two lines: `Changed after the full verify: <each file>` and `Rerun: <the commands and their result>`. The next full run covers them. After a run of the reviewer's own they are not needed.
- S09 has no full run of its own: its reviewer changes only files of S09's `Owns`, which S10 may repair, and names everything else with the exact change on the line `For S10:`.
- Every agent is Opus. A review that would be Fable's is Opus at high, with its line in `autobuild/FABLE_OWED.md`.
