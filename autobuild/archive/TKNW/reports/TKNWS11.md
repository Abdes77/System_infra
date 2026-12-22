STATUS: DONE

# TKNWS11 · Independent review of the whole track

I reviewed the track on Opus at high. I started fresh and saw none of the earlier work. I read the brief, `autobuild/SPEC.md`, design part 37 (sections 2, 4, 5 and 10), `git diff origin/main --stat` and the files the brief names. I read no earlier report.

The review found two defects. Both are low and both are now repaired. Each has a test that fails without its repair:

- **F-34:** a person's edit or archive could be overwritten by an extraction running at the same moment.
- **F-35:** a crawl slice could read past its 16 MiB.

There is no duplicate of code that already exists on main, so there is no MUST. No finding of medium or higher was left open.

## Spot-checks of TKNWS10's attack cases (`packages/server/test/isolation/knowledge.test.ts`)

For each case I removed the line that guards it, ran the case, saw it fail, and restored the line (`git diff` was empty afterwards).

- **Case 4** (a name that resolves to a private address; the source ends `failed`). Guard: `packages/server/src/knowledge/crawl.ts` `robotsFor`, the line `if ('failed' in verdict && host === startHost) throw new CrawlBlocked(verdict.failed);`.
  - Without it, case 4 fails with `expected { …(5) } to match object { …(3) }` on `status: 'failed'`: the source ended `ready`.
