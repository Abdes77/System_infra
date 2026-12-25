# TADBS13b · Harden: attack the wire and repair what gives way

## Outcome

Somebody who did not write the package has tried to make it spend on the wrong thing, act on the
wrong account, leak personal data or a token, hang, or claim success wrongly. Each weakness found is
repaired and has a named test.

## Read

- autobuild/SPEC.md: Q41.804 to Q41.822, "Decisions taken by default"
- packages/ads-wire-microsoft/src/** (all), test/fixtures.ts, test/conformance.test.ts
- the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- the "Settled" lists of the briefs TADBS04 to TADBS11, and "Interfaces" of TADBS12b, in autobuild/steps/ (these are decisions, not
  findings)
- not the reports or reviews of the earlier steps: form your own view first

## Owns

- packages/ads-wire-microsoft/test/hardening.test.ts; repairs anywhere in `src` except `wire.ts`, and in
  test/conformance.test.ts where it proves less than it says; a correction of a fixture, with its row

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track

## Interfaces

Try at least these, for every operation they fit, with generated input from a fixed seed (a small
generator written in the test; no new dependency):

1. **Answers:** 5,000 broken ones (wrong types at any place, missing and extra members, `null`, very deep
   and very long JSON, not UTF-8, cut anywhere, HTML from a proxy, status 200 with a fault). `parse` never
   throws, ends fast, and never says `ok` for a change that is not certain (`sendResults` always says `ok`: there
   no sent entry may come back without an error). `{}` is not certain, with `trackingid` neither.
2. **Files:** zip and GZip bombs, a wrong size in the head, two files, a name with `../`, a CSV with a
   million columns or an unclosed quote. The bytes given out are counted, not the time.
3. **Account:** ids that disagree in header, body and scope, repeated headers in other case, an id with
   a line break, a slash, a placeholder `{{secret:…}}` or `?` in it, `__proto__` as a member name.
4. **Money and days:** 0, 1, the greatest safe number, negative, a fraction, `NaN`, currencies with 0, 2
   and 3 digits, 29 February, a day that does not exist, year's end, the summer time change.
5. **Placeholders in any text input** (name, address, headline): a `{{secret:…}}` a tenant typed must never
   reach address or headers, where the gate would fill it in; the same in the two download addresses, also
   URL-encoded or in capitals.
6. **Personal data:** e-mail and phone in every error, thrown message, `cause` and note path.
7. **Contract:** a `TypeError` for an input the contract allows and no note names; an outcome
   `not_applied` where Microsoft may have acted; a list that is shorter than the answer without an error; a campaign, an excluded place, an intent or a
   spending that disappears or looks harmless (a list that is `null`, a row not in force, `--` in `Spend`); `setTargets` that leaves a campaign open to the world.
8. **Freezing:** inputs and constants frozen with `Object.freeze` still work; nothing exported can be
   changed by a caller in a way that affects the next request.
9. **The joining step had no review:** each sentence of `WIRE_NOTES` against the code; one thing done in two
   ways; each promise of the TADBS12b brief really asserted in `conformance.test.ts`.

The report lists under `Probed:` each of the nine with what was tried, and under `Found:` each weakness,
its test and its repair, or "none". A weakness that only `wire.ts` could cure is reported for the chain
session under `For the chain session:`, not repaired.

## Rules

- **Fixtures are the specification**, written from Microsoft's pages by another agent. Make the code
  meet them. If a fixture contradicts the page it names, the contract or this brief, correct that
  fixture and add a row to `test/fixtures/CORRECTIONS.md`:
  `| `<operation>/<file>.json` | TADBS13b | <page address, or "contract", or "repository rule"> | <what it says> |`.
  The gate refuses a changed fixture without its row, and the reviewer opens the page of every row.
  Never bend a fixture to the code. New fixtures need no row.
- **A fault in an earlier file of `src`** is repaired there, with a test in that file's test, and named
  under "Deviations". Never work around it and never write a second copy.
- **Pure code.** Under `src`: no clock, no random value, no `fetch`, no Node built-in, no `@erp`
  import, no `Buffer` or `process`; time comes from `ctx.now`. JSON is imported
  `with { type: 'json' }`. A word the `no-crm-code` check refuses (Microsoft's "Company",
  "Contact") stands in `src/vendor/words.json`; the check is never changed.
- **The contract.** `src/wire.ts` is `autobuild/specs/part-41/wire.ts.txt` byte for byte and is
  never edited. Where the spec and design 14.1/14.2 disagree, the design wins; what this brief
  settles stands. If the contract itself cannot be met, report `STATUS: BLOCKED` and say why.
- **A refusal** (an input Microsoft or this contract does not allow) is
  `refuse(code, field, message)` of `src/request.ts`: a `TypeError` whose `cause` is a `WireError`
  (class `invalid`, outcome `not_applied`). An input that is allowed but only partly sent is never
  refused; it is named in the operation's note. `parse` never throws.
- **No call to an advertising platform**, no account, no app, no real credential, no sandbox token.
  Microsoft's documentation may be read, one page at a time and only its REST part:
  `curl -s "https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13&accept=text/markdown" -o <scratch>/<name>.md`,
  then `sed -n '/zone pivot="rest"/,/zone-end/p'` or `grep -n`. The scratch folder is `.tmp/ms/`. Test values are invented: ids like `9000000101`, addresses under
  `example.com`, telephone numbers from the 555-0100 to 555-0199 range.
- **Existing code first** (builder rule 14): an installed package, then npm, then GitHub; licences
  MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets its row in
  `THIRD_PARTY.md`; nothing from n8n or a project of `docs/SPEC.md` section 4; no vendor SDK. The
  report says under `Rule 14:` what was used.
- **No screen, no migration, no procedure, no feature key, no Fable, no commit.** Files outside
  "Owns" are other tracks' ground.
- A choice you had to make gets one line: `printf '%s\n' '- TADBS13b: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14b (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Undo a repair in thought: does its test then fail? Try two attacks of
your own that the list does not name, and look at item 9 yourself.

## Done when

- `hardening.test.ts` has a named case for each of items 1 to 8 and for every finding; no case measures
  time, and a case that takes over a second alone gets smaller work (the reading goes into the report)
- `node autobuild/checks/tadb-checks.mjs tests …`, `surface`, `kpi`, `fixtures all`, `changed`, `wire` and `scope` pass
- the report has `Rule 14:`, `Probed:` and `Found:`
- the report has the line `Verify: exit 0` ("Full verify" below)

The orchestrator then runs the commands of this list again, with `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and `node autobuild/checks/tadb-checks.mjs scope`.

## Full verify

Once, after everything above passes (`CLAUDE.md`): `pg_ctlcluster 16 main start`, then in the background
`(pnpm verify > .tmp/v.log 2>&1; echo "exit $?" >> .tmp/v.log) & echo $!`. Wait only with `timeout 590 tail
--pid=<pid> -f /dev/null`, repeated until it ends (about 20 minutes; set no limit of your own), then
`tail -n 5 .tmp/v.log`; search the log with `grep`, never print it whole. Only a run that exited 0 gives the
report line `Verify: exit 0`, on its own, and `Verify time: <n> s`; name every earlier red run too.
If only tests outside this package fail, repair nothing: run those files alone, then verify again.
Known: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9 with 404 NOT_FOUND on a fresh
test database (a fault of `main`, pull request 103); run verify again on the same database. After
three red runs of that kind report `STATUS: BLOCKED` with the names.

## Out of scope

- New features, matters of taste, the gate (`packages/egress`), the live check (TADB2).
