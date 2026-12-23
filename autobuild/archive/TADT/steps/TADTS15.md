# TADTS15 · Licences, acceptance and documents

## Outcome

The track is measured, described and ready to close: KAD14 and K6 are read and written down, one full
`pnpm verify` ran to its end, and the documents tell the later tracks (TADS, TADM, TADT2, TADC, TADI) and the
owner what the TikTok wire does, what was never tried against TikTok, and what a person must do. This
step measures and writes; it changes no code. A missed target is written down as missed.

## Read

- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app", "Decisions taken by
  default", Q41.920 with the table TADT-1 to TADT-5
- autobuild/reports/TADTS*.md and *.review.md: `Not confirmed:`, `For the chain session:`, `Rule 14:`, deviations
- docs/research/advertising-wire-tiktok.md; packages/ads-wire-tiktok/src/index.ts and src/notes.ts
- docs/ARCHITECTURE.md lines 17 to 60 and 108 to 135 (where packages are listed); the last section of
  docs/BUILD_REPORT.md (the form); docs/KPI_LOG.md lines 1 to 8; autobuild/CHAIN_C.md differences 5, 8, 9

## Owns (added lines and sections only)

- docs/ARCHITECTURE.md: a row in the package table, `ads-wire-tiktok -> (none)` in the list of section 2, a point below it,
  and a last section `## The TikTok wire (track TADT)`
- docs/HOWTO.md: a last section `## Follow a new TikTok API version`
- docs/DECISIONS.md and docs/HUMAN_TODO.md: lines in the track's own sections
- docs/BUILD_REPORT.md: a last section `## Final build, track TADT`; docs/KPI_LOG.md: rows
- docs/acceptance/suites.json, autobuild/kpi.json (written by the commands); THIRD_PARTY.md only if a file was copied

## Do not change

- packages/**, tools/**, apps/**, root configuration, every line already in the documents (the gate counts lines
  removed since TADTS14). A failure is reported (`STATUS: BLOCKED`), not repaired.

## Interfaces

1. **Licences**: `pnpm check:licences` exits 0; the four runtime packages are MIT; "no file copied" or the `THIRD_PARTY.md` row.
2. **Acceptance**: `pg_ctlcluster 16 main start`, then `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. The
   `verify` suite of that list is not run beside the full verify: it is the same command a second time.
3. **KAD14**: `pnpm test packages/ads-wire-tiktok` prints the table and the share (target 100 %, 28 of 28); one row
   `| <today> | TADTS15 | KAD14 | <reading> | target met |`. Also in the report: requests that hold a credential value, a plain e-mail or a
   plain phone number (0); creations without a status, part answers read as success (0), each with the test that shows it.
4. **K6** is measured once, by the gate, after your report (`pnpm kpi:k6 --gate`; it writes its row to docs/KPI_LOG.md and autobuild/kpi.json). You
   do not run it. If an earlier gate of this step already wrote a row of today, copy its reading; else write "measured by the gate, row of
   <today> in docs/KPI_LOG.md", and the reviewer puts the number in. Before: the `K6` entry of
   `git show $(git log --reverse --format=%H -E --grep='^TADTS01a?: ' | head -1)^:autobuild/kpi.json`. `git grep -n '@erp/ads-wire-tiktok' -- apps packages
   ':!packages/ads-wire-tiktok'` finds nothing, so a difference is the machine's: say so, claim nothing more. K1 and K2 do not move (no table,
   procedure or job): "not run, main's reading stands".
5. **docs/ARCHITECTURE.md** section: what a wire is; the files; that a cursor may bring an empty page; refusals as `TypeError` with a `WireError` as
   `cause`; `accountOf` and its two nulls; the text of an identity id; that `listLeads` reads three regions; which signature header is read; that
   `listLeads` starts again with `cursor: null` after an error; that `setBudget` on an ad group always needs a read-back; the measured `maxResults` with its test; what is absent; what TADT2 adds.
6. **docs/HOWTO.md** section, at most 25 lines: how to read TikTok's pages by program (address and rule from the research document), where the version
   stands, how to compare pages with fixtures, which tests to run.
7. **docs/HUMAN_TODO.md**, in the track's section: TADT-1 to TADT-4 as the spec's table has them, corrected by the research document (TADT-1: approval is per advertising
   account; TADT-4: notifications are switched on by a call with the app secret, not in the portal), each one line in plain English (TADT-1 also in
   line 41-8: refer to it, do not repeat it), and TADT-5 with its command, followed by the unconfirmed shapes the steps listed. Every `WIRE_NOTES`
   entry with `confirmed: false` is among them.
8. **docs/DECISIONS.md**: lines for what the steps settled and did not record, and for the spec's corrections: 40016 is `rate`, 40044 and 40042 are
   not on the page, 40050 has outcome `unknown`, `maxResults` measured, the call to action, the lead regions, the signature header, `auto_add_rule` never sent, `days.ts` built in TADTS05, TADTS03 and TADTS11 split.
9. **docs/BUILD_REPORT.md** section: what was built, that nothing changes for people, the steps TADTS01 to TADTS15 with status, commands and results,
   KPIs with target, reading and verdict, `Not verified:` (KAD14 proves the shapes against TikTok's pages, not against TikTok: TADT-5; `pnpm test:e2e` runs at
   closing), and the line `Deploy: nothing new runs until a feature key is on and the platform's variables are set` (no variable, no start-up check, no
   migration).
10. The report holds: `KAD14:`, `K6:` with `Before:`, `Deploy: nothing …` as above, `Deleted files:` with the reading of
   `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` (empty), `Not confirmed:`, and `For the chain session:` (from all
   reports, the call to action first; at most twelve lines).

## How this step is judged

One full `pnpm verify` to its end is part of this step: you run it as below, and the gate reads its JSON report, its log and your line
`Verify: exit 0 in <n> s`, then runs the three phases and the commands of points 1 to 4 again. The gate does
not start `pnpm verify` itself: it takes 1,437 s on this machine and the gate's limit is 1,000 s, which is never raised (autobuild/CHAIN_C.md
differences 5 and 8; done so in track T14U). If this machine is slow, wait; do not shorten the run.

## Commands

Points 1 to 4 first, then the documents, then `node tools/verify.mjs --only check`. Last, when every file but the report is final, one full verify to its end, in the
background, with nothing edited meanwhile (measured here on 21 December 2026: 1,437 s):

```sh
mkdir -p .tmp/tadt; cat > .tmp/tadt/verify.sh <<'SH'
L=.tmp/tadt/verify-$1; rm -f $L.json; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?; cp .tmp/verify/vitest.json $L.json
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tadt/verify.sh TADTS15 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS15.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS15.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS15.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- `pnpm verify` ran to its end and the report has its line as above
- the commands of points 1 to 3 exit 0; docs/KPI_LOG.md has one `TADTS15 | KAD14` row
- the documents have the sections and lines above; no line of another track was removed
- `node tools/checks/findings.mjs --report` and `node tools/verify.mjs --only check` exit 0
- the report holds the lines of point 10

## For the reviewer

You did not see the work. Read the documents against the code (names, numbers, files), run the KAD14 command, and check that every unconfirmed note stands in docs/HUMAN_TODO.md. Put the K6 reading the gate wrote (last `K6` row of docs/KPI_LOG.md) into the section of docs/BUILD_REPORT.md beside the reading before.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).

## Out of scope

- Repairs, any code; merging `main`, `pnpm test:e2e`, the archive and the message "ready" (the track session, autobuild/CHAIN_C.md
  differences 6 and 9).
