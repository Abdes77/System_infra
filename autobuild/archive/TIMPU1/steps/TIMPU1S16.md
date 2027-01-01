# TIMPU1S16 · Text hidden by combined selectors, and three notices

## Outcome

`p.a{display:none}` or `.a .b{display:none}` no longer gives a text to the model that no person sees. Where a hiding rule cannot be resolved, the text it may meet is marked as possibly hidden, never given as ordinary text. An e-mail whose two bodies say different things
says so. Decided by the chain session on 24 December 2026; it corrects D8. No test or limit is loosened.

## Read

- docs/design/part-40-documents.md: D8, 10.1 (shapes, notices); packages/intake-docs/src/html-style.ts, html-tree.ts, html.ts, give.ts, email.ts, types.ts, process/protocol.ts; test/harden.test.ts, html.test.ts, email.test.ts
- autobuild/reports/TIMPU1S12.md, TIMPU1S12.review.md, and the lines `- TIMPU1S12` of the track's section of docs/DECISIONS.md

## Owns

- packages/intake-docs/src/** and test/** (cases; an existing case keeps its expectation unless the report names it with its reason), docs/DECISIONS.md, docs/design/part-40-documents.md (D8, the shapes and notices of 10.1), autobuild/FINDINGS.md (one line)

## Interfaces

**1. Selectors.** A rule of `<style>` that can hide (every property the package reads today) is resolved for: tag, class, id, `*`, attribute (`[a]`, `=`, `~=`, `^=`, `$=`, `*=`, `|=`, with `i`), several of them together, the descendant, `>`, `+` and `~`, and lists. Weight, order, `!important` and `@layer` rank as in a browser, since a combined rule can also show again what
another hides. A state nobody is in when a page opens (`:hover`, `:focus`, `:active`, `:checked` of a box not checked) meets nothing; a pseudo-element hides no text of the document.
Bound on the work: matching is limited by a counted number of comparisons for a document, chosen and written down; a page past it counts its remaining hiding rules as not resolved (2.), it never takes longer than the time of a page. Hostile case: 100,000 elements deep and wide with 1,000 descendant rules, measured.

**2. Not resolved.** A hiding rule with a selector outside of 1 (`:nth-child`, `:not`, `:has`, `:is`, what cannot be parsed, past the bound), or a hiding value this reader cannot work out (`var()` in a hiding property): the text it **may** meet, judged by the part of the selector that is understood and by everything where none is, is possibly hidden. Then:
  - the notice `hidden_unsure` (new code) with page and count;
  - every line with such text has `maybeHidden: true` (new, optional, absent otherwise), so model and person can see it; it is never given as ordinary text;
  - a found table with such text in a cell or header is not a table: its rows are lines with that mark and the notice `table_uncertain`, as everywhere: never a wrong cell in preference to a missed table. An attachment's name or subject cannot be met by CSS.
  Be exact enough that ordinary pages are not marked: a rule for one width of a screen, a print rule and a state stay as decided at TIMPU1S12. `var()` with a value set once on `:root` or `html` is worked out. The 60 made-up documents keep their expected files unchanged; a page of an ordinary newsletter (a case) gets no mark.

**2b. Only what is hidden for certain is left out** (chain session, 24 December 2026). Losing text a person can see is a fault too. Text that TIMPU1S12 leaves out although the reader cannot be sure is given in the way of 2 (marked lines, `hidden_unsure`): text without a stated colour on a black background, and every other such case, in HTML, Word and PDF:
go through the lines `- TIMPU1S12` of docs/DECISIONS.md ("left out although seen", "hides all the same") and list each in the report as certain or not. A case of harden.test.ts that expects such text to be left out now expects the mark; the report names each. In no case does it become ordinary text.
**A dense PDF page.** Measure 240,000 glyphs over 2,000 shapes, and 20,000 colours over 60,000 shapes, again after the work (5 s and 3.2 s before). When telling hidden text by drawing would pass a share of the page's time (chosen, written down, so that a machine half as fast still ends in time), the page is not `page_unread`: its text is given as marked lines with `hidden_unsure` and the `detail` `page too dense to check for hidden text`; no table comes from it. No limit is raised.

**3. An e-mail's two bodies.** When a message has a plain and an HTML body and their visible texts differ in more than layout, the notice `bodies_differ` (new code), without a word on which is true, and `detail` empty (no text of the document). "More than layout": white space, line ends, case, quote marks, list signs, table rulings, links written out beside their words, picture texts and a foot
such as "view in browser" do not count; a number, an amount, a name or a sentence that stands in one only does. Write the rule down with its measure; the made-up e-mails that are honest get no notice. Which body is read stays as it is (Q40.406).

**4. Other means a rule can see without drawing.** For HTML give a table in the report, one row each: colour equal to the background with both stated; font-size 0 and 1 px; off-screen position; opacity 0; `visibility: hidden`; clipped to nothing; the `hidden` attribute; `aria-hidden`. Columns: covered since which step, by which case, what this step adds. Text under `aria-hidden` is seen by a person, so it is
given as before; say so in D8. What needs the drawn page (a PDF font that draws other letters than its text says) stays a written limit for track TIMPU, named in the report.

**5. The shapes are shared.** `DocLine` and `DocNoticeCode` stand in the design and other tracks declare them word for word: change the block of the design and `types.ts` alike, only by adding; carry `maybeHidden` through the child's frames, `protocol.ts` (checked like the rest: true or absent), `resume` and the parent, and give the exact text of the change under `For the chain session:`.

**6. The documents.** D8 is corrected in place: what is resolved, what is marked, what stays a limit. FINDINGS gets one line (process point): in TIMPU1S12 the builder ended a process of its own with `pkill -f 'sleep 20'`, by name; other programs may run on the container; from now on only by process id. Checked at 04:20 UTC on 24 December 2026: the database runs since the container started, no verify was running at the time.

## Done when

- new `test/selectors.test.ts`: every form of 1 hides and shows again; the cases of 2, 3 and the bound; each hiding case failed before (say how many of them did on the code before this step)
- cases for 2b: each kind of unsure text marked in each format, and a dense page (made in the test, small enough for the time budget: the share can be given to the function under test) marked and not unread
- compare with the installed Chromium in `.tmp/` (no test, no new package): at least 500 random small pages of rules and elements of 1; a text the package gives as ordinary and Chromium does not show is a finding, repaired or named
- the report has `Selectors: <n> compared with a browser, <n> hidden given as ordinary`, `Attacks:` (what was tried beyond the brief, with results), `Open: <n> high, <n> medium, not counting design gaps`, `Design gaps:` (each by name), `KIMP31:`, `KIMP32 attacks:`, `KIMP32 damaged:`, `For the chain session:`, `Rule 14:`
- the commands of the gate note pass and the report has its lines

## Out of scope

- Drawing HTML; which body of an e-mail is true; how the model is told (TIMPU); screens.

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right; make the code satisfy them.
Change one only when the document itself, looked at, shows that the expected result is wrong: change its data or the script and run the script
again, never the expected file by hand, with the report line `Expected changed: <id>, <what>, <why>`. The reviewer checks each.

## Do not change

Everything outside the paths of "Owns". No repair makes a rule of the design weaker or takes a case away.

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- **One file the package ships starts a process**: `src/process/host.ts` (TIMPU1S14; the owner allowed it on 22 December 2026). No other file of `src`
  names `child_process`, a thread or a cluster, and nothing goes where a check does not look. Tests start the entry with
  `test/node-runner.ts`, which calls the shipped code. `tools/checks/**` stays as it is.
- `src` runs with plain `node` in the reading process: erasable TypeScript (no `enum`, `namespace`, parameter properties), `import type`,
  relative imports ending in `.ts`. It imports its own files and the packages of its `package.json`, never a workspace package;
  `packages/intake`, `packages/intake-files` and `packages/server/src/intake` belong to other tracks: never create, change or import them.
- Checks that bite: `egress-only` (no `fetch` call, `node:http(s)`, `node:net`, `node:module` in `src`); `no-crm-code` (deal, contact, company,
  companies are no identifier and no string in `src`); `no-eval` (the text of a call of eval stands in no file, tests and `.html`
  included: put such a fixture together from two strings).
- Bad input never throws out of a public function that returns a `DocResult`; `detail` and errors hold no text of the document.
- Every test file starts with `// @vitest-environment node` (`vitest.config.ts` stays as it is). No skip, only, todo or retry. A time limit
  of its own only for a test or hook that starts a reading process: `SPAWN_TIMEOUT` = 70_000, as docs/DECISIONS.md allows
  (`grep -n -A8 '^## Tests that start an entry' docs/DECISIONS.md`); it never hides a slow reader, whose limits of 10.1 stay. Never assert a wall-clock time in
  vitest: print it, the gate reads it. Fixtures of one test file go to one reading process (`readMany`), each read once.
- Time: all test files of the package together at most 100 s, hooks counted; what this step adds at most 4 s on a quick machine (85 to 97 s of the 100 s may be in use on a slow one: keep the cases small, one document for many of them). Never fewer cases to save time. Measured by the gate with one worker (`--maxWorkers=1`), a step that needs more repairs the cause (small fixtures built once a file, no document read again unless the brief asks for it, no sleeping); the number does not move and no case is dropped or moved out of the package.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S16: ...` at its end for each choice the brief left to you.
- Stop only processes you started, by process id, never by name (`pkill`, `killall`): other programs may run on this container.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S16
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S16
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S16          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

No full `pnpm verify` in this step, unless you change a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`. Then, last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S16.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S16.json    # only after "exit 0"

and the report line `Verify: exit 0 in <s> s`. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
The reviewer of this step **runs** the step's tests and tries to break them, tries attacks of its own that the builder did not list, follows each new or changed operation to all its callers, and lists in its report what it ran and what it read, with results. A review that ran nothing is no review.
