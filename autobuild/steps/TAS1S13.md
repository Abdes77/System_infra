# TAS1S13 · after TAS8: independent review of the whole track

Covers Q46.36, Q46.39, Q46.30. Build: opus, high. Needs: TAS1S09b, TAS1S10b, TAS1S11b, TAS1S12b.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

Twelve questions about the finished track have an answer with its proof, and what does not hold is repaired. First you (the builder, who built none of it) read and repair; then an independent reviewer who saw neither reads everything again from the start.

Read the whole difference to `main` (`git diff $(git merge-base origin/main HEAD) -- packages tools ':!packages/server/test/ai-eval/cases' ':!packages/server/test/ai-eval/scripts' ':!packages/i18n/locales'`; the data left out had its own reviews), leaving out what TAS8's merge brought. In brackets: where each question starts. For each question one line in the report, from the first character: `Q<n>: holds, <file:line or test>` or `Q<n>: repaired (F-TAS1-<nn>), <what>`.

1. Does any path save except `confirmProposal`? Every tool, registered tools, the job, "yes", going on. (`ai/actions.ts`, `turns/{autosave,yes,resume}.ts`)
2. Does the request for a permit hold anything but typed words, names of writable types and fields, and whether a record is open? Does the reading use every type the user may read? Does a permit come only from TAS8's reader, read once a turn, with one schema and the map of names as it came, and is its entry marked with `takeCovered` on the locked row? Ten hostile messages of your own in each of en, sv, de and ar: none saves. (`turns/{permit,autosave}.ts`, `assistant/permit.ts`)
3. Can text the user did not type become a typed word: ranges, lines, glued text, a hostile browser? (`turns/permit.ts`, `runtime/src/assistant/typedParts.ts`)
4. Lease, cancel and state: is there one write of the turn, a proposal or a save that another call, a cancel or the job can overtake? Is the lock order the same everywhere? Is a turn that owes its end always found? (`turns/{store,end,work}.ts`, the job)
5. Command ids: can one be reused, chosen by the model, or lost between proposal, save and mark? Can `once` run twice, can a save end as `failed`? (`ai/proposals.ts`, `turns/proposals.ts`)
6. What do `calls`, `ai_proposals`, audit rows, events and logs hold? Never a result, a value or a text; and what is left after every end? (`turns/{store,end}.ts`, migrations 4610 to 4613; no turn in an archive, none readable for `erp_admin`)
7. Tenant and person: every id of the input, of a proposal and of the job, from another tenant and from a colleague. (`procedures/{assistant,ai}.ts`)
8. Rights lost between read, proposal, going on, confirm and reading the answer again: grounds, digest, overflow. (`turns/{resume,end}.ts`, `ai/proposals.ts`)
9. The stop: every step, every save, every way to decide, the permit's request, within 10 and 30 seconds with full caches. (`turns/{call,permit}.ts`, `ai/actions.ts`)
10. "Yes": can it confirm what the user was not told, or did not hear? (`turns/yes.ts`)
11. Text of data in the place of an instruction: system text, user message, cards, sentences, errors. (`turns/{prompt,tools,resume}.ts`, `assistant/card.ts`)
12. What leaves the platform: reads that send, links, pictures, provider errors. (`assistant/rules/**`, `turns/tools.ts`)
13. The joint with main (merge of c235e15c79, line "TAS1 merge of main" in DECISIONS, no review of its own yet): the reads with main's cut results and what is noted of them, the export's new columns of `ai_proposals`, the turn kept out of export and restore. (`git diff b6b850c213~3 b6b850c213 -- packages/server-admin packages/server/src/assistant packages/server/src/ai`)

- **Findings** go to `docs/security/findings.json` and its lock, ids `F-TAS1-<nn>`, with severity, place, fix and test, in one of two forms (the tool refuses any other):
  - **closed**: `step: "TAS1S13"` and `closedBy`, a test file that names the id and failed before the repair;
  - **open**: `step: "open"`, no `closedBy`, and a `reason` that ends with `(docs/HUMAN_TODO.md item 46.<n>)`. The tool wants an item of two numbers, so this track uses `46.11` to `46.19` for them, each with "(TAS1)" in its text.
  Then the table of `docs/BUILD_REPORT.md` with `--report --write`. The report has one line `Findings: <n> critical, <n> high, <n> medium, <n> low`.
- **The two readings** (`autobuild/reviews/TAS1-security-reading.md`, `TAS1-turn-protocol.md`): a table in the report with each point S1 to S28 and P1 to P26, where it is met or why not. If the session left a draft at `autobuild/wip/TAS1-points.md`, check it point by point instead of starting from nothing. The table is the builder's work, not the reviewer's.
- A fault in TAS8's or T13B's code: repaired here only if it is small and has its own test, else an open finding. **A frozen contract test, a clause of `docs/contracts/` or a frozen case that seems wrong is an open finding, never an edit.**

- Repair finding TAS1-V3 of `autobuild/FINDINGS.md` (a change of a file field cannot be proposed), with a test.
- From the review of TAS1S08, judge and repair where it can be proved: a cancel, or the switch turned off, that comes during the last look before a save (`mayStillSave`, several reads long) is not seen; a press beside the switch's own call can leave an audit row `ai.action_auto` with `decidedBy: 'user'`; a turn killed right after its transaction that nobody continues leaves a `running` row that can be confirmed and not dismissed.

## Read

- The whole difference to `main`, both readings, `docs/contracts/permissions.md` clause 5.7, `docs/DECISIONS.md` under this track; of the reports only `grep -A20 '^Deviations:' autobuild/reports/TAS1S*.md`

## Owns

- Repairs in the track's files (`tools/kpi/assistant/**` and `ai.mjs` too); `docs/security/findings{,.lock}.json`, `docs/BUILD_REPORT.md` (table and security line), `docs/HUMAN_TODO.md`

## Do not change

- The frozen cases (`injection-cases.ts`, `ai-eval/cases`), frozen contracts, targets, the briefs' decisions unless one is unsafe.

## Done when

- Twelve `Q` lines, each with a proof that can be looked up; the table of both readings
- Every finding is closed with a test, or is an item of `docs/HUMAN_TODO.md`; the three modes of `findings.mjs` pass
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass on the final code
- The commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S13 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S13.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S13.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. You are the independent review before the merge. Read the code first and the report last. Answer all twelve questions yourself, one line each from the first character (`Q<n>: …`), and end with `Verdict: ships` or `Verdict: does not ship, <why>`. Repair what you can prove with a test; leave the table of the two readings to the builder. **For the session, before this review is issued and after the build has passed:** read the account’s Fable usage. Under 70 %: add `fable` to `models`, set this step’s review to fable, high, run `node autobuild/ab.mjs replan`. Otherwise the review runs on Opus and `autobuild/FABLE_OWED.md` gets the line `| TAS1 | TAS1S13 | … |`; the gate fails without one of the two. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

New features, the screens, TAS8’s own review.

## Rules for this step

- **Rule 14 and 15:** nothing is built here beyond repairs. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S13: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
