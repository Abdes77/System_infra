STATUS: DONE

The documents describe what TWS5 built, as added lines only. No code, test, tool or design page was changed.

## Done when

- `Verify: exit 0` below.
- `grep -q '^## One way to read the knowledge base (track TWS5)' docs/ARCHITECTURE.md && grep -q '^## Final build, track TWS5' docs/BUILD_REPORT.md && grep -q 'ai_off' docs/RUNBOOK.md && test $(grep -c '| TWS5 | TWS5S16 |' autobuild/UI_DEFERRED.md) -ge 3`: exit 0.
- `node tools/checks/owner-docs.mjs`: "owner-docs ok: CLAUDE.md, docs/HOWTO.md and docs/RUNBOOK.md are complete", exit 0. `node tools/checks/findings.mjs --report`: "findings ok", exit 0.
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/BUILD_REPORT.md docs/DECISIONS.md`: `58 0`, `31 0`, `11 0`.
- `Deploy:` and `For the chain session:` below.
- `node tools/verify.mjs --only check`: "verify: pnpm check ok", exit 0.

## What was written

- `docs/ARCHITECTURE.md`: the section "One way to read the knowledge base (track TWS5)" after TKNW2's section.
- `docs/RUNBOOK.md`: a row `ai_off` in the table of crawl and extraction codes; items 8 and 9 under the release steps.
- `docs/BUILD_REPORT.md`: "Final build, track TWS5", and one added row `kpi:k2 ... fail` above the older rows.
- `autobuild/UI_DEFERRED.md`: the TWS5 heading with three rows.
- `docs/DECISIONS.md`: eleven lines `TWS5S16:`. The lines for playbook sections (TWS5S13) and for no new index (TWS5S12) were there already.
- `docs/HOWTO.md`: unchanged. Nothing TWS5S14 changed makes "Read the knowledge base" or "Use the knowledge base from a module" wrong.

Reused: the existing documents and their shapes. No outside code was searched (documents only).

## Deviations

- One row beyond the brief in `docs/BUILD_REPORT.md`: TWS5S15b recorded `kpi:k2` as `fail` in `suites.json`, and `report.mjs` reads the first row of a suite, which said `pass`. With the row, that line of its output is gone.
- `node tools/checks/report.mjs` still exits 1 with one line, `suite kpi:k1:selftest result should be "fail"`. The brief expected `kpi:ai`, whose row is there now. The `k1:selftest` entry is main's: it was already in `suites.json` at the merged main 3dc414200 without a matching row, and `origin/main` has added the row since. It arrives with the closing merge, so no copy was written here.
- The rollback line in the runbook says one thing more than the brief: archiving the internal facts does not help a tenant whose setting is not `public`, since the old code does not know the setting.
- The build report also names the two things the brief's "plainly" covers beyond TWS5S15b's readings: the earlier misses of TWS5-SPEED, and the full verify being over the 1,000 s limit of the accept suite `verify`.

## For the reviewer of the acceptance step

The build report repeats TWS5S15b's readings; TWS5S15b had no reviewer. K5 provisioning (3.23 s against main's recorded 1.38 s) and the K6 shell size are stated there as measured.

## Skipped

None.

## Deploy:

Tenant migrations 4540, 4541, 4542 and 4543. No new variable, no start-up check, no online step, no new feature key. Order: the job workers before the web apps (`docs/RUNBOOK.md`, release steps, items 8 and 9).

## For the chain session:

- TSI1: the handler of `knowledge.extract` is `runKnowledgeExtractIfAllowed`; the known facts sent to the model are public ones only; `storeWebsiteFacts` skips a quote that overlaps the quote of an internal fact of the same site, leaves internal facts alone and lets only public facts outrank. Keep all of it.
- TADA: `readBusiness` is not on this branch or `origin/main` 60cd040ec, so it is not swapped. Recipe: `docs/HOWTO.md`, "Read the knowledge base", with `advertisingReader`.
- TLFP: the finder is not on this branch either, so it is not swapped. Same recipe, with `finderReader`.
- TWS4: for texts taken word for word from the facts at `off`, register a second reader without a model (`public`, `toModel: false`).
- TWS11: write the profile with `saveProfile`; ask `mayLeave` before anything goes to a model; `taken_at` is for TWS11 to write; see to the files behind `knowledge_images` after a restore, and add `hidden` to `keepStricterAfterRestore` (TWS5-TWS5S14-4). Read TWS5-TWS5S14a-2 before writing the first `public` fact.
- TWS16: register a reader of its own for files marked internal (`members`, `toModel: true`). `extractReader` speaks to the public and is not for them.
- TAS1 and TAS8: the assistant's action for company facts must run `readKnowledge` with `assistantReader` (list the file in `tools/checks/knowledge-door-allow.json`), not the procedure `knowledge.search`, which answers a person's screen and gives internal facts at every setting. The design of part 46 names the procedure.

## Verify

Verify: exit 0 in 2473 s

(2,127 test files passed, 33 skipped; 84,290 tests passed, 62 skipped.)
