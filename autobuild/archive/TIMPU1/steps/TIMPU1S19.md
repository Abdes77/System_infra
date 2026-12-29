# TIMPU1S19 · What we tell the owner about the reading process, word by word

## Outcome

Question D12 and the places that repeat it say about the reading process of `packages/intake-docs` exactly what was tried, what was only thought through and what nobody tried. No sentence sounds safer than its evidence. No code changes.

## Why

The owner answered D12 once on a description that was too strong. Main asks it anew (pull request 194), written before TIMPU1S15 to TIMPU1S18 were closed: it still says "not in our main program", "not closed", "S17 has not run yet", "nobody has tried that" of changing files. With this branch those sentences become untrue. The chain session ordered the correction (24 December 2026, 15:32 and 19:36 UTC).

## Read

- docs/OPEN_QUESTIONS.md: the row `| D12 |` (`grep -n '^| D12 |'`); docs/HUMAN_TODO.md: `grep -n '12.TIMP-9\|12.TIMP-10\|12.TIMP-11'`; docs/design/part-40.md: section 15; docs/design/part-40-documents.md: D14, 10.1
- docs/DECISIONS.md, never whole: `awk '/^## Part 40, reading documents: D12 corrected/{s=1;print;next} /^## /{s=0} s'` and `awk '/^## Final build, track TIMPU1$/{s=1} s'`; docs/THREAT_MODEL.md and autobuild/FINDINGS.md: `grep -n 'intake-docs\|TIMPU1'`
- autobuild/reports/TIMPU1S14, S15, S17, S18 (each `.md` and `.review.md`): the evidence; packages/intake-docs/src/process/host.ts, entry.ts; packages/intake-docs/test/doors.test.ts, door-attacks.ts

## Owns

- the row D12 of docs/OPEN_QUESTIONS.md; the lines 12.TIMP-9 and 12.TIMP-11 of docs/HUMAN_TODO.md; section 15 of docs/design/part-40.md, only sentences on what TIMPU1 built or measured; the sentences on the process in docs/design/part-40-documents.md, docs/THREAT_MODEL.md; `tools/**` stays as it is
- docs/DECISIONS.md: added lines only, at the end of this track's section

## What to write

1. Change only sentences whose facts this branch changed or measured. The question itself, what a yes means, the cost, the default ("document reading stays off for everyone"), the design outside the server and the count of open questions stay word for word.
2. These statements, in the plain words of the row (it is read by a person who does not program):
   - read a key of the server through a program part on the disk: tried, it worked (before TIMPU1S15)
   - change a file: tried, it worked, the canvas wrote a picture over it (before TIMPU1S15)
   - delete a file, or start a program through a program part: nobody has tried
   - after TIMPU1S15 and TIMPU1S17: none of 38 attacks and of the reviewers' own runs got through, in JavaScript only; `require.cache`, `import` with a type and async hooks were run one by one by the reviewer of TIMPU1S18: tried
   - not tried: `module.register` from inside a hook, other async hook events, `diagnostics_channel`, making the closing fail half-way
   - sending out by UDP and DNS stays open: a made-up secret arrived both ways
   - memory: ended at a mark of 471 MB, measured and not guaranteed, up to 645 MB seen with a busy caller, 473 to 492 MB with an idle one
   - clocks: 5 seconds without a finished page, 12 seconds in all, as long as the server runs; what happens when the server is killed, as the reports say
   - the server itself decodes one page picture for each drawn page with native code, after a strict check
   - the hosted machine was not looked at
   Check each against the reports and the tests before you write it; a figure the reports do not hold is not written, and the difference is reported.
3. Say that the narrower process is in the main program with this branch and still nothing in a running server uses it: prove the second with `grep` and name the command in the report. It changes nothing of the default: `intake.documents` stays off, no hosted reader is built, `doors.ts` stays refused by the checks.
4. Never "no network", "no keys", "safe", "closed" without "in JavaScript only" where that is all there is. No code names in the owner's row beyond those main has there.
5. One line in docs/DECISIONS.md: which sentences changed and why, and that the question and the default did not.

## Done when

- the report has a table, one row for each sentence of D12, of 12.TIMP-9 and 12.TIMP-11 and for each changed sentence elsewhere: the sentence (its first words are enough), `tried`, `reasoned`, `not tried` or `not a claim`, and the report, test or run that shows it
- `grep -rn` over docs for what the change makes untrue ("not in `main`", "not in our main program", "has not run yet", "nobody has tried that", "probably") is in the report with what stands there now and why it is right
- the report has `Sentences:` (how many of each kind), `Changed:` (each sentence before and after, word for word), `Nothing uses it:` (the command and what it printed), `For the chain session:`

## Out of scope, and not to change

`packages/**`, `tools/**`, `apps/**`, `templates/**`, root configuration, `contracts/**`, docs/REQUIREMENTS.md, every other question and line of the named documents. An error found in the code is reported, not repaired. Nobody can be asked.

## Rules and gate note

- docs/DECISIONS.md, docs/THREAT_MODEL.md and docs/OPEN_QUESTIONS.md are large: never open them whole. No test is changed. Stop only processes you started, by process id, never by name. Made-up files and keys only.

The gate runs these; each must exit 0 before you report:

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S19
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S19          # last, after the report is written
    node tools/verify.mjs --only check

No `pnpm verify` in this step: the next one runs it whole.

**The reviewer** did not see the work and does not believe the table: it takes every sentence of the rows D12, 12.TIMP-9 and 12.TIMP-11, and every changed sentence elsewhere, finds the evidence itself in a report, a test or a run of its own, and marks it `tried`, `reasoned` or `not tried` in its report. It runs `pnpm test packages/intake-docs/test/doors.test.ts packages/intake-docs/test/host.test.ts` and reads what they print about doors and memory. A sentence that sounds safer than its evidence is repaired. This replaces the full `pnpm verify` of reviewer rule 4.
