# TADBS07 · Keywords and changes to what runs

## Outcome

The server can add keywords and negative words, switch objects on and off or remove them, and change
budget, last day and bidding, with an answer that never claims more than Microsoft did.

## Read

- autobuild/SPEC.md: Q41.813, "Decisions taken by default"
- docs/research/advertising-wire-microsoft.md: the headings of these six operations, "Open points", "Corrections to the spec"
- packages/ads-wire-microsoft/src/wire.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- packages/ads-wire-microsoft/src/{request,errors,money,time-zones,languages,note}.ts (use them; write no second one); src/create.ts (the pattern to
  follow, and `biddingScheme`)
- packages/ads-wire-microsoft/test/fixtures.ts and the folders of these operations in test/fixtures
- Microsoft's page of an operation only where these leave a gap

## Owns

- packages/ads-wire-microsoft/src/keywords.ts, src/change.ts, test/keywords.test.ts, test/change.test.ts
- a correction of a fixture of these operations, with its row

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track

## Interfaces

- `keywords.ts`: `createKeywords`, `addNegativeKeywords`. `change.ts`: `setStatus`, `setBudget`,
  `setEndDay`, `setBid`.
- `KEYWORD_NOTES: Record<string, WireNote>` in the same file as the operations (type from
  `src/note.ts`): `page`, `read`, `confirmed` and `note`, which says what is not sent, what is refused and what a
  caller must know. TADBS12 joins them. `CHANGE_NOTES` likewise.

Settled (do it so):

- **`setEndDay`, some ad groups refused.** Design 14.2 says `outcome` is `not_applied` for every class but
  `transient` and `unknown`; design 14.1 says `not_applied` only when the platform **certainly did
  nothing**. Here the other ad groups were changed, so the answer is an error with the first refusal's
  class and code and outcome `unknown`, even when all were refused. The same holds for `setStatus`
  only if one request changes several objects (it never does).
- Refused: `setBudget` and `setBid` for an ad group (`not_supported`: Microsoft keeps both on the
  campaign), an empty list or more than 1,000 ad groups, more than 100 or no keywords or negative
  words, `parentId` null where the address or body needs it, a budget of 0.
- `setBid` with `maxClickMinor` set: Microsoft refuses `MaxCpc` outside portfolio strategies (611274).
  The contract allows the input, so it is sent without it, and the note says that nothing caps a click.
- **Done or not** is what `changeResult` says, for all four changes. `setBudget` sends `DailyBudget` with
  `BudgetType: 'DailyBudgetStandard'`, so that an amount per day never becomes a lifetime total.
- **Only the changed field is sent** beside the ids: a `PUT` must not reset a name, a language or the
  switch against Microsoft's own ad texts. Where the page says a missing field is reset, say so in the
  note and send what keeps it.
- Per-item answers: one entry per input, in order. An id that is null without an error is class
  `unknown` for that entry. A fault puts the whole answer in error.
- `removed` is `DELETE` with a JSON body; the gate lets it pass.

## Rules

- **Fixtures are the specification**, written from Microsoft's pages by another agent. Make the code
  meet them. If a fixture contradicts the page it names, the contract or this brief, correct that
  fixture and add a row to `test/fixtures/CORRECTIONS.md`:
  `| `<operation>/<file>.json` | TADBS07 | <page address, or "contract", or "repository rule"> | <what it says> |`.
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
- A choice you had to make gets one line: `printf '%s\n' '- TADBS07: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14 (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Look hardest at: a refused change that reads as done, an end day that is one day off, a changed field
nobody asked for.

## Done when

- `runFixtures` passes for every operation of this step, with `accountOf`
- `setStatus` is tested for four kinds and three states; `setEndDay` with one, three and 1,000 ad groups
  (the last under the body limit); each per-item operation with an error in the middle
- `node autobuild/checks/tadb-checks.mjs tests …` (this step's files), `fixtures …`, `changed`, `wire` and `scope` pass;
  the report has `Rule 14:`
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

- Creating (TADBS06); criteria (TADBS08).