- **Case 5** (a redirect to another host). Guard: `crawl.ts` `readPage`, the line `if (!checked.ok) return { state: 'off_site' };` (the gate's `check` of each hop before it is requested).
  - Without it, case 5 fails: `expected 'failed' to be 'off_site'`.
- **Case 11** (extraction events naming B's and C's pages). Guard: `packages/server/src/knowledge/extract.ts` `runKnowledgeExtract`, the line `if (row === null) return;` after `readPage(ctx.db, page)` (the payload ids re-read in the run's tenant).
  - Without it, case 11 fails: `model calls: expected 8 to be 4`.

All three cases assert what their titles say. None needed changing.

## The eight points

1. **Gate policy per crawl.**
   - Checked `siteOf`, `sitePolicy`, `addSource`, `crawlSlice`/`readPage` and the job.
   - The policy names only `siteHosts(host)` (the bare host and its `www.` twin), with `maxRedirects: 0`, `timeoutMs: 5000` and `maxResponseBytes: 2097152`.
   - Every call (pages and robots.txt) goes through the `egress()` gate, wrapped only to apply the slice's limits. The add-time check is `egress().check(site.url, sitePolicy(site))`.
   - I probed `siteOf` together with the gate's check on odd addresses: `*.example.com`, a leading dot, `:8443`, `u:p@` and a trailing dot are all refused or normalised correctly.
   - `node tools/checks/egress-only.mjs`: `egress-only ok: 1965 files read, 646 server files checked for outward calls, 10 allowed`.
   - Found nothing.
2. **Redirects and robots.**
   - `readPage` follows `Location` itself, at most 3 hops (`hop >= MAX_REDIRECT_HOPS` gives `too_many_redirects`).
   - Before each hop is requested, the gate's `check` and the robots.txt rules of that hop's own host are both applied.
   - robots.txt is read once per host per slice and only for a host the policy allows.
   - A gate error or a 5xx on the start host's robots.txt closes the run (`CrawlBlocked`, source `failed` with that code). A 4xx means no rules.
   - The user agent is `VanyreBot/1.0`, and the robots group token is `VanyreBot`.
   - I probed robots-parser with percent-encoding, case, the agent's version and a specific group: all match RFC 9309.
   - Found nothing. The redirect-to-elsewhere-means-no-rules choice is recorded in DECISIONS (TKNWS05).
3. **Slices and limits.**
   - Confirmed: 8 pages a slice, about 14 s (a call starts only while elapsed + 5 s + 1 s fits), 60 pages, depth 3, 300 rows a source.
   - Writes go through `commitChange(ctx.db)` and are refused once `ctx.signal` is aborted, never through `ctx.commit`.
   - The job always moves on: a first page that cannot finish within the slice is recorded `failed`/`timeout`.
   - The last attempt marks the source `failed` before the slice runs.
   - A source left `queued` or `crawling` for 30 minutes counts as dead in both the SQL and the procedure.
   - The daily cap is keyed by `siteHosts(host)[0]`.
   - `again` creates a new queue job with fresh attempts (`packages/jobs/src/run.ts`), so a long crawl never reaches its last attempt by accident.
   - **Defect F-35 (low), repaired.** The byte limit counted the whole per-call answer limit only for `response_too_large`. A call cut off by `timeout` or `connect_failed` after reading part of its answer counted nothing, so a slice could read past 16 MiB. Those codes now count the whole limit (`BYTES_READ_ON_ERROR`).
4. **Quote checks and store rules.**
   - `verifyFacts` keeps a fact only when its quote is on the page, it does not read as an instruction, and its money figures are on the page.
   - It also enforces the table's limits on title, content and quote. With the 84-character key and the 300-character page URL, no table check can break.
   - Manual and import facts win by category and title; any fact wins by its text.
   - The 500 cap is held by the knowledge lock in every write that adds an active fact.
   - Extraction codes stay on the page row.
   - **Defect F-34 (low), repaired.** `storeWebsiteFacts` read `edited_by` and later updated the fact by id alone. A person's edit or archive that committed between the read and the update was overwritten by the crawl's text. The update now repeats `edited_by is null` and returns the row, so PostgreSQL re-checks the newest version after waiting; when no row comes back the fact counts as `kept`.
5. **Prompt text as data.**
   - The page text, title, description and URL appear only inside the one `<page>` block, with `<` and `>` neutralised and the URL's `"` replaced.
   - The system prompt is fixed, there is one forced tool `record_facts`, and `askForFacts` makes one call with no loop of its own.
   - Bounds: 8,000 characters, `maxOutputTokens` 1500, `timeoutMs` 12000, `maxRetries` 0. The adapter change is limited to the track's options.
   - Found nothing. One low observation (in DECISIONS): the known-facts list, which holds the tenant's fact titles, sits outside the block, neutralised and cut to 160 characters.
6. **AI allowance and billing stage.**
   - A `restricted` or `shut` stage marks the page `knowledge_spend_paused` before any call.
   - `countDaily` (the same counter as `ai.ask`) is checked before every call. When it is refused, the page is marked `knowledge_ai_limit` and the model is never called.
   - The last attempt's mark is written before the call.
   - `ai_requests` is written in a `finally` in every outcome, and `ai_tokens` whenever the turn returned tokens.
   - Found nothing.
7. **Tenant scoping.**
   - `coreFacts` and `retrieveKnowledge` read only through `getTenantDb(tenantId)` with `tenant_id = $1`.
   - Both jobs re-read the payload's source and page in `ctx.db` (the run's tenant) and end when they are not found.
   - The ten procedures use `tenantContext(context).db`. Ids of another tenant answer `NOT_FOUND`.
   - The `tsquery` is built only from `a-z0-9` words, each quoted.
   - Found nothing.
8. **What leaves the system.**
   - Answers carry no person id (`edited` is a boolean) and no key or page text beyond `quote`/`pageUrl`, which the contract names.
   - Audit details are hashes, codes, counts and the host.
   - Job failures go through `scrubMessage`. There are no log lines in the track's code.
   - The page text travels only in the `knowledge.page.changed` outbox payload, which the extraction needs.
   - Found nothing.

**Reuse before port.**
- No second fetch or address check exists: the gate's `check` and `request` are the only ones.
- No second robots parser exists (`robots-parser` behind a thin wrapper).
- The page reader runs on the shared `htmlparser2`. The inbox's `htmlToText` was deliberately not reused (DECISIONS, TKNWS01: it drops quotes and blockquotes and returns no links or title), so it is not a duplicate.
- No model loop exists beside `askModel`.
- Usage and rate limits use `countDaily`, `countRequest` and `UsageCounters`.

Other low observations, not repaired and recorded in `docs/DECISIONS.md`:
- A person's title change of a manual fact (which takes no knowledge lock) racing an extraction.
- Two crawl chains on one stale source can pass 300 rows by a little.
- A crawl already under way is not paused by the billing stage.

## Done when

- **`pnpm verify` exits 0.** Run in the background after the repairs:
  - `Test Files 905 passed | 17 skipped (922)`, `Tests 32690 passed | 30 skipped`, `verify: ok in 708.1 s`, `verify exit=0`.
  - `pnpm check` was run again after the last document edits: `check ok: layout, pins, … findings, notify-only, egress-only, …`, exit 0.
- **The three findings checks exit 0** (after `node tools/checks/findings.mjs --report --write`, which wrote `Security: 30 findings, 24 closed by a test, 5 accepted, 1 open (F-18)` and the F-34 and F-35 rows into `docs/BUILD_REPORT.md`):
  - `--closed TKNWS11`: `findings ok: every finding of TKNWS11 is closed by its test`
  - `--schema`: `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`
  - `--report`: `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`
- **`pnpm test packages/server/test/isolation/knowledge.test.ts packages/server/test/knowledge`:** `Test Files 7 passed (7)`, `Tests 84 passed (84)`.
- **Each repair's test fails without the repair:**
  - Without the extended `BYTES_READ_ON_ERROR`, the F-35 test in `packages/server/test/knowledge/crawl.test.ts` fails with `expected [ '/page-0', '/page-1', …(6) ] to have a length of 3 but got 8`.
  - Without `and edited_by is null`, the F-34 test in `packages/server/test/knowledge/extract.test.ts` fails: the person's content was replaced by `"Replacements carry a 12-year workmanship warranty."`, version 3.
- **`pnpm kpi:k1 --gate`** (run in the background): `K1: 0 leaks (1560 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 141 of 141; tenant jobs covered 34 of 34)`, exit 0.
- **`autobuild/FABLE_OWED.md` has the `| TKNW | TKNWS11 |` row:** `grep -c "| TKNW | TKNWS11 |"` returns 1.
- **This report** lists the eight points, the spot-checks and the chain section.

## Repairs (diff of this step)

- `packages/server/src/knowledge/extract.ts`: the in-place update in `storeWebsiteFacts` has `and edited_by is null` with `returning id`; when no row comes back the fact counts as `kept`. Covers F-34.
- `packages/server/src/knowledge/crawl.ts`: `BYTES_READ_ON_ERROR` (`response_too_large`, `timeout`, `connect_failed`) counts the whole answer limit against the slice's bytes. Covers F-35.
- Tests:
  - `F-34: keeps a person's edit and archive that land while the store runs`, in `extract.test.ts`. A person's transaction is held open until the store's update waits on it, which is detected through `pg_blocking_pids`, so the test is deterministic.
  - `F-35: counts the whole answer limit for a call cut off mid-answer…`, in `crawl.test.ts`.
- `docs/security/findings.json` and `findings.lock.json`: F-34 and F-35, `"step": "TKNWS11"`, with `closedBy` set to the test files.
- `docs/BUILD_REPORT.md`: written by the findings script only.
- `autobuild/FINDINGS.md`: one row. `autobuild/FABLE_OWED.md`: one row. `docs/DECISIONS.md`: three lines at the end.

## Deviations

- **`docs/THREAT_MODEL.md`** (not in Owns): `node tools/checks/findings.mjs --schema` already failed on `main` (confirmed on an `origin/main` export). Two proof cells named no test file:
  - "Scoped reads through the record index (track TPERF)" named the directory `packages/records/test/scope-index`. The cell now names its three test files.
  - "Print templates and made files (part 10)" had "(cases 1 to 11)" inside the backticks. The note was dropped and the path kept.

  The rows' meaning is unchanged. This is recorded in DECISIONS and in a row of `autobuild/FINDINGS.md`. It was the only way to make that Done-when item pass without touching `tools/checks/**`.
- **Severities:** both findings are rated low. Neither crosses tenants or the gate:
  - F-34 needs a commit inside the store's few-millisecond transaction.
  - F-35 can pass the slice's bytes by only a few MiB, because each call is still capped at 2 MiB and the slice by time and pages.

## Skipped

None. No live check is involved.

## For the chain session

- `node tools/checks/findings.mjs --schema` fails on `main` because of the two `docs/THREAT_MODEL.md` proof cells above. They are repaired on `claude/final-build-tknw`, and the fix reaches `main` when TKNW merges. Any other track that runs `--schema` before then will hit the same failure.
- Finding ids are one global sequence (`F-34`, `F-35` here). A track merging in parallel that also took F-34 or F-35 will collide (`appears twice`), and one side must renumber at merge, in the findings, the lock, the closing test's id and the build report.
- Not reviewed here, and left to the next track that touches it: the inbox email body's `isHidden` (already in `autobuild/FINDINGS.md` from the TKNWS10 review).
