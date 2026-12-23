# Plan review of track TLFC

Three critics read the plan of 23 December 2026 at commit 9fc80df5 (C: completeness and architecture, D: step design, K: model, effort and cost). Applied the same day. Numbers of steps are the new ones: the import was cut into three
(old 11 is now 11, 12 and 13), so old 12 to 16 are now 14 to 18. 18 steps: 11 Opus high, 7 Sonnet medium, every review Opus high.

## Findings

| Finding | Done |
| --- | --- |
| C1 two imports at once, import beside clean | Applied: try-lock on one session for the whole run of both, the last `put` on the lock's own connection, every file checked by `head` before `ready`, tests for both pairs (TLFCS12, TLFCS13) |
| C2 a partial release becomes `ready` | Applied: `ready` only when every open country is complete, partial runs add up, the open countries are a parameter (TLFCS12) |
| C3 order of the undo | Applied: the new row is inserted first, a unique violation is `already_undone` (TLFCS06) |
| C4 the import holds the key to tenants' files | Applied: `FINDER_S3_*`, no fallback in production, never reads `FILES_S3_*` (TLFCS11); owner lines for a narrow key and for narrowing the app's (TLFCS16) |
| C5 the workflow lacks the tenant database address | Applied: set as `ci.yml` does, asserted in `workflow.test.ts` (TLFCS16); a test with exactly the workflow's variables (TLFCS13) |
| C6, D3 the helper needs a table that comes later | Applied: `finder_catalogues` in TLFCS05, `finder_changes` added by TLFCS06, which now owns the file too |
| C7 `put` and `clean` granted to a role that never uses them | Applied in effect, not by revoking; see "Not applied as written" |
| C8, D8, K3 permission changes need Fable | Applied: one combined review, `autobuild/steps/TLFC-fable-review.md`; TLFCS17's gate asks for its report. TLFCS15 names the handler's cases as the proof |
| C9 the cursor test cannot pass | Applied: checksum over the members, checked first; the square must belong to the search (TLFCS09) |
| C10, D4 `count` is not exact there | Applied: exact without a category or with one that has no children; places without a city are included for radius and postal code (TLFCS08) |
| C11 wrong reason when files are gone | Applied: a kind's `undo` may answer `not_undoable` (TLFCS06) |
| C12 releases never activated stay for ever | Applied: `clean` takes `ready` and `importing` ones older than the active one (TLFCS05, TLFCS13) |
| C13 `index.json.gz` over 4 MiB | Applied: `finish` throws; the row stays `importing` (TLFCS03, TLFCS12) |
| Critic's note: `changes.undo` slightly narrower than the design | Recorded in docs/DECISIONS.md |
| D1, K1 TLFCS15's gate cannot meet its time | Applied: `skip_verify`, with the check of report line and log (now TLFCS17) |
| D2 a lock on the shared database times out other files | Applied: tests of the import have a database of their own; the lock is held for one case, at most 1 s |
| D5, K7 the import is too large | Applied, cut in three, estimates below 770 lines each: store about 470, import with crashes about 750, command with `--if-new` and `--clean` about 620. TLFCS17 stays whole: two measurements against the five of `limits.mjs`, about 620 lines, with a limit of 500 for the tool in its brief |
| D6 `gh api` refused for the licence texts | Applied: `raw.githubusercontent.com`, tag v3.27.0; all three addresses answered 200 |
| D7 two checks that cannot fail | Applied: `kpi:k2` left TLFCS15's gate and `staff.test.ts` of the isolation suite joined it; `ci-workflow` left TLFCS16's |
| D9 an old log passes | Applied: the check fails for a changed file outside `autobuild/` and `docs/` that is newer than the log; tried in a scratch repository. After a review of a build step only the report line counts (K11); in TLFCS17 the log must always be the newest |
| D10 budgets equal to the test limits | Applied: 1.5 s for the invented catalogue, about 2,000 places in most tests, 2 s a crash case |
| D11 two ways to count dropped rows | Applied: SQL follows the order of `toPlace`; invented rows with both faults (TLFCS04, TLFCS10) |
| D12 one entry a line fails lint | Applied: Biome's layout, data files not counted (TLFCS02) |
| D13 the gate misses the permission labels | Applied: `apps/admin/test/staff-catalog.test.ts` in TLFCS06 |
| D14 dependencies and shared files | Applied: TLFCS16 needs TLFCS15; the heading in docs/DECISIONS.md is written; TLFCS01's sentence on `package.json` is corrected |
| K2 the reviewer's instruction refers to itself | Applied (TLFCS17) |
| K4 Fable by escalation | Applied: `models` is haiku, sonnet, opus |
| K5 TLFCS09 on a dearer model | Applied: Sonnet medium |
| K6 TLFCS10's reason | Applied: stays Opus for the memory bound, proven by 300,000 rows under a heap of 128 MB |
| K8 a Sonnet step changes the import | Applied: `--if-new` is in TLFCS13; `places-import.mjs` and its neighbours are protected in TLFCS16 |
| K9 long suites three times | Applied: the builder runs one full verify and the measurement; the gate runs the browser suite, K1, K2, K4 and KLF13 once per state of the code (a mark under `.tmp/tlfc`, void when a file outside `autobuild/` and `docs/` changes) |
| K10 side by side | Applied: next section. TLFCS16 no longer waits for the import's code, only for its usage text |
| K11 a second full verify in four reviews | Applied: they run the isolation and database security suites and `kpi:k2` by name; TLFCS17 runs the full verify |
| K12 too much reading | Applied: TLFCS09, TLFCS17, TLFCS18 name files, blocks and lines |

