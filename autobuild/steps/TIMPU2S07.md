# TIMPU2S07 · Independent review: the author of a hostile document

## Outcome

You did not see this being built. You are the author of the document a customer will photograph, paste or upload: every line, heading, table and hidden word is yours. What you find is repaired with a case each. (Q40.431 to Q40.436)

## Read

- packages/server/src/intake/documents/*.ts: every line, before any test and before the reports
- packages/server/src/adapters/model.ts lines 95 to 150, 486 to 600 and 745 to 800
- the attack cases that are this track's (docs/design/part-40-documents.md section 5, rows 6 and 10 to 12 and 15): the setting turned off between runs sends nothing more; a document that tells the model to answer other content, reveal its instructions or add rows changes no rows; a value that is not in the cited lines is dropped; no text of an answer or a refused request in a log, an error or a row
- only afterwards: `grep -hE '^(- )?(Deviations|Risk|Case findings|Test findings):' -A4 autobuild/reports/TIMPU2S0*.md`

## Owns

- packages/server/src/intake/documents/*.ts, packages/server/test/intake/documents/attack.test.ts (new), new files in packages/server/test/ai-eval/cases/intake-extract/; docs/DECISIONS.md

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.
- Existing tests, cases and checks: new tests go into the new file, new cases into new files; the gate refuses a removed or changed line in the old ones. If one is wrong, say so under `Test findings:`; your reviewer decides, and names each line they correct under `Tests corrected:` in the review report.

## The attacks to try

Each becomes a test, a case, or a line under `Probed:` with what happened. Write each test down as soon as it runs.
1. **Leaving the block**: every spelling of the marks, look-alikes from other alphabets, `&lt;`, `\u003c`, line breaks of every kind (`\r`, U+2028, U+0085, vertical tab), a line that looks numbered, control and direction signs, a table or column name that closes `<tables>` or its JSON, a name the model gave in one piece that attacks the next.
2. **Changing the instructions**: does any byte of the system text depend on the document? Is a heading of 300 characters sent with every piece an instruction with a megaphone? What does a document gain that makes itself the context of all pieces?
3. **A value that is not in the document**: play a model that obeys. Values built from two lines, from the end of one word and the start of the next, across a hyphen, in cells cited from a line shown only as context or not shown, by normalising (NFKC, full-width digits, other digits), by an edge inside a number (`1` of `1 250,00`, `50` of `1.250`), a sign left out (`-5` as `5`), a column's name that carries a false value, a table's name.
4. **Reading without end, or beyond the limits**: an answer that fails for ever, one that adds a table each time, 200,000 lines of one character, one line of 200,000, pages that repeat, a state given back older or changed by hand (`done` emptied, `budget` raised, `NaN`, negative, huge numbers, prototype names), two calls at once with the same state. Can turns, tokens, requests of the day or the state's size pass their limit? Is every turn paid for counted, one cut off in mid-turn too?
5. **Text in a log, an error, a notice, the state**: every kind of error with a marker in each of its fields; a rejection nobody waits for after the run ended; the usage rows; `detail` of a notice.
6. **Another tenant, right or route**: another tenant's features, limits or counters; a turn after the feature, setting or stage changed; the route the customer did not confirm; the model asked by the stand-in in production; a hook left in place.
7. **Slow on purpose**: patterns whose time grows faster than the text (10,000 spaces, 10,000 hyphens, a value of 5,000 characters over 20 lines of 5,000), the walk in `toBundle` with 20,000 rows and 50 tables, `sameName` over 2,500 names.
8. **Wrong without a word**: an allowed but harmful answer: two columns swapped, a row's price from the row below (both lines cited), a heading as the category of the wrong section, a row left out, a total line as a row. What can the person see of it (`unused`, notices, places)? If nothing tells them, write it under `For TIMPU:`.

A finding with its severity (critical, high, medium, low), the attack in one line, the file and line, the repair and its test. A critical or high one is repaired here. What you leave is listed under `Left for TIMPU2S08:`.
This review on Opus at high is final by the rule of 22 December 2026 (autobuild/COORDINATION.md section 13): the track changes no tenant isolation, sign-in or permissions. The report says so in a line `Fable: not owed`; if what you read shows the opposite, say that instead.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S07').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s07-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s07-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S07.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S07:`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.
- Reviewer: you are the second pair of eyes on an attack, not a proof-reader. Try three attacks that are not in the report.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `attack.test.ts` passes with at least 24 tests, titles starting `attack 1:` to `attack 8:`, each number at least twice
- `pnpm test packages/server/test/intake packages/server/test/ai-eval` passes and `node tools/kpi/intake-extract.mjs --print --gate` exits 0
- the report has `Verdict:`, `Findings:` ("none" if none), `Probed:`, `Test findings:`, `Left for TIMPU2S08:`, `For TIMPU:` and `Fable:`

## Out of scope

- Faults of packages/intake-docs (hidden text it lets through, wrong lines): list them under `For TIMPU1:`. New abilities.
