# Spec of track TIMPFV: the bytes of files of connected platforms

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-settings.md` ("the
design" below; section numbers, P and attack-case numbers are its; "core" is
`docs/design/part-40-core.md`). This track fetches the files a connected platform lists. Listing,
storing and attaching exist. Step ids are `TIMPFVS01` to `TIMPFVS06`. No migration; `4021` to `4029`
are free if one is needed. Branch `claude/final-build-timpfv`. Needs: TIMPF and TIMPVW in `main`;
for each platform its client (TIMPVJ, VG, VM, VA, VN, VD, VH, VO, VT, VS, VZ as merged). The chain
rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`. The sources design is
`docs/design/part-40-sources.md`.

## Where the track starts

- TIMPVW fills `intake_source_info`; TIMPF turns its `files` into rows with origin `connector` and ends
  them as `source_refused` until this track gives the bytes.
- `file(ctx, { id })` of `IntakeSource` (TIMPV1) was left to this track. `fetchLink` (TIMPFB) gets a link
  on a named host.
- `callConnector` answers JSON; TINB2 adds `raw`. Operations have at most 15 s and a limit on bytes.
- No platform's download was tried for the design, and no host was checked.
- `docs/design/part-40-vendors/` has a page per platform (branches `claude/part-40-vendors-*` on
  21 December 2026, not read for this design). S01 starts from them.

## Requirements

- **Q40.573 What each platform does.** A table from the platforms' documentation, with the page's address:
  does it give files, through its own host or a link, on which hosts, how long a link lives, which
  scope it needs. A host that cannot be named exactly gives "no files".
- **Q40.577 Getting a file.** `file(ctx, { id })` for each platform of Q40.573, through `callConnector`, or a
  link and `fetchLink` with that platform's `fileHosts`. A link is asked for in the slice that uses it
  and never stored. Refusals, time and the call record as 5.5. A storage host where customers can have
  their own place needs a `pathPrefix`, else "no files".
- **Q40.578 Secrets.** The connection's secret goes only to the platform's own hosts.
- **Q40.579 Limits of the platform.** "Too many requests" waits as the collecting of TIMPVW does; a file
  that fails three times is skipped with its code.
- **Q40.580 The connection ends** in the middle: the run ends with the code of the gate, files attached
  stay, the rest is listed as `source_gone`.
- **Q40.581 Scopes.** A platform whose files need a further scope asks for it only when the person chose
  files; without it the files are left out and the report says so.
- **Q40.582 Isolation.** K1 rows for the new operations; attack cases 69, 70 and 82; 62, 63, 78 to 80 again for each
  platform's hosts.
- **Q40.583 Documents and the whole way.** One platform with a fake server from source info to set-up,
  people, load and files, if TIMPC and TIMPCP are merged; else with files only. The lines of the
  acceptance step, with the second of section 8.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 | whole; cases 62, 63, 69, 70, 78 to 80, 82 refused | `pnpm kpi:k1 --gate` |
| Per platform | against its fake server: 100 % of the listed files end as attached or skipped with a reason | `pnpm test packages/server/test/intake/connected` |

## What changes for people using the app

Nothing until `intake.core`, `intake.files` and the platform's own key are on. Then an import from a
connected platform also brings its files.

## Independent review

Step TIMPFVS05, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPFV points of section 6. New outgoing hosts: the track does not merge without it.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- New platforms. Changes to `connectors/registry.ts` or `call.ts` (`part-40.md` 13.3).
- Listing fields, pipelines, users and files (TIMPVW), and using them (TIMPC, TIMPCP, TIMPF).

## Decisions taken by default

P20 and section 5.5 of the design. A platform client merged after this track adds its own `file` and hosts
by the same rules, with its own review. If a platform's hosts cannot be found, its files are left out;
the hosts are never guessed.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPFVS01 | What exists and what platforms do | build | The table of Q40.573 with sources, in the step's report; which clients are merged | opus, high | opus, high | Q40.573, Q40.581 |
| TIMPFVS02 | Attack cases first | test | `test/isolation/intake-connected.test.ts`, fake hosts | opus, high | opus, high | Q40.582 |
| TIMPFVS03 | Getting files | build | `intake/connected-files.ts`; one operation per platform, `fileHosts`; one commit per platform | opus, high | opus, high | Q40.577, Q40.578, Q40.581 |
| TIMPFVS04 | Ends and limits | test | Q40.579 and Q40.580 at seeded points | opus, high | opus, high | Q40.579, Q40.580 |
| TIMPFVS05 | Harden: independent review | harden | Findings repaired, each with a test; every host compared with its page | opus, high | opus, high | Q40.573, Q40.577 to Q40.582 |
| TIMPFVS06 | Acceptance and documents | accept | The whole way; `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT, HUMAN_TODO, HOWTO ("Give a platform its files"), DECISIONS; the "ready" message with its `Deploy:` line (nothing to do) and the deleted-files reading | sonnet, medium | opus, medium | Q40.583 |

Order: as numbered.
The gates of the build steps are the step's own checks plus `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and the report line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8).
