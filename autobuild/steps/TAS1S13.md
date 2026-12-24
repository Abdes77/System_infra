# TAS1S13 · after TAS8: independent review of the whole track

Covers Q46.36, Q46.39, Q46.30. Build: opus, high. Needs: TAS1S09b, TAS1S10, TAS1S11b, TAS1S12b.

**Precondition: TAS8 is merged into this branch (packages/server/src/assistant/ has decide, runAction, cardOf). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts && grep -q runAction index.ts`. What is said here of TAS8 was read at its commit 826cfceab, before its final
review. Where the merged code differs, the code is right: follow it and name it under `Deviations:`.

## Outcome

Twelve questions about the finished track have an answer with its proof, and what does not hold is repaired. First you (the builder, who built none of it) read and repair; then a reviewer on Fable who saw neither reads everything again from the start.

Read the whole difference to `main` (`git diff $(git merge-base origin/main HEAD) -- packages tools`), not only the files named. For each question one line in the report, from the first character: `Q<n>: holds, <file:line or test>` or `Q<n>: repaired (F-TAS1-<nn>), <what>`.

1. Does any path save except `confirmProposal`? Every tool, registered tools, the job, "yes", going on.
2. Does the request for a permit hold anything but typed words, names of writable types and fields, and whether a record is open? Does the reading use every type the user may read?
3. Can text the user did not type become a typed word: ranges, lines, glued text, a hostile browser?
4. Lease, cancel and state: is there one write of the turn, a proposal or a save that another call, a cancel or the job can overtake? Is the lock order the same everywhere?
5. Command ids: can one be reused, chosen by the model, or lost between proposal, save and mark? Can `once` run twice, can a save end as `failed`?
6. What do `calls`, `ai_proposals`, audit rows, events and logs hold? Never a result, a value or a text; and what is left after every end?
7. Tenant and person: every id of the input, of a proposal and of the job, from another tenant and from a colleague.
8. Rights lost between read, proposal, going on, confirm and reading the answer again: grounds, digest, overflow.
9. The stop: every step, every save, every way to decide, within 10 and 30 seconds with full caches.
10. "Yes": can it confirm what the user was not told?
11. Text of data in the place of an instruction: system text, user message, cards, sentences, errors.
12. What leaves the platform: reads that send, links, pictures, provider errors.

- **Findings** go to `docs/security/findings.json` and its lock, ids `F-TAS1-<nn>` (look at the head of `tools/checks/findings.mjs` for the forms it takes), severity, place, fix, test, `step: "TAS1S13"`, `closedBy` a test file that names the id; the table of `docs/BUILD_REPORT.md` with `--report --write`. Each repair has a test that failed before it. The report has one line `Findings: <n> critical, <n> high, <n> medium, <n> low`.
- Go also through both readings, `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: a table in the report with each point, where it is met or why it was not taken.
- An `open` finding needs an item of `docs/HUMAN_TODO.md` that the tool can find: it reads `item <number>.<number>`, so look at how the newest open findings name theirs.
- A fault in TAS8's or T13B's code: repaired here only if it is small and has its own test, else a finding with `docs/HUMAN_TODO.md` item `46.TAS1-<n>`. A frozen contract test or clause changes only with its record line in `docs/DECISIONS.md` (clause, reason) and is named to the reviewer.

## Read

- The whole difference to `main`, both readings, `docs/contracts/permissions.md` clause 5.7, the reports of the steps (`Deviations:` first), `docs/DECISIONS.md` under this track

## Owns

- Repairs in the track's files; `docs/security/findings{,.lock}.json`, `docs/BUILD_REPORT.md` (table and security line), `docs/HUMAN_TODO.md`
- Can run beside: nothing

## Do not change

- The frozen cases, targets, the briefs' decisions unless one is unsafe.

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

You did not see the work. You are the independent review before the merge. Read the code first and the report last. Answer all twelve questions yourself, one line each from the first character (`Q<n>: …`), and end with `Verdict: ships` or `Verdict: does not ship, <why>`. Repair what you can prove with a test. For the session: this review runs on Fable at high; when the account’s Fable usage is at 70 % or more it runs on Opus at high and `autobuild/FABLE_OWED.md` gets the line `| TAS1 | TAS1S13 | … |`. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify` (the
acceptance step runs it on the final code). Flag as MUST a second implementation of something the repository already has.

## Out of scope

New features, the screens, TAS8’s own review.

## Rules for this step

- **Rule 14 and 15:** nothing is built here beyond repairs. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S13: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
