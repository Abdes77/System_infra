STATUS: DONE

# TWS5S14: Hardening: the attack cases, and the independent review of who may read what

## Built

- `packages/server/test/isolation/knowledge-readers.test.ts`: the 12 attack cases, one test each, titled `TWS5 attack <n>: …`, with a header that lists them. World: A and B (CRM workspaces, the same words, marks of their own), D without `knowledge.core`. The first run took 6.6 s for the tests, set-up aside.
- 10 of the 12 passed at the first run. Attacks 7 and 12 failed and showed three defects, all in `storeWebsiteFacts` of `packages/server/src/knowledge/extract.ts`, all repaired:
  - **F-4540 (medium)**: the quote of a website fact marked internal came back as a public fact when the model cut it shorter or longer. Now a proposed fact is left out when one of the two quotes holds the other as whole words. Case: attack 7.
  - **F-4541 (medium)**: the website removed and added again is a new source, and the old code compared internal facts of the same source id only. Now those of the same site count (host or its `www.` twin). Case: attack 7.
  - **Low, no finding number (row TWS5-TWS5S14-2)**: after a tenant restore a fact kept internal lacks `edited_by`, so the next reading replaced its text. The extraction now leaves every internal fact alone. Case: attack 12.
- F-4541 was first seen by reading the code; the first failing run stopped at F-4540. That the case catches it on its own is shown by the mutation "same source only" below.
- `ai_off` in `packages/i18n/locales/{en,ar-XB}.json`: "The website was read. Its text was not turned into facts, because the setting "What the AI may be sent" is off." Settled in `autobuild/FINDINGS.md` (TWS5-TWS5S14-1).
- `docs/security/findings.json`, its lock, `docs/BUILD_REPORT.md` (by the tool), one row in `docs/THREAT_MODEL.md`, two lines in `docs/DECISIONS.md`, three rows in `autobuild/FINDINGS.md`.

## The cases catch what they are for

I broke the code 13 times, ran the new file each time and restored the code:

| What was broken | Cases that failed |
| --- | --- |
| public readers get every audience (`read.ts`) | 1, 3, 4, 5, 7, 8, 10, 12 |
| a reader known by its key, not by identity (`readers.ts`) | 2, 3, 5, 10 |
| the list of readers not closed | 3 |
| an invalid `ai.sends` counts as `all` | 4 |
| no `toModel` check in `look-up.ts` | 5, 10 |
| `coreFacts` reads as `searchReader` | 5, 7, 10 |
| quotes compared whole only (F-4540) | 7 |
| internal facts of the same source only (F-4541) | 7 |
| the revision counts internal facts | 8 |
| a title in the audit row | 10 |
| no gate before the extraction | 10, 11 |
| no `keepInternalFacts` in the restore hook | 12 |
| only the first of the two guards for a restored internal fact | none |

- The last one is expected: the condition stands twice (when the row is read and again in the `update`, against a write in between), and the second still holds. With neither, attack 12 failed (the first run).
- Some failures of case 10 followed from an earlier case that ended half way and left the setting `ai.sends` behind. The file now clears it after each case.

## Open, not repaired here

- TWS5-TWS5S14-3 (low): a restore to before a website fact was made at all removes the fact and its mark, so the next reading can make it again as a public fact. The audit log holds no text or quote, so the hook cannot tell. Only words of the tenant's own public website can come back.
- By design (`extract-gate.ts`, tested since TWS5S07): a page already being turned into facts when `off` is set is finished. Attack 11 therefore checks every run that starts after the change.
- Another sentence of the site that says the same in other words is still a new public fact. Named as residual in the threat model.

## Done when

Verify: exit 0 in 3081 s

- First full run, 84,284 tests passed, 62 skipped, 0 failed (2,127 files). No code changed after it started.
- `pnpm test packages/server/test/isolation packages/server/test/knowledge packages/server/test/inbox/ai`: exit 0, 97 files, 4,239 tests, all passed (437 s).
- `test $(grep -cE "TWS5 attack [0-9]+:" packages/server/test/isolation/knowledge-readers.test.ts) -ge 12`: exit 0 (12).
- `node tools/checks/findings.mjs --closed TWS5S14`: `findings ok: every finding of TWS5S14 is closed by its test`. `--schema`: `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`. `--report`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`: not run by me, as the brief says; the gate runs them.

Reused: `siteOf` and `comparable` for the repair; the track's test support (`reply-support.ts`, `site.ts`, `support.ts`), `crmWorkspace`, `asTableOwner`, the swap function `RESTORE_SWAP_SQL` with `restoreStagePut`, and the registered hook. No search for outside code: the step is platform-specific.

Deviations:
- Cases 5, 8, 11 and 12 use a small tenant of their own beside the world: a reply turn needs a bound inbox, a crawl a source, a restore replaces all rows of its tenant, and case 8 counts facts.
- Case 12 runs the swap's own database function on staged rows and then the hook, not a whole restore run; whole runs are in `packages/server-admin/test/restore/knowledge-replay.test.ts`.
- `knowledge.page.changed` events hold the text of the public page by design (the extraction reads it from there). Case 10 checks the writes of facts, profile, setting and extraction, and runs no crawl.
- `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` and `autobuild/FINDINGS.md` are changed though "Owns" does not name them all: the findings tool and the rules ask for it.

Skipped: none.

UI deferred: none.
