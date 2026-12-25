# Notes for the milestone after TIMPVDS03d and for the merge of main

Read on 25 December 2026, 02:45 UTC, by an independent agent. Finding 2 is already in the brief of TIMPVDS03d. Findings 4 to 10 go into briefs 04, 05a, 05b and plan.json when 03d closes (replan); findings 1 and 3 belong to the merge.

**Track TIMPVD: the merge of `main` before TIMPVDS05a, and an adversarial reading of briefs 04, 05a and 05b**

I read the working tree (with the uncommitted TIMPVDS02 files), origin/main `fccd63fb6`, and the sisters g `2bfd89943`, m `0e8b413b9`, h `c748fc0e1`, n `e655f2ce9`, a `c8fcc737d`, j `847e806d2`.
I ran no test, server, database command or verify. I ran `merge-tree` and small scripts in the scratchpad. The merge trials left some unreferenced git objects.

## 1. What changed, and what it does to us

### On main since `b069e2035`

Nothing changed in `intake/sources`, `src/connectors`, the kit, its cases or the i18n catalogs. There is no new required member, no new kit case and no notice rule. The changes that touch us:

- **`features.ts`**: `advertising.text` was added at the end. It **conflicts** with `intake.monday`.
- **`contract.test.ts`**: the title and the last key **conflict**. Merged title: `…advertising.linkedin and advertising.managed, then the ad text key advertising.text, then the import key intake.monday, re-exported unchanged from @erp/config`. Merged list: `'advertising.managed', 'advertising.text', 'intake.monday',`.
- **`pnpm-lock.yaml`** (`graphql` beside `get-east-asian-width`) and **`docs/DECISIONS.md`** **conflict**.
- **`pins.mjs` and `pnpm-workspace.yaml`** merge cleanly.

### On the sister branches

| Branch | Change | Effect on us |
|---|---|---|
| g `call.ts` | What an operation read is cleaned once more, also of the secrets the request sent. A token in `\u` escapes becomes `[secret]`. | No signature changes, and by reading `monday-connector.test.ts` stays green. Comments and any test that pins the old limit go stale (findings 5, 6). |
| g, m catalogs | Each adds its own block `connectors.importNotices`. | Finding 2 |
| m `microsoft-notices.test.ts` lines 175 to 184 | **New rule for every source:** each key of `importNotices` (less `_one`) must stand as `'code'` in a file of `src/intake/sources`. | Our literal `NOTICE_CODES` satisfies it, if written with single quotes and with no text for a code no longer given. |
| h, built (S01, S02) | A third form of `hosts`, `shownHosts`, `accountHostFits`. | Nothing: `{ fixed: [...] }` is unchanged, and `account-today.test.ts` walks its own JSON, so a new connector needs no entry. |
| h, planned (S06) | `ConnectorOperation.sources`, and `run.ts` reads the code from `readError`. | Findings 3 and 5 |
| a `kit.ts` | Optional `SourceFake.cursorNames`. | Nothing: it looks at query names only, and we send POST bodies. |
| j | `graphql` 16.15.0 | Finding 1 |
| g, n, j | One line each after `pipedrive` in `types/index.ts`, `KEYS` of `connectors/registry.test.ts` and both catalogs. | Plain conflicts: keep both. |
| m | Its lines stand at the end of those lists. | No conflict there with us. It does conflict in `features.ts`, `contract.test.ts`, `docs/DECISIONS.md`, `docs/BUILD_REPORT.md` and `autobuild/FINDINGS.md`. |
| g, m | They also add lines to `src/intake/sources/index.ts`, `test/intake/sources/registry.test.ts`, `connectors/locales/en.json`, and `.env.example` after `INTAKE_PIPEDRIVE_TOKEN=`. | Our later steps add there too: expect conflicts, keep both. |

## 2. Findings

**1. MUST: two versions of `graphql` merge without a conflict and break the install (if TIMPVJ lands first).**
- The merged `pnpm-workspace.yaml` has `graphql: 16.15.0` (line 47) and `graphql: 17.1.0` (line 134). pnpm 10.28.0 answers `duplicated mapping key`; I tried it on a small copy.
- The merged `pins.mjs` has `graphql: '16'` (line 53) and `'17'` (line 190). Biome reports `noDuplicateObjectKeys` for such a pair.
- **Do:** delete Jobber's two lines and their comments, keep `graphql: 17.1.0` and `graphql: '17'`. Make our comments read `the monday.com and Jobber fakes`, run `pnpm install`, and add a DECISIONS line.
- 17.1.0 is safe for Jobber as far as I tried. All 57 of its documents validate under both versions, and its fake gave byte-equal answers to the 21 requests my script could build. Its own tests were not run.

