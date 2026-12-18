# TKNWS11 review: independent review of the whole-track review's repairs

Reviewed on Opus at high; a Fable second look is owed (row added to `autobuild/FABLE_OWED.md`).
Scope: `git diff aac7bd3c..18002aba`. I formed my findings before I read `autobuild/reports/TKNWS11.md`.

No changes needed.

## What I checked

- **F-34 (`packages/server/src/knowledge/extract.ts`, `storeWebsiteFacts`).** The update of a website fact now has `and edited_by is null` and `returning id`. When no row comes back, the fact counts as `kept`.
  - The race it closes is real. `updateItem` and `archiveItem(true)` in `items.ts` take only the row lock (`lockItem` … `for update`), not the knowledge advisory lock. So a person's edit can commit between the store's plain `select` and its `update`.
  - Under READ COMMITTED, PostgreSQL re-checks the update's WHERE against the row's newest version once the person's lock is released. The repair is correct.
  - The reverse order is also safe: the person's `lockItem` sees the new version and answers a conflict.
  - The extraction makes no other write of `knowledge_items`. `sources.ts` removal already repeats `edited_by is null`.
  - The test holds a person's transaction open until `pg_blocking_pids` shows the store waiting, so it is deterministic. It asserts both rows stay as the person left them and the audit shows `updated: 0, kept: 2`.
  - Proof: I reverted the WHERE clause and the test fails (the person's content is replaced by the 12-year text, version 3). With the clause restored it passes.
- **F-35 (`packages/server/src/knowledge/crawl.ts`, `crawlSlice`).** `timeout` and `connect_failed` now count the whole per-call answer limit, as `response_too_large` already did.
  - I checked `packages/egress/src/request.ts`. Both codes can end a call after part of the body was read: the deadline fires, or the response closes before it is complete. `tls` cannot happen once a response exists. The set of codes is therefore right.
  - Over-counting a call that read nothing only ends a slice earlier. The page under way stays queued, so the job still progresses.
  - Proof: I reverted the set and the test fails (8 requests, not 3). With the set restored it passes. Its assertions match its title.
- **No earlier test was weakened.** The test diff only adds two cases and one import (`EgressError` as a value, `withConn`).
- **Finding entries are honest.** I checked F-34 and F-35 in `docs/security/findings.json` and `findings.lock.json`:
  - each `closedBy` names a file that contains its id;
  - the severities (low) and the fix texts match the code;
  - `node tools/checks/findings.mjs --schema`, `--closed TKNWS11` and `--report` all exit 0.
- **`docs/THREAT_MODEL.md` edits outside the track.** Two proof cells were made to name existing test files: the three `*.test.ts` of `packages/records/test/scope-index/`, and the print isolation test without the note inside its backticks.
  - The rows' meaning is unchanged. The edit was needed for the `--schema` Done-when, and it is recorded in DECISIONS and `autobuild/FINDINGS.md`.
  - It edits another track's cells, so it is a possible merge conflict. It is already flagged under "For the chain session" in the step report.
- **Spot-checks repeated.** I removed the guard lines the step report names for cases 5 (`crawl.ts:224`, `if (!checked.ok) return { state: 'off_site' };`) and 11 (`extract.ts:500`, `if (row === null) return;`). Both cases fail (`expected 'failed' to be 'off_site'`; `model calls: expected 8 to be 4`). I restored the lines and `git status` is clean.
- **Sampled points 5 to 7 myself:**
  - `model.ts`: fixed system prompt, page fields neutralised inside one `<page>` block, one forced tool, `maxRetries: 0`, 12 s, 1,500 tokens, 8,000 characters.
  - `runKnowledgeExtract`: billing stage and `countDaily` checked before the call, the last attempt's mark written before it, usage written in a `finally`.
  - `retrieve.ts`: reads only through `getTenantDb` with `tenant_id = $1`.
  - I found nothing beyond what the step reports.
- **Rule 15 and THIRD_PARTY.**
  - No duplicate of code that exists on main: no second fetch, address check, parser, model loop or counter.
  - Nothing copied, so no `THIRD_PARTY.md` row is needed.
  - No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed.

## Commands run

- `pnpm test packages/server/test/isolation/knowledge.test.ts packages/server/test/knowledge`: 7 files, 84 tests passed.
- `pnpm verify`: `verify: ok in 652.5 s`, exit 0 (905 files passed, 17 skipped). A first run was cut off by my own 590 s shell limit with no failing test; I ran it again without the limit.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1560 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 141 of 141; tenant jobs covered 34 of 34)`, exit 0.

## Changes made

- `autobuild/FABLE_OWED.md`: the `| TKNW | TKNWS11 (review) |` row, as the brief asks.
