# TSEC1S06 · Security register: the finding is F-17, closed by TSEC1S04

## Outcome

The product's register of security findings (`docs/security/findings.json`, shown in
`docs/BUILD_REPORT.md`, "Security findings") holds what this track found and did, so the owner
sees it where every other finding is. Three parts.

**1. The check accepts the step ids of a repair track.** `STEP_ID` in
`tools/checks/findings.mjs` (line 47) takes at most one letter between `T` and the part number,
so `TSEC1S04` is refused. Widen it to up to three letters (`TSEC1S04`, `TFR1S01`); everything
it refused before stays refused (`T001S03`, `T01S3`, `p00S10`, `T01AS05A`, `S091`). Add the two
ids to the comment above it and to the header comment of the file (`--closed <step>`), and to
the accepting lists of `tools/checks/test/findings/findings.test.ts` ("takes a step id of the
MVP or of the chain, refuses the rest" and "is valid for step with every form of step id").

**2. F-17, closed.** One new entry at the end of `docs/security/findings.json`, with the same
fields as `F-03`:

- `id`: `F-17` (if the file already holds `F-17`, take the next free id, add a comment line
  with that id to the header of the test file below, and say so in the report);
- `title`: `A caller's temporary type ran inside SECURITY DEFINER functions as the owner`;
- `severity`: `high`; `boundary`: `Client database role to definer functions`;
- `where`: the four creating files (`packages/db/migrations/platform/0003_platform_api.sql`,
  `0005_billing.sql`, `0007_custom_domains.sql`, `packages/db/migrations/tenant/0003_purge_tenant.sql`);
- `fix`: two or three sentences from `autobuild/SPEC.md`, "The finding" and QSEC1.1, QSEC1.2:
  what PostgreSQL does with `pg_temp`, what a client session could do, and the two rules that
  `0090_functions_search_path_pg_temp.sql` applies in both databases;
- `test`: what the case does (shadows of both forms as each app role, every definer function
  called, no shadow run as another role) and the catalog test
  `packages/db/test/security/definer-functions.test.ts`;
- `step`: `TSEC1S04`; no `reason`;
- `closedBy`: `packages/server/test/isolation/definer-temp-types.test.ts` (its header names
  `F-17`).

The same `id`, `step`, `severity` and `fix` go into `docs/security/findings.lock.json`.

**3. F-18, open, only if `TEMP` was revoked** (`packages/db/migrations/platform/0095_revoke_temp_from_public.sql`
exists). One more entry: `title`: `PUBLIC keeps TEMP on a database the migrator does not own,
and gets it back after a restore`; `severity`: `low`; the same `boundary`; `where`: the two
`0095` files and `packages/db/src/isolation-probe.ts`; `fix`: the privilege belongs to the
database, not to its content, so migration `0095` cannot revoke it where `erp_migrator` is not
the owner and a restored or copied database has it again while the migration is recorded as
applied; nothing reads it on a running database; a later step adds
`has_database_privilege(<role>, current_database(), 'TEMP')` to `pnpm isolation:probe` beside
`create_database`; `test`: the probe reports an app role that holds `TEMP`; `step`: `open`;
`reason`: `second lock only: definer functions no longer run a caller's temporary type (F-17);
the owner revokes it by hand (docs/HUMAN_TODO.md item 3.1)`; no `closedBy`. Its lock entry too.
If `TEMP` stayed (no `0095` file), write no F-18.

Then `node tools/checks/findings.mjs --report --write`: it rewrites the line `- Security:` and
adds the rows of the table in `docs/BUILD_REPORT.md`. Do not edit those by hand, and leave the
sentences other tracks wrote around the table as they are (`docs/HOWTO.md`, "Close a security
finding", steps 3 and 4; `autobuild/CHAIN.md`, rule 8).

## Read

- `tools/checks/findings.mjs` lines 1 to 60 and `findingProblems`
- `tools/checks/test/findings/findings.test.ts` lines 170 to 235
- `docs/security/findings.json`, the entries `F-01` (an open one) and `F-03` (a closed one);
  `docs/security/findings.lock.json`, the first entry
- `docs/HOWTO.md`, "Close a security finding"; `autobuild/SPEC.md`, "The finding"
- `autobuild/reports/TSEC1S04.md` and `TSEC1S05.md` (what was built and decided)

Rule 14 of `autobuild/RULES.md` does not come into play: no new code beyond one pattern.

## Owns

- `tools/checks/findings.mjs` (the pattern and its two comments),
  `tools/checks/test/findings/findings.test.ts` (the two lists)
- `docs/security/findings.json`, `docs/security/findings.lock.json` (the new entries)
- `docs/BUILD_REPORT.md`: only what `--report --write` writes
- `packages/server/test/isolation/definer-temp-types.test.ts`: only a comment line with the
  id, and only if `F-17` was taken
- `docs/DECISIONS.md`: a line `- TSEC1S06: …` at the very end, only if you decided something

## Do not change

- Any other entry of the two JSON files; any other rule of `tools/checks/findings.mjs`; the
  fixtures under `tools/checks/fixtures/findings/`.
- Migrations, `packages/db/src/**`, `packages/server/src/**`, `docs/contracts/**`,
  `docs/THREAT_MODEL.md` (TSEC1S07 adds the row), `docs/HUMAN_TODO.md`.

## Interfaces

- Consumes: the case file of TSEC1S02 (it names `F-17`), the `0090` files of TSEC1S04, the
  decision of TSEC1S05.
- Provides: the ids TSEC1S07 and TSEC1S08 may cite.

## Done when

- `pnpm verify` exits 0 (`pnpm check` runs `findings --report` and the self-test)
- `node tools/checks/findings.mjs --schema`, `node tools/checks/findings.mjs --closed TSEC1S04`
  and `node tools/checks/findings.mjs --report` exit 0
- `pnpm test tools/checks/test/findings` passes, with `TSEC1S04` and `TFR1S01` accepted and
  the five refused ids still refused
- `docs/security/findings.json` holds exactly one finding with `step` `TSEC1S04`: `high`,
  `closedBy` the case file, and that file contains its id; if `0095_revoke_temp_from_public.sql`
  exists, exactly one open finding about `TEMP`, `low`, whose reason cites
  `docs/HUMAN_TODO.md item 3.1`; otherwise none
- `git status --short` shows only paths under "Owns" and your report

## Out of scope

- The row of `docs/THREAT_MODEL.md` and the other documents (TSEC1S07); the track's section
  of `docs/BUILD_REPORT.md` (TSEC1S08).
- Building the probe's check for `TEMP`: F-18 records it for a later track.