**2. MUST: `connectors.importNotices` can stand twice in `en.json` and `ar-XB.json` without a conflict.**
- Proven for g + m: `en.json` merges cleanly with blocks at lines 2696 and 2787. `JSON.parse` keeps the last one, so the other track's texts vanish.
- **TIMPVDS03d**, "Owns", after "added keys only", add: `one block importNotices only, directly after the last vendor group and before "menu"`.
- **At the merge:** `grep -c '"importNotices"'` must give 1 in both files. Join the blocks into one, keep main's text for a code both have, then run `pnpm i18n:test-language`.
- g, m and our table share no code today. n and j have no notice texts yet.

**3. MUST: when TIMPVH S06 is in main, our seven `import_*` operations need `sources: ['import']`.**
- Its test P03 walks `connectorTypes()` and wants exactly `['import']`. Its brief names only TIMPVG and TIMPVM.
- 05a protects `packages/server/src`, so this belongs in the merge.
- In `types/monday.ts`, function `ask`, after line 658 (`` labelKey: L(`operations.${key}.label`), ``) add:
  ```ts
  ...(key.startsWith('import_') && { sources: ['import'] as const }),
  ```
- `current_user` stays open, because the connection test calls it. If TIMPVMD lands first, tell TIMPVH: "TIMPVD (types/monday.ts) too".

**4. MUST: the K6 check of 05a can fail right work.**
- It compares our shell with K6 in the `autobuild/kpi.json` of the merge base. That file lags: at main `72a6fb265` it said 319.4 kB, while `docs/KPI_LOG.md` of the same commit also holds 321.44. TIMPVM logged 321.34 and its `kpi.json` still says 319.4.
- After g or m lands, their texts would count as ours. The `connectors` texts alone, gzipped, grow by about 1.26 kB for g and 0.60 kB for m.
- **In check 6 of 05a** replace `const was=JSON.parse(git('show',git('merge-base','origin/main','HEAD').trim()+':autobuild/kpi.json')).K6;` with
  `const main=JSON.parse(fs.readFileSync('.tmp/mo-shell-main.json','utf8'));if(main.commit!==git('merge-base','origin/main','HEAD').trim())throw new Error('.tmp/mo-shell-main.json is of another main');const was={value:main};`
- **In 05a, "Readings"**, replace "The gate compares the shell with that of `git show …:autobuild/kpi.json`" with: `The gate compares the shell with main's own, built at the merge base by the chain session with pnpm bundle:report in a worktree and kept in .tmp/mo-shell-main.json as {"commit","shellKb"}`.
- SPEC says "not worse than at the start" and the brief allows 2 kB more. I found no DECISIONS line for that allowance; add one.

**5. MUST: TIMPVDS04 may pin three gaps that the sisters close, in a test file 05a protects.**
- Token in `\u` escapes: closed by g.
- `import_*` from a workflow step: closed by h S06.
- HTTP 429 seen by status only: closed by h S06. After it, a 429 with `DAILY_LIMIT_EXCEEDED` is `quota_spent`, and one with a nearly full budget is `too_large`.
- HARDENING_LIST row 30 ("stays a known limit of the threat model") and row 15 ("With 429 the runner sees only the status") invite such tests.
- **Add to TIMPVDS04 under "beyond the list":**
  `- three gaps are closed by sister tracks: a token in JSON \u escapes (TIMPVG, call.ts), an import_* operation called from a workflow step, and the code of a refusal with HTTP 429 (both TIMPVH). Name them under "Known limits:". No test may expect the open state through the runner or callConnector: it would go red at the merge of main. Test the connector's own readError and build instead`

**6. MUST: 12.TIMPVD-5 leaves out one of the two conditions the connector's head names.**
- `types/monday.ts` says "Two more must be gone before the feature is granted to anyone": the `\u` escapes (TIMPVG) and the workflow gap (TIMPVH). 05b names only TIMPVH, and says "until then" even if it has landed.
- **Replace the item with:**
  `12.TIMPVD-5 before the key is granted to a customer: TIMPVH is in main (without it a workflow step can call an import_* operation), TIMPVG's change of call.ts is in main (without it a token sent back in JSON \u escapes reaches a page), and the API-Version constant is one the vendor still serves (2026-10 leaves "current" on 15 January 2027). Look in main and write for each of the two tracks whether it is there today`
- Add `'TIMPVG' 'TIMPVH'` to the word list of check 1 of 05b.
- The merge must also correct the head comment, since neither 05a nor 05b may touch `src`.

