# TPO11S11b: The live tool: nothing stays on the page, every form, the open questions

**Two briefs, one step (30 December 2026).** Build `autobuild/steps/TPO11S11a.md` first and whole, until its tests pass; then this brief on top of it. One report (`autobuild/reports/TPO11S11b.md`, with a part for each brief), one review, one closing run. Where a text says "the report of TPO11S11a" or "after its review", it means that first part of your own work. The gate is the one below; TPO11S11a has none of its own, but its "Done when" holds.

**The closing run of TPO11S12b may still be going** while you build. Then everything you start runs with `nice -n 19`, tests with `--maxWorkers=1`, and you leave `--only check` and `ensure.mjs` to the gate, as `TPO11-COMMON.md` section 4 says; `pnpm test tools/posts` and `pnpm test packages/posts-wire-linkedin` are allowed (they need no table).

## Gate

`node tools/db/ensure.mjs && node autobuild/steps/tpo11-checks.mjs live` (it runs both test files of the tool), `node autobuild/steps/tpo11-checks.mjs step TPO11S10`, then as `TPO11-COMMON.md` section 4 (typecheck, lint, check; first of all `… closed TPO11S12b`).

## Outcome

The tool of TPO11S11a goes the whole wire and answers each question marked `(live tool)` that LinkedIn's pages left open. It is still proven with made-up answers only. **Nothing is ever sent to LinkedIn by you.**

## Read

- `autobuild/steps/TPO11-COMMON.md`; `autobuild/steps/TPO11S11a.md` and what it names under "Read"
- `docs/research/posting-linkedin.md`, "For the live check", and of "Requests" the sections a question needs
- `tools/posts/live-linkedin.mjs` and its test; `packages/posts-wire-linkedin/src/wire.ts`; `packages/posts/src/wire.ts`

## Owns

`tools/posts/live-linkedin-questions.mjs`, `tools/posts/test/live-linkedin-questions.test.ts`; `tools/posts/live-linkedin.mjs` and its test (the ways put in, a fault repaired; what keeps the page clean only becomes stricter); `docs/DECISIONS.md` (one line).

## Do not change

- The paths under `protect` of this step. A fault of the wire you find: report it under `Deviations:`; do not repair it here unless a test of the tool cannot pass without.

## Interfaces

- `export const QUESTIONS` of `live-linkedin.mjs`: the keys of all lines `(live tool)` under "For the live check" of the research page, in their order. The mode `live` of the checks compares the two. Those marked `(by hand)` are not asked; the head comment says so and where they stand.
- `live-linkedin-questions.mjs`: one table by key: its part, the calls it needs at most, and how it is answered from what the run got anyway, or by a request of its own. **Part 1:** texts, forms, pictures, video, states, looks, change and delete. **Part 2:** comments, notices, names, accounts, figures. Each part makes the posts it needs itself.
- The run goes as the caller of the design's section 6. Part 1: words with every reserved sign, a hashtag and a link that carries a code; an article with our own title and picture; one picture; three pictures; a video (at most ten questions about its state); after each a look by the id, at once and until it is public (its state right after 201 answers a question), **and** one by the list that must find it, the text and the link compared sign for sign; a change of the text, read back by the list; one post deleted twice. Part 2: a comment, the answer to it, both read back by `list` and by `one`, the latter also with the URN under an `activity` that LinkedIn gives the comment; the notices; the names; the figures.
- **The first comment is the tool's own request**, outside the wire and named so in the code, for the wire only answers comments that are there: `POST /rest/socialActions/<post>/comments` as on LinkedIn's page. Questions the wire writes no request for are asked by requests of the tool's own too, in the table of own requests of TPO11S11a, through the same `send` and the same comparison of the organisation; the form is that of the research page.
- **The question about the same words twice** can leave a post whose id no answer named: after it the list is read as at the end, and what shows the run's code is remembered.
- Then the questions of the part, one line each: `question <key>: yes | no | unclear (<code of ours>)`; one the run could not try, also for want of calls, is `unclear (not_tried)`; for those of the other part one line says how many there are. Where a question asks for LinkedIn's own status or `serviceErrorCode`, these numbers may be printed behind the answer, LinkedIn's words never; for names it says how many came.

## Done when

- `tools/posts/test/live-linkedin-questions.test.ts`, at least 14 tests with a made-up `send`: a good run of each part, in which each key of `QUESTIONS` gets exactly one line over both, everything made is deleted, and the calls, the end among them, are at most 100 in each; a wrong answer to a question gives `no`, an unreadable one `unclear`; the second post of the same words that no answer named, found and deleted; calls that run out: `not_tried` and all deleted; a 429 in the middle of part 2; the first comment refused; the planted token, address, person's name and comment text in no line.
- `tools/posts/test/live-linkedin.test.ts` has the at least 22 tests of TPO11S11a, and they still pass once the ways of this brief are in.
- The report says `Skipped: the live run (docs/HUMAN_TODO.md, 12.TPO-8)` and names the calls each part needs.
- The gate's commands exit 0, and the report has its line `Verify: open, the session runs it on the final commit`. A fact that is missing on the research page goes into the report; the page is not changed here.

## Out of scope

Running it; other networks; the line in `docs/HUMAN_TODO.md` (TPO11S13).

## Review

As `TPO11-COMMON.md` section 5 (its item 3: the tool is a caller; follow each member it uses). Above all: a question answered "yes" although nothing was proven, and whether a way put in here gets past what TPO11S11a guards. Never run it with `--yes`.
