VERDICT: good

Independent review, by reading, of merge commit 2a2e59d3b (main 1f09ff9b0 into track TIMPVN; merge base b069e2035)
and of the track as it lands in main. The reviewer did not see the work. Nothing was run: no test, server, database
or call to Notion.

## Findings

No high or medium finding. Three low ones, all in documents; none has to hold up the merge.

1. **Low. `docs/THREAT_MODEL.md` does not know this source.** The section "Data from a connected platform" (lines 1434
   to 1497) speaks of Pipedrive only: line 1439 "`intake.pipedrive` is off", line 1443 "Every such Pipedrive operation
   is a GET", and known limit 2 (a token sent back in JSON escapes) as open. `docs/ARCHITECTURE.md`, "Reading from
   Notion", sends the reader there. How it fails: a reader does not learn that two operations here are POSTs
   (`/v1/search` and `/v1/data_sources/{id}/query`), nor that limit 2 is closed for Notion (`cleanSecrets`). The code is
   right. Repair: two or three sentences there.
2. **Low. `docs/DECISIONS.md` contradicts itself about the contract test.** The TIMPVNS03 line calls
   `packages/api-contract/test/contract.test.ts` "the frozen contract test"; the line "TIMPVN merge" (13070) says "no
   frozen contract". The second is right: the file is not in `tools/contract-frozen.json` and not below `test/contract`.
3. **Low. The same line 13070 says "main's, then measured and run again"** of `autobuild/kpi.json` and
   `docs/acceptance/suites.json`. That is not yet so at this commit: `kpi.json` is main's byte for byte, and in
   `suites.json` only `check:selftest` differs from main, with the track's result from before the merge (25 December,
   10:16:37 UTC). It becomes true only when the closing runs are written into both files; else change the sentence.

## Part 1: the merge

Compared line by line, with counts, against both parents and the base, and with what git alone would have made.

- **`packages/api-contract/test/contract.test.ts`: accepted.** Decided: it holds main's three new keys
  (`advertising.text`, `finance.tax`, `lifecycle.auto_delete`) and this track's `intake.notion`. The list equals
  `packages/config/src/features.ts`: 97 keys each, same order, none twice. The title names the same new keys in the
  same order. Only added entries, no assertion removed or loosened.
- Every file changed by one side only is that side's, byte for byte. No file is missing and none is extra.
- `features.ts`, both catalogs, `.env.example`, `docs/HOWTO.md` and `docs/HUMAN_TODO.md` were joined by git without a
  conflict and are untouched since. The two catalogs parse, hold the same 3,062 texts, and have no name twice.
- `ARCHITECTURE.md`, `BUILD_REPORT.md`, `DECISIONS.md`, `KPI_LOG.md`: main's text whole, then the track's block once;
  no line of either side lost or doubled, no conflict mark left. The only new line is the decision about the merge.
- `kpi.json` drops the track's own K6 reading (71.8 ms, 319.82 kB); it stays in `KPI_LOG.md` and `BUILD_REPORT.md`.
- `suites.json`: 93 suites, each once. `tools/contract-frozen.json` is main's, unchanged (54 files). Main's own record
  of `frozen:reviewed` says 53, so that text was already old in main.
- Archive: `autobuild/specs/TIMPVN/SPEC.md` is the only file gone, and it is in `autobuild/archive/TIMPVN/`. No other
  track's file was moved, changed or deleted.
- Tests: against main only the contract test and the two registry tests change (one key more in each); the rest is
  new. Against the track, all test changes are main's.

## Part 2: what main changed meanwhile

- Nothing changed in `packages/server/src/connectors`, `packages/egress` or `packages/server/src/intake/sources`. New in
  `intake` is `learned/format.ts` (learned profiles), which names no source and no vendor.
- `procedures/csv-import.ts` changed how formula signs are neutralised in our own export and import. No source uses it.
- `packages/jobs` and the lifecycle work changed (sleeping databases, automatic deletion); the track has no job, no
  table and no procedure, so no register of tables, jobs, procedures or restore treatments needs an entry.
- Key lists: `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts` leave out everything that
  starts with `intake.`, so the new key needs no line. `isolation/world.ts` grants every tenant key on purpose.
  `STAFF_ONLY_FEATURES` is rightly without it. Main's new feature tests count `advertising.*` keys only.
- The lists of connectors and of sources, with their tests, hold `notion` once, in order of registration.
- TIMPVH is not in main, so there is no `sources: ['import']` to set yet. Until it is, a workflow step of a workspace
  that has the key could call the reading operations; `HUMAN_TODO.md` TIMPVN-5 already makes TIMPVH a condition.

## Part 3: permissions and isolation

- **Off for everyone.** `intake.notion` is in no plan (the `standard` plan is a fixed list of eight), no template and no
  seed. `openSource` and `callConnector` both refuse without it. Nothing in the app starts a read.
- **No other host or path, no write.** One function builds every request; the host is the constant `api.notion.com`,
  and the connector's fixed host bounds the gate again. Ids must be UUIDs. A property id cannot hold a bare `/`, `?`,
  `#` or `&`, nor decode to a `.` or `..` part. A cursor is JSON in a POST and encoded in a GET. Unknown inputs are
  refused. The gate follows no redirect unless told to, and this connector does not tell it. The two POSTs go to the
  search and query paths with bodies made member by member.
- **The token** is a placeholder that only the gate fills. Answers are cleaned as bytes, and again after they were read
  (`cleanSecrets`), which covers JSON escapes; the next cursor is checked again after that. Call records hold the path
  without its query; audit rows hold source, status and code. Refusals go by status alone; logs name only the class of
  an error. Known and written down: a token the vendor splits over two texts, or sends with U+0000 inside, is joined
  in a cell. Only the vendor or somebody who already has the token can do that.
- **Tenants.** The new files keep no state between questions: only constants at the top, no cache, and no expression
  that remembers a place. Our own fields are copied for each table. Cursors hold ids, times and counts, are checked
  strictly, and are used only with the token of the connection asked, so another tenant's cursor opens nothing.
- **Live test.** Three locks before any database or request: the token, the item TIMPVN-1 ticked with `Answer: yes`,
  and `ERP_LIVE=1`. TIMPVN-1 is unticked today, so it cannot run. Note: the head of the file says `pnpm verify` never
  calls Notion "whatever stands in the shell"; that does not hold for a shell that sets `ERP_LIVE=1` itself, but the
  other two locks must be open as well.

## Not checked

- No test, check or build was run; whether the merged tree passes is for the full run now going on.
- The new test files and the made-up Notion were not read in full, only searched; the live test was read whole.
- Whether Notion behaves as its pages say, and the words of its terms.
- Main's own changes outside the areas named in part 2 were seen as a list of files, not read.
