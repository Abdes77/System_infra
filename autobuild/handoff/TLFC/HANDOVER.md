# Track TLFC (part 39, the catalogue of businesses): handover

Written 24 December 2026, 08:25 UTC, while TLFCS23 is being reviewed. Branch `claude/final-build-tlfc-d`, pull request 197.

## Where it stands

- **`bf5b113da` may land as it is.** The run (TLFCS01 to 18) and the repairs TLFCS21 and 22 are built, reviewed and verified: `pnpm verify` exit 0 in 1466 s on a fresh `erp_test`; KLF13 378 ms, KLF13b 0 of 70 files differ. The reading on the stronger model of 9cde6b79..bf5b113da: no must.
- **TLFCS23** is that reading's "should" list (`autobuild/archive/TLFC/steps/TLFCS23.md`). It is on the branch, built and UNREVIEWED, since the commit "TLFCS23: built, not yet reviewed" (reports `TLFCS23A.md`, `TLFCS23B.md`); the full verify has not run on it. While `autobuild/archive/TLFC/reports/TLFCS23.review.md` is missing, `frozen.mjs --reviewed` fails. To land without it: revert that commit; what is left is `bf5b113da` and this file. Its points:
  S1 a missing canary is told by the app and the hand check; S2, S3 the bucket key is also asked for write, delete and old versions under `t/`; S4 environment secrets; S5 the import refuses roles with powers and reads where the driver really connects; S6 bounds in `finder_catalogue_put`; S7 the grants function takes back before `not granted`; S8 the whole truth about a removal, and the owner's question; S9 a removal row can be completed; S10 activate also takes a value of the content; S11 wording of tenancy.md 1.10; S12 THREAT_MODEL (DuckDB beside the secrets); S13 the key is asked inside `runImport` and `cleanReleases`; S14 `site` of a place, into FINDINGS.

## What comes next

1. When TLFCS23 is closed: independent review (Opus high, plants faults, did not see the work), full verify on a rebuilt `erp_test`, push, tell the chain session the head.
2. At "at the head, merge main": a real merge commit, no squash, no rebase. Lists to which both sides added keep both. Then, before any run: for every file that was in conflict read `git diff origin/main HEAD -- <file>` for lines REMOVED from main's side (order 250). `fingerprint` in `packages/server/test/isolation/world.ts` is main's, whole; TLFC never changed it (order 255).
   Seen in a trial merge: conflicts in THIRD_PARTY.md, FABLE_OWED.md, kpi.json, DECISIONS.md, HUMAN_TODO.md, KPI_LOG.md, THREAT_MODEL.md, suites.json, package.json, pnpm-lock.yaml.
   To look at after it: audit and schedule tests need the input `calendarBusy`; main's entries in the lists of limits, field types, restore kinds and connection uses; a fake that is closed gives the shared one back; the ids of the actions in `finder-catalogue.yml` against those of main's `ci.yml`; the number 3902 still free; the lint rule for promises nobody waits for.
3. **Not run since TLFCS21 and 22, so run after the merge:** `pnpm kpi:k1 --gate` (without `--gate` it exits 0 even when red), K2, K4, the whole `pnpm test:e2e`, `node tools/kpi/finder-catalogue.mjs --gate`, and a full `pnpm verify`. Push once. The chain that lands it merges when every job is green.

## Deploy line of pull request 197

- Migrations 3900, 3901, 3902, before the new app. List no removal while an old instance runs: it does not know the list.
- The role `erp_finder_import` by SQL, then as `erp_migrator`: `select platform.finder_import_grants()`, which must answer `granted`.
- Secrets of the import: `FINDER_IMPORT_DATABASE_URL`, `FINDER_S3_BUCKET`, `FINDER_S3_ACCESS_KEY_ID`, `FINDER_S3_SECRET_ACCESS_KEY`. Make them only as ENVIRONMENT secrets of an environment `finder-import` limited to `main`, never as repository secrets (S4).
- The canary `t/finder-canary` lies in the bucket before the first run. All in `docs/HUMAN_TODO.md` 39.TLFC-1 to 39.TLFC-4.

## Not verified

A real bucket (S3's answers to the questions about the key), the hosted database and role, a run of the workflow, an import of the whole real release, `httpfs` on another platform than linux_amd64, old and new app instances against each other.

## Owner question (S8, docs/OPEN_QUESTIONS.md C25)

When a business asks to be removed: is hiding it at once and leaving it out of later imports enough, or must it also be deleted from stored releases and from leads companies already saved? Default: hide at once, leave out of later imports, delete the stored files with the next clean; saved leads are not touched; a lawyer's answer may change this before the catalogue is public.

## Given to TUI19

`finder.removals.list` (`advertising.read`) and `finder.removals.add` (`advertising.manage`), taken back with `finder.changes.undo`; shapes under "Screens owed" in `autobuild/archive/TLFC/reports/TLFCS21.md`. TLFCS23 changes `add` (an answer `inUse`) and `finder.catalogue.activate` (one more required input): see "Screens owed" in `TLFCS23A.md`, which wins.

## Commands to go on

`pg_ctlcluster 16 main start`; `sudo -u postgres psql -c 'drop database erp_test' && pnpm db:setup && pnpm db:migrate --target test`; `pnpm verify`. No run of ab.mjs is open. The check-in trigger of this session is deleted at "done".
