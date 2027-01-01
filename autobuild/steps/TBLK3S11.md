# TBLK3S11 · Everything together, in a real browser

## Outcome

A page of the gallery runs real operations through the real app: asked, questioned, refused, done, on a wide screen and on a phone. The pieces of the track fit; what does not is repaired. docs/ARCHITECTURE.md says what is built.

## Read

- autobuild/SPEC.md, whole; docs/design/part-60.md sections 5, 9 and 10
- e2e/README.md; e2e/blocks-actions.spec.ts and e2e/fixtures/gallery/{actions.json,README.md} as patterns; e2e/a11y/{calendar.spec.ts,scan.ts}; e2e/helpers.ts; tools/seed/gallery.mjs lines 1 to 46 with gallery.test.ts; e2e/fixtures/gallery/README.md names the pages main has
- docs/ARCHITECTURE.md "Blocks first: the check and the names (track TBLK1)", with its parts 3 and 4, which were written before anything gave `modules` (the views are described by TBLK2, which has steps left)

## Owns

- e2e/fixtures/gallery/operations.json, e2e/blocks-operations.spec.ts, e2e/a11y/operations.spec.ts (new); tools/seed/gallery.mjs (`blocks.general` in `GALLERY_FEATURES`) with gallery.test.ts; the line on the gallery in e2e/README.md
- docs/ARCHITECTURE.md: a new section `## Blocks first: the action that runs an operation (track TBLK3)` right after the one of TBLK1, whose table "Still missing" loses the row of TBLK3 (that of TBLK2 is its own); docs/DECISIONS.md
- every file of the track, to repair a seam

## Interfaces

**The page** is made of blocks that exist, `text` and `button`, and nothing else (blocks first, rung (a)): a button "Invite somebody" on `members.invite` with the role `$id:x_member` fixed by `value` and `ask: ["email"]`; a button labelled "Open" on `members.remove` with `userId` from the page parameter `user`; a button on an operation nobody knows. Node ids from `newId()`; an id of the seed as `$id:<key>` (the role of members has the key `x_member`; a key nobody has stops the seed).

**The suite**, five cases, on the gallery:
Their titles begin with the word in italics; the gate looks for all five and for the scan.
- *ask*: the form asks for the address; the question then says what is sent, to whom and with which role; the invitation exists (`members.list` through `call`)
- *confirm*: "Open" on a real member: the question names the member and the removal; no is no: nothing was called and the member is there. The unknown operation draws no button; `member@gallery.test`, who may not manage members, sees none of the three
- *refuse*: the address of somebody who is a member already: the refusal stands at the field, the address too
- *secret*: no operation of today has this result, so the test answers the request for the catalogue file and the one procedure in the browser (`page.route`), with an entry of its own: the value is shown once, *Copy* copies it, after closing it is nowhere on the page
- *phone*: 390 by 844: form and question fill the screen, nothing scrolls sideways, keyboard alone from the button and back to it
Every invitation a test makes is revoked after it; no seeded member is changed. No sleep, no retry, no skip.
**Accessibility**: `scanBoth` over the open form with a refusal and over the question.

**Time.** The two files together take at most 25 seconds (design section 9; the browser suite is near its limit): `bash autobuild/steps/tblk3.sh browser` runs them, adds up the cases and refuses more. Sign in once and share it; what a component test proves already is not repeated here.

**The combined diff** (`git diff origin/main...HEAD -- packages apps tools e2e docs/contracts`), read as one: two names for one thing, a helper written twice, a text said in two ways, a member nobody reads, a default that differs from its `DECISIONS` line.

**From the reviews of S03 and S04:** a key answers the question only 500 ms after everything in it can be read, so a case that confirms by keyboard waits for that. Nobody has seen the question in a real browser yet: look at it there, on a phone's width too, in both directions of writing. See what the browser's Back does while the form or the question stands.

## Done when

- `tblk3.sh browser` exits 0; `pnpm test:e2e e2e/blocks-actions.spec.ts e2e/modal.spec.ts e2e/builder-page.spec.ts` exits 0
- `pnpm test:a11y` exits 0, whole (about eight minutes, through `tblk3.sh run a11y 'pnpm test:a11y'`)
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0
- docs/ARCHITECTURE.md has the section: the action, the nine steps, where names, rights and `ours` come from, `eventsOf` and `can`, what each result does, what is still missing and which track brings it
- the report has `Seam:` (what did not fit and is repaired), `Browser seconds:`, `Shell:` and `Plan changes needed:` (for TBLK3S12 and S13, or "none")
- `tblk3.sh static`, `tests` and `shell` exit 0; `tblk3.sh late` says what a repair of yours sends to Fable (a file you name in a `FABLE:` line is held by its fingerprint too)

**Existing code first** (builder rule 14): `scanBoth`, `call`, `signIn` and `unique` of `e2e/`; no search. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/config packages/api-contract packages/module-registry packages/api-contract-admin packages/print packages/i18n packages/ui packages/blocks packages/blocks-staff packages/runtime packages/builder packages/site apps/admin apps/client apps/portal apps/workspace packages/formula/test/messages.test.ts tools/bundle tools/modules tools/seed tools/checks`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load.
**First load** (after the merge of main a41261b5da): main 327.81 kB, this branch 329.40 kB, limit 329.81 kB. 0.41 kB is left for all steps together, so code and texts of this step go into chunks that are loaded when they are used. The limit is never raised; what does not fit makes room in what the track itself added.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** **This step carries the whole run of TBLK3S10 and S11, which is the one of the acceptance too**: after the review, and after the reading on Fable when `tblk3.sh late` asks for one, the orchestrator gives `tblk3.sh publish TBLK3S11`, waits with `tblk3.sh await TBLK3S11` and only then gives the gate, which asks for it.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work. Do the browser cases prove what their names say, or would they pass with the question gone (try it)? Read the new section of docs/ARCHITECTURE.md against the code. A repair that touches whether, how or for whom an operation runs is a matter of permissions: write the line `FABLE: <file>: <what>` into your report. `tblk3.sh late` compares the files that decide it by itself as well, and neither the whole run nor the gate goes on before that change was read on Fable. Changes of an earlier try of this review may be committed already: read `git log -p <the commit under review>..HEAD -- packages apps tools e2e docs` too.
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- New features; the recipe and the other documents (TBLK3S13); measuring the KPIs (TBLK3S12).
