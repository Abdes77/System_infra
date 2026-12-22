# TADBS09 · Fixtures: reports, places file, goals, results

## Outcome

The expected requests and answers of the remaining eight operations are written down from
Microsoft's pages before their code exists: reports and places as packed files, conversion goals, and
results with their hashes. You do not write the code.

## Read

- docs/research/advertising-wire-microsoft.md: the headings of the eight operations, "Open points",
  "Corrections to the spec"
- autobuild/SPEC.md: Q41.814 (places file), Q41.816 to Q41.821, Q41.823, "Decisions taken by default"
- the "Settled" list of the briefs TADBS10 and TADBS11 in autobuild/steps/
- packages/ads-wire-microsoft/src/wire.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- packages/ads-wire-microsoft/test/fixtures.ts (the format and the loader), and two folders of test/fixtures as examples

## Owns

- packages/ads-wire-microsoft/test/fixtures/{submitReport,pollReport,downloadReport,placesFileUrl,placesFile,listConversions,createConversion,sendResults}/**,
  test/make-report.mjs, and additions to test/fixtures.test.ts

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track
- packages/ads-wire-microsoft/src/**; test/fixtures.ts, except the one change under "Settled by the orchestrator"; the fixtures of TADBS03a and TADBS03b (a wrong one: correct it with its row)

## Settled by the orchestrator (22 December 2026)

The first attempt stopped at a contradiction of this plan: a fault of `sendResults` answers `ok: true` with
the same error on every sent entry (Q41.820, contract), while the loader took an `error*.json` only with
`ok: false`. The loader is corrected, not loosened:

- In `test/fixtures.ts`, `resultShapeProblems`: an `error*.json` of `sendResults` must have `ok: true`, a
  `value` that is a list with at least one entry, and an error in **every** entry (none applied); an
  `answer*.json` of `sendResults` stays as it is; every other operation stays as it is.
- `test/fixtures.test.ts` proves it: an error file of `sendResults` with one applied entry, with an empty list
  and with `ok: false` is refused, and one with every entry refused passes.
- Rename the five whole-answer faults of `sendResults` to `error-*.json`, contents unchanged where they
  meet the rule. `CORRECTIONS.md` gets the row for `fixtures.ts` with the word "contract".

The rest of the first attempt stands in the working tree: keep it.

## Interfaces

- **Format** as in `test/fixtures.ts` and TADBS03a: `build*.json`, `answer*.json`, `error*.json`, `throws*.json`, packed files as
  `response.base64`; only what differs from the base context, one point per file.
- **`test/make-report.mjs`**: a small script (Node, `fflate`, fixed file time, no clock) that makes the
  zipped reports and the GZip places file, so the same input gives the same bytes; a test in `fixtures.test.ts` makes them
  again and compares. The CSV text is written by hand from Microsoft's page.
- **Hashes** are worked out with another tool than the code uses: `printf '%s' '<value>' | sha256sum`.
  The `note` of the fixture gives the normalised text that was hashed.

Cases that must be there beyond one per kind:

- submit: each of the five levels, a range over a year's end, a zone whose report spelling differs (`America/St_Johns`: `Newfoundland`), one that no list has (`throws`). Poll: running, done, done without
  a link (`null` and an empty text), failed, an unknown word (error). Download: two rows of one day and id (added up), `1,234.56` and `1,234` in every column that can have them, a fraction of
  conversions, only a head (no rows), a byte order mark, `--` and an empty text in `ConversionsQualified` (0) and in `Spend` (`report_unreadable`), a file with `Conversions` in place of `ConversionsQualified` (`report_unreadable`), a foreign `AccountId`, a
  day outside the range, two files in one zip, broken zip, 403 from the store (`link_expired`); `throws` for `http`, another host, a host that only ends alike and
  `{{secret:oauthAccessToken}}` in the address (this one for `placesFile` too).
- places file: active and inactive rows (`Pending Deprecation`, `Deprecated`), narrowed to a country and to a text, a row whose last name is no country (`country` empty, given out under every country), a file that is not packed, a missing column.
- goals: a list with other goal types and a paused goal in it (both left out); both kinds of `createConversion`; a name that another account of the customer has (5317, `conflict`).
- results: click id only; e-mail only; phone only; everything; each refusal of Q41.820; a mix of refused
  and sent entries with a partial error on the third sent one (its place in the input differs); nothing
  left to send (Microsoft's answer is then a fault with 5600, which changes nothing); only a `gclid` (`no_match_key`); the successful answers `[]` and `null`; an answer `{}` without the member (every sent entry class and outcome `unknown`); a fault for all; `valueMinor` null; an e-mail with capitals, spaces, dots and a plus
  sign (`Jo.Example+news@Example.com` is hashed as `joexample@example.com`); one with nothing before the `@` after that; a phone without country code. The phone is `+12025550142`, hashed with its plus sign.

## Rules

- A shape the research document marks `Confirmed: no` gets `confirmed: false` here, with the open part in `note`. `page` is always the page of
  learn.microsoft.com; where Microsoft's client settled the shape (`msads 13.0.31`), `note` says so.
- Work out every expected value by hand from the page and the spec, never by running product code.
- Format with `pnpm exec biome check --write packages/ads-wire-microsoft/test`.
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
- A choice you had to make gets one line: `printf '%s\n' '- TADBS09: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14b (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Recompute every hash with `sha256sum` and compare one fixture per
operation with its page.

## Done when

- `node autobuild/checks/tadb-checks.mjs fixtures <the eight operations>` and `changed` pass
- `pnpm test packages/ads-wire-microsoft` passes; `test/make-report.mjs` gives the committed bytes again
- the report has `Rule 14:` and lists under `Unconfirmed:` every new fixture with `confirmed: false`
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

- Any code under `src`.
