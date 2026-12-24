# Independent review: TIMPDW merged with T09F

Reviewed on eae18fc81 (merge c9592540f) against `origin/main` 7e4746361, 23 December 2026.

**Verdict: PASS.** No must-fix defect. Four minor findings, none repaired here.

## Findings

1. **Minor, a false count.** `packages/server/src/connectors/uses.ts`, `storedObjects` (the `covered`
   set and the template loop). When the loader refuses the configuration for some other broken entry,
   and the tenant has a sound patch that points a template's data source from connection A to
   connection B, both A and B are counted, although only B is used. Probe: with a readable
   configuration A answers `[]` and B `data_source: 1`; with one unrelated broken workflow beside it
   A answers `data_source: 1` too. It errs on the safe side (a use too many, never one too few), and
   `docs/DECISIONS.md` exempts only objects "the tenant removed or replaced", but no document says
   that a patched object counts under both keys.
2. **Minor, gaps in the tests.** The code is right in each case (shown by a probe), but
   `packages/server/test/connectors/uses.test.ts` stays green when it is broken like this:
   - the template of a refused **draft** is not judged (`pins: draftPins` replaced by `pins: []`, in
     the whole form and in the rows form): U-25 plants published versions only;
   - a template object under a tenant **patch** is treated as replaced (`covered.add(id)` for every
     entry): the use then disappears;
   - an error of the loader other than its two known ones is answered as no use (`throw error` in
     `loadedObjects` replaced by `return []`), for example a pin whose template version is missing.
     This is the promise "never answered as no use", so it is the one most worth a case.
3. **Minor, a merge left-over.** `docs/KPI_LOG.md`: five rows of other tracks stand twice (TADNS09
   KAD6 and K6, TADN K6, TADFS15 K6 and KAD14; lines 1750-1752 and 1754-1755 repeat 1760-1762 and
   1779-1780). `origin/main` has each once. Remove one copy of each.
4. **Minor, a rule not passed on.** D17 says uses are answered only to a person with
   `config.edit.workflows`. `connectionUses` checks no right and neither its comment nor
   `docs/HOWTO.md` says that the caller must. Nothing calls it yet, so nothing leaks today; TIMPD,
   its first caller, has to know.

## What was checked

**The writer.**
- Without `version`: main's `csv-import.ts` was run beside the branch's on a stub store, 40,000
  random cases (mode, id, match field, dry run, `overtaken`, `commandId`, claimed or not, a store
  that throws at any call): 0 differences in answer, error or sequence of store calls. The quota code
  (`rowsToCreate`, `unmatchedValues`), `findMatch`, `holdsValues`, `dryCheck` and
  `imports/start.ts` are unchanged against main.
- With `version`, the same 40,000 cases: never a create; an update only of the row's own id, only at
  that version, only in `upsert`; with a match field no call of the store at all.
- Callers: `writeRow` is called by `procedures/csv.ts` (`importCsv`, never a version) and
  `writeCommandRow`; that one only by `runImport`. Chunks are inserted only by `writeImport`, which
  stores `commandId` and `cells`. No outside input reaches `version`.
- Read: a line with a version in an import with a match field is refused before anything is claimed,
  so `overtaken` and the counts at the end never see it; a replay whose record is gone or hidden is
  `written`; an unreadable record is `not_found` for every version; `conflict` names no field.

**`connectionUses`.**
- Every caller of `readConnection`, `readConnectionByKey` and `callConnector`, every migration and
  the configuration schema were searched for a connection by id or key. Named by: workflow steps and
  their open runs, data sources (key), import schedules, the scheduling link, inbox channels: all
  registered. The only other one is `platform.script_versions.connections`, which `BUILD_REPORT.md`
  names as not counted. `schedule_hook_routes` and `oauth_states` go with their link or sign-in.
- Probes (temporary file, deleted): a sound patch that repoints; a sound and a refused draft on
  template pins, storage 1 and 2; an override with a broken or null body; a stale patch over a live
  template source; a pin that names nothing and a broken template (both throw); a 5,000-deep `input`
  (throws); a connection deleted while in use (`import_schedule` still counted, `data_source` not:
  its key is gone). All as they should be but finding 1.
- One workspace only: each query names the tenant and runs under row security, the configuration is
  loaded by `db.tenantId`, and the key is looked up in the same workspace. The answer holds kind and
  number only; errors thrown hold a template id and version at most.

**Mutations**, each undone, run with the two test files of its part:

| Part | Killed | Survived |
| --- | --- | --- |
| writer (`csv-import.ts`, `records-import.ts`) | 11 of 11 | none |
| `uses.ts` | 8 of 13 | the four of finding 2 (draft pins twice, patch, swallowed error), and the key read without `tenant_id`, which row security stops anyway |

**Tests of others.** Under `packages`, `tools` and `apps` the branch changes no existing test or
check; the four test files are new.

**Documents.** The HOWTO section, the TIMPDW section of `BUILD_REPORT.md` and the last section of
`DECISIONS.md` agree with the code (but for finding 1). Its KPI and `verify` readings were not
measured again.

**Commands** (`pnpm test <path>`, one at a time, after the database was free):

| Path under `packages/server/test` | Result |
| --- | --- |
| `csv` | 11 files, 97 passed |
| `import-schedules` | 9 files, 150 passed |
| `connectors` | 15 files, 310 passed |
| `datasources` | 6 files, 61 passed |
| `limits/import-job.test.ts`, `limits/import-start.test.ts` | 17 and 9 passed |
| `procedures/import-schedules-preview.test.ts` | 11 passed |
| `isolation/import-version.test.ts`, `connection-uses.test.ts`, `limits.test.ts` | 5, 3 and 11 passed |

`tsc --noEmit` of `packages/server` and `biome check` of the changed files: no finding.

## What was not checked

`pnpm verify`, the KPIs (K1, K2, K3), browser tests, the slow import test and the split-database
run, as ordered. Real concurrency of two runs of one import was read, not forced. The store's own
merge (`mergePlan`) was taken as given; the 500 cases of IV-10 exercise it.
