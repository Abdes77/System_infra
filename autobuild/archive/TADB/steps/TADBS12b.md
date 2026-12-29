# TADBS12b · Join the wire: exports, notes, conformance

## Outcome

The package is whole: `src/index.ts` exports `wire: AdsWire`, its notes and the side operations, and one
test proves the contract for all 31 operations and prints the KAD14 table.

## Read

- autobuild/SPEC.md: Q41.803, Q41.823, "KPIs of this track"
- packages/ads-wire-microsoft/src/** (all) and test/fixtures.ts
- the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- docs/research/advertising-wire-microsoft.md: "Open points", "Corrections to the spec"
- autobuild/reports/TADBS04.md to TADBS11.md: only "Deviations" and the lines on notes

## Owns

- packages/ads-wire-microsoft/src/index.ts, src/notes.ts, test/conformance.test.ts; repairs of seams in other files
  of `src`, each with a test
- a correction of a fixture, with its row

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track

## Interfaces

- `src/notes.ts`: `WIRE_NOTES`, the `*_NOTES` of all files joined, exactly the 31 names (22 of
  `operations`, 2 of `manager`, 5 of `microsoftTargeting`, 2 of `microsoftCall`), each
  `{ page, read, confirmed, note }`. Two files with the same name is a test failure. Add what a caller
  must know and no file says yet: corrections of error codes, what is refused, what is not sent, and
  for `sendResults` the number `maxResults` with the name of its test.
- `src/index.ts`: `wire: AdsWire` from `src/constants.ts`, `MAX_RESULTS` of `results.ts` and the operations (`leadHook` null, `manager` with
  two), `export * from './wire.ts'`, `WIRE_NOTES`, `microsoftTargeting`, `microsoftCall` with their types,
  `IMAGE_LIMITS`. Nothing else: helpers stay inside. `microsoftTargeting` joins `targeting.ts` and
  `places-file.ts`.
- `test/conformance.test.ts` (`// @vitest-environment node`), for every one of the 31: the three
  fixtures exist; `runFixtures` with `accountOf`; `build` twice gives the same bytes and does not
  change its input; address on `hosts`, https; `secrets` equals the placeholders in address and headers,
  none in the body, none for a download; sizes in range, and no `maxRequestBytes` anywhere;
  a list, pinned in the test, of which operations are `effect: 'change'` (`createCampaign`, `createAdGroup`,
  `createAd`, `createKeywords`, `addNegativeKeywords`, `setStatus`, `setBudget`, `setEndDay`, `setBid`,
  `uploadImage`, `createConversion`, `sendResults`, `createAccount`, `setTargets`, `setIntent`, `createPhone`,
  `attachPhone`), and that no `read` uses `PUT` or `DELETE` or an address of a change; `accountOf` gives `ctx.accountId` or
  null; `parse` survives an empty, a cut, a wrong-typed and a binary answer, and statuses 200, 400, 500
  with each, without throwing and never with `ok: true` for a change (one
  exception: `sendResults`, whose answer is always `ok: true`; there every sent entry must have an error); `{}` counts as a broken answer for every change, with `trackingid` too; `WIRE_NOTES` is complete.
- `confirmed` in a note is `false` for every operation the research document marks `Confirmed: no`, and a test compares the two by name; the note then names the open part.
- It prints two lines the gate reads, in this form:
  `KAD14: 31 of 31 operations with build, answer and error fixture; <n> confirmed, <m> unconfirmed`
  and `Plain contact data: 0 in <n> requests`: the e-mail addresses and telephone numbers of all `sendResults` inputs, searched as TADBS11 does in every built
  request of all operations. (`createPhone` sends the firm's own number, which is what it is for; its fixtures use another number.)
  Above them a table: operation, page, date, confirmed.
- The report ends with `Plan changes needed:` (briefs TADBS13b to TADBS15b that no longer match, or
  "none").

## Rules

- **Fixtures are the specification**, written from Microsoft's pages by another agent. Make the code
  meet them. If a fixture contradicts the page it names, the contract or this brief, correct that
  fixture and add a row to `test/fixtures/CORRECTIONS.md`:
  `| `<operation>/<file>.json` | TADBS12b | <page address, or "contract", or "repository rule"> | <what it says> |`.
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
- A choice you had to make gets one line: `printf '%s\n' '- TADBS12b: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

## Done when

- `node autobuild/checks/tadb-checks.mjs surface`, `fixtures all`, `kpi` and `tests conformance.test.ts:150 all:300` pass
- the report holds `KAD14:` with the printed line, `Rule 14:` and `Plan changes needed:`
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

- New operations; registering the platform and the live check (TADB2); documents (TADBS15b).