## Not applied as written

- **C7, the revoke.** The critic asks for `revoke … from erp_admin` on `put` and `clean`. The frozen contract `docs/contracts/tenancy.md` 1.7 gives `erp_admin` `EXECUTE` on every `platform_api` function, and `0001_schemas_and_grants.sql` says the same; a revoke would break that clause for no gain in safety. Instead both functions refuse
  inside everybody who is not a member of the owner's role. The rest of the finding is applied: the client role gets `active` alone, and only `active` joins `contract.ts` and `platform-api.ts`.

Everything else is applied.

## Which steps are independent

`ab.mjs` builds one step at a time, in the order of the plan, and a full `pnpm verify` has the container to itself. While one step is built, a later one whose needs are closed may be prepared in a working tree of its own:

| Group | Steps | Needs closed |
| --- | --- | --- |
| 1 | TLFCS01, 03, 05, 07 | none |
| 2 | TLFCS02, 06, 11, 14 | 01; 05; 03; 03 |
| 3 | TLFCS04, 15 | 01, 02, 03; 06 |
| 4 | TLFCS08, 10, 16 | 02, 03, 04, 05, 07; 01 to 04; 01, 02, 14, 15 |
| 5 | TLFCS09, 12 | 08; 05, 08, 10, 11 |
| 6 | TLFCS13 | 05, 10, 11, 12 |
| 7 | the combined review, then TLFCS17, then TLFCS18 | all |

- No two steps of a group own the same file, apart from added lines in docs/DECISIONS.md, which each step writes only when it is built.
- In a prepared tree nobody runs `pnpm verify`, a KPI or a browser suite while the main tree runs one, and nobody applies a migration to `erp_test` (TLFCS05, TLFCS06) before the main tree has it: the database is shared, and the schema tests of the other tree would see it.
- A prepared step is only a draft: its builder in the main tree takes it over, runs everything under "Commands" and writes the report. Longest chain: 01, 02, 04, 08 or 10, 12, 13, 17, 18.

## The combined review

The track session starts it after TLFCS15 is closed; at the latest before TLFCS17. Its brief is `autobuild/steps/TLFC-fable-review.md` (not a step; `validate` accepts the file). Its last section says how repairs are committed and what happens at 70 % of the week's Fable usage.

## Warnings of `validate`

- *No step of kind "harden":* the security pass is the combined review; the reliability pass is in TLFCS12, TLFCS13 (crashes, two runs at once) and TLFCS17 (real kills).
- *The last step should be "accept":* acceptance is TLFCS17; TLFCS18 only writes documents from its readings.
- *Milestone M3 has 4 steps but no "integrate" step:* its last two steps run on top of the first two and test them together (TLFCS12 reads the files back through the app's reader, TLFCS13 runs the whole command), and TLFCS17 integrates the track.
