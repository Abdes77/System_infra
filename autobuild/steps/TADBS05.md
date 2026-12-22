# TADBS05 · Accounts, structure, finding by marker, manager account

## Outcome

The server can list the accounts a signed-in person reaches, read one, read campaigns, ad groups, ads
and keywords as they stand, and find its own object again by its marker. The spending guard trusts
these answers: whatever cannot be read must look careful (active, budget null), never harmless. It can also create an account under our own Microsoft customer and find
that again by its marker, so that a lost answer never leads to a second account.

## Read

- autobuild/SPEC.md: Q41.808 to Q41.811, Q41.822, "Decisions taken by default"
- docs/research/advertising-wire-microsoft.md: the headings of these eight operations, "Open points", "Corrections to the spec"
- packages/ads-wire-microsoft/src/wire.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- packages/ads-wire-microsoft/src/{request,errors,money,time-zones,languages,note}.ts (use them; write no second one)
- packages/ads-wire-microsoft/test/fixtures.ts and the folders of these operations in test/fixtures
- Microsoft's page of an operation only where these leave a gap

## Owns

- packages/ads-wire-microsoft/src/{accounts,objects,manager}.ts, test/{accounts,objects,manager}.test.ts,
  src/vendor/words.json (added words)
- a correction of a fixture of these operations, with its row

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track

## Interfaces

- `accounts.ts`: `listAccounts`, `getAccount`, and `readAccount(raw)`, `searchAccounts(ctx, predicates,
  cursor)`. `manager.ts`: `createAccount`, `findAccounts`. `objects.ts`: `listObjects`, `getObject`, `findByMarker`, `findTargets`.
- `ACCOUNT_NOTES: Record<string, WireNote>` in the same file as the operations (type from
  `src/note.ts`): `page`, `read`, `confirmed` and `note`, which says what is not sent, what is refused and what a
  caller must know. TADBS12 joins them. `OBJECT_NOTES` and `MANAGER_NOTES` likewise.

Settled (do it so):

- **No paging.** Design 14.2 asks lists to stay under 1 MiB; Microsoft has no paging for these reads, so
  `nextCursor` is null and `maxResponseBytes` 8,388,608, which design 14.1 allows. The note says it.
- A cursor is text this package made; one it did not make is refused (`bad_cursor`).
- `listAccounts` starts with an empty page and a `nextCursor` (the person's id must be read first).
- An account with an unknown time zone keeps Microsoft's name and is `usable: false`. A `null` entry in
  a `QueryByIds` answer, or a not-found code, gives `null` for `getObject`.
- One unreadable object does not hide the rest, and is not dropped: without an id the whole answer is
  class `unknown`; with an id it is listed with the careful readings.
- An answer with partial errors on a list is an error, not a shorter list.
- The requests ask for **all** campaign types and **all** ad types (`AdTypes` is required). A type the page
  adds later is a line in one constant.
- **Lifetime budgets.** Under `LifetimeBudgetStandard` Microsoft puts the lifetime amount in `DailyBudget`:
  it is `lifetimeMinor`, and `dailyMinor` is null. An unknown `BudgetType`: both null.
- `findTargets` sends `User/Query` and always answers `invalid`, `not_supported`, `not_applied`: the
  design demands the operation, and places come from `placesFile`. A `findByMarker` marker must be 12
  characters without white space, else refused.
- **Manager account.** `ctx.accountId` is **our** customer's id here, sent as `ParentCustomerId`; it is the
  search value when `marker` is null. `accountOf` gives it for `createAccount`, null for `findAccounts`.
  Customer and account both carry `name`; `legalName` and the address go where TADBS01a found; `trade`
  passes unchanged; the customer's language is `English`. `phone`, `websiteUrl`, `identityId`: no field, noted.
  Refused: `billingId` not null (`not_supported`), an unknown zone, a `name` without its `marker`.
- `createAccount` without a readable id is `unknown`: the account may exist, can be missing from lists for 5
  minutes and can never be unlinked, so a caller waits and looks again (note). The note calls the
  aggregator role "needed for our invoice, otherwise unconfirmed".
- `findAccounts` by marker gives only accounts whose name holds the marker exactly. Pages of 100.

## Rules

- **Fixtures are the specification**, written from Microsoft's pages by another agent. Make the code
  meet them. If a fixture contradicts the page it names, the contract or this brief, correct that
  fixture and add a row to `test/fixtures/CORRECTIONS.md`:
  `| `<operation>/<file>.json` | TADBS05 | <page address, or "contract", or "repository rule"> | <what it says> |`.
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
- A choice you had to make gets one line: `printf '%s\n' '- TADBS05: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14 (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Look hardest at: a campaign type, a status or a budget that is lost without an error; an
account made twice.

## Done when

- `runFixtures` passes for every operation of this step, with `accountOf`
- every status and review word of Q41.809 and an invented unknown one are tested; a budget that cannot
  be read is null; a parent that is needed and missing is refused
- a test shows that every member of the `createAccount` input is sent, refused or named in the note; a lost, an
  empty and a half answer to it all give outcome `unknown`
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

- Creating and changing (TADBS06, TADBS07); criteria (TADBS08); insertion orders, billing (TADB2).