**7. SHOULD: wrong KIMP figures pass the gate of 05a, though its reviewer is told to see them go red.**
- Check 7 only asks that a row exists. Only K6 is compared.
- **Add this check** (tried on made-up rows: right passes, one digit off fails):
  ```
  node -e "const fs=require('fs');const k=JSON.parse(fs.readFileSync('.tmp/intake-sources/monday.json','utf8'));const f=(x)=>x.toLocaleString('en-US');const want={KIMP20:['100 % ('+f(k.rows)+' rows read, 0 missing, 0 repeated; '+f(k.pages)+' pages, '+f(k.stops)+' stops)'],KIMP21:['0 requests other than GET','badRequests 0, badBuilds 0'],KIMP22:['0 planted secrets found ('+f(k.planted)+' planted)']};const log=fs.readFileSync('docs/KPI_LOG.md','utf8').split(String.fromCharCode(10));const bad=[];for(const [id,texts] of Object.entries(want)){const row=log.filter((l)=>l.includes('| TIMPVDS05a | '+id+' |')).at(-1)||'';for(const t of [...texts,'fake only: monday.com was not called'])if(row.includes(t)===false)bad.push(id+' lacks: '+t)}if(bad.length){console.error(bad.join('; '));process.exit(1)}"
  ```
- **Brief, "Readings", add:** `in the words of the TIMPV1S09a rows of docs/KPI_LOG.md`.

**8. SHOULD: nothing in 05a proves that main was merged, or that the closing run came after it.**
- Check 12 only wants a run later than the last TIMPVDS04 commit.
- **In check 12**, before `if(/^Verify:`, add:
  `const m=Number(require('child_process').execFileSync('git',['log','-1','--first-parent','--merges','--format=%ct'],{encoding:'utf8'}));if((j.startTime>m*1000)===false)bad.push('the run is older than the merge of main');`
- **New check:** `test "$(git merge-base origin/main HEAD)" != b069e2035d6d9f1ce5a3ecde15fcf144e3bffd26 || { echo 'main was not merged'; exit 1; }`

**9. SHOULD: the live test cannot do what it is asked through the runner, and its skipping is not checked.**
- `askSource` and `readPage` do not give `items_count`, the vendor's cursor, one group by itself, or the `key`s of leaf items.
- **Brief:** change "It reads through the real runner" to `It reads through the real runner, and through callConnector with source: 'import' (import_fields, import_page, import_children) for what the runner does not show`.
- Check 1 passes for any file that exits 0. **Replace it with:**
  `mkdir -p .tmp; env -u INTAKE_MONDAY_TOKEN pnpm test:live intake-monday > .tmp/mo-live.txt 2>&1; s=$?; cat .tmp/mo-live.txt; test $s = 0 && grep -qF 'live intake-monday: skipped, INTAKE_MONDAY_TOKEN is not set' .tmp/mo-live.txt`
- Put that exact line in the brief.

**10. SHOULD: two gates accept wrong text.**
- **TIMPVDS04, check 4:** `grep -qF 'Open at high: 0'` also matches "`Open at high: 0` cannot be written". Take the phrase out of the loop and add `grep -qxF 'Open at high: 0' autobuild/reports/TIMPVDS04.md || { echo 'not open at 0'; exit 1; }`.
- **05b, check 1:** no `Confirm:` line is asked for, though the brief wants one for each item. Add `test "$(grep -c 'Confirm:' .tmp/mo-todo.txt)" -ge 6 || { echo 'an item has no Confirm: line'; exit 1; }`.

The headings, sections, review branch and `accept:run` suite ids I looked up from these three briefs exist. `docs/acceptance/suites.json` is the right output path. Files that later steps create could not be checked.

## 3. At the merge of main, in order

1. Before TIMPVDS04 starts: correct briefs 03d, 04, 05a, 05b and their checks (findings 2, 4 to 10).
2. After TIMPVDS04 is closed, between two steps: `git fetch origin`, then see which sisters landed (`git log --oneline HEAD..origin/main -- packages/server/src/intake packages/server/src/connectors`).
3. `git merge --no-ff origin/main`, no squash. Main's lines first, then ours, in `features.ts`, `contract.test.ts` (title and list in the same order), `types/index.ts`, both `registry.test.ts`, `intake/sources/index.ts`, `connectors/locales/en.json`, `.env.example` and `docs/DECISIONS.md`. Keep main's `autobuild/kpi.json`.
4. Look for clean merges that are wrong: one `graphql` line each in `pnpm-workspace.yaml` and `pins.mjs`, one `importNotices` block in each catalog.
5. Take main's `pnpm-lock.yaml`, run `pnpm install`, then `pnpm i18n:test-language`.
6. If TIMPVH S06 is in: add `sources: ['import']` in `ask`. If g or h is in: correct the head of `types/monday.ts` (the 429 limit, the two "must be gone" points), and `monday.ts` if it repeats them.
7. For each file that was in conflict, read `git diff origin/main HEAD -- <file>`: no line of main's may be gone.
8. Run typecheck, lint, check, then the tests of `packages/server/test/intake/sources`, `packages/server/test/connectors` and `packages/api-contract/test/contract.test.ts`. Repair here, inside the merge: 05a may not touch `src` or tests.
9. Commit and push. Build main's shell in a worktree at the merge base and write `.tmp/mo-shell-main.json`.
10. Start TIMPVDS05a. By COORDINATION section 3, main is merged once more only when the pull request is at the head of the lane. Repeat steps 3 to 8 then, because more sisters may have landed.
