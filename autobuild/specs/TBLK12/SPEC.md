# Spec of track TBLK12: the screens other tracks coded meanwhile, and the end of part 60

Part 60, order 935. Design: `docs/design/part-60.md` (4.10; 9 KB1, KB7, KB8; 11, rule R-B). Steps `TBLK12S01` to `TBLK12S14`. No migration, no online step. Branch `claude/final-build-tblk12`. Needs: `TBLK7` to `TBLK11`, `TUI02`, `TUI03`, `TUI07`, `TUI18`, `TUI23`, `TUI24`.

Words: a *line* is an entry of `tools/checks/blocks-first-allow.json`. A *twin* is the hand-coded view a standard page replaces.

## Where the track starts

- All pieces of the part are in `main`, and the first conversions show how it is done (`docs/HOWTO.md` "Turn a coded page into a standard page", "A staff page without code").
- Tracks that started before `TBLK5` and `TBLK6` built screens as their specs said (rule R-B). Each has a line with `track: "TBLK12"`. Expected by the design: allowed networks, audit log (`TUI02`); privacy, retention (`TUI03`); keys, webhooks with deliveries, scripts installed and runs, and the staff's list of scripts (`TUI07`); channels, templates, knowledge (`TUI18`); portal users, portal address, public links (`TUI23`); offline settings and devices (`TUI24`); checklists, links of actions (`TPREP1`, `TPREP4`); post channels and the list of posts (`TPO1`, `TPO2`); scheduled reports (`TFIG1`); purposes, enquiry rules, numbers for calls (`TSAL15`, `TSAL18`, `TSAL19`); lists around signing (`TSAL11`); messages' settings (`TWRK6`); staff pages that `TBLK11` left.
- The real list is the allow file on the day S01 runs. A screen that comes later is not R-B any more: its own track builds it from blocks.

## Requirements

- **Q60.220 The list.** S01 writes per line: the twin, its suite, its views and operations, which step converts it, or why it stays. At most four pages go into one step. If there are fewer than 27 pages, the last conversion steps fall away; if there are more, S01 adds steps `TBLK12S10a`, `S10b` … of the same shape, and says so in its report.
- **Q60.221 The same, proven first; conversion.** For each page: its suite covers all its twin does and passes before and after with the same assertions; address, access rule, menu place, title and reading ahead stay; the twin and its line go in the same step; `viewCases` for each new view and the comparison of Q60.49 for each operation.
- **Q60.222 The floor.** At the end the allow file has only lines with `stays`, each with one of the reasons of design section 2, and lines of tracks that are being built. From then on `blocks-first` refuses a new line with `track` for a screen that is not named by a spec of a track that started before.
- **Q60.223 Tables for settings.** Each `table` line is looked at once: the values stay where they are; the line says by which bound module or page they are drawn, and becomes `stays`.
- **Q60.224 Reuse, measured.** KB8 is read, and `docs/BLOCKS.md` lists for each general block the pages that use it.
- **Q60.225 The part is told.** `docs/ARCHITECTURE.md` has one section for the whole part; `docs/HOWTO.md` "Blocks first" no longer says "what part 60 adds"; the sentence "Until a track of part 60 is in main" of builder rule 17 and the corrections that are done are listed in the report for the planning conversation, which edits those files.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB1 | 0 to convert except lines of tracks being built; the number of stays is printed | `node tools/checks/blocks-first.mjs --count` |
| KB7 same as before | every converted page's suite passes before and after | the suite named in the step |
| KB8 reuse | `list`, `summary`, `settings`, `layout` on at least 5 pages each; `lines` on at least 1, or the track that brings it is named | `node tools/checks/blocks-first.mjs --count --blocks` |
| KB2 to KB6 | still met | `node tools/perf/module-views.mjs --gate`, `pnpm test packages/blocks packages/runtime` |
| K1, K2, K3, K6 | 0 leaks, 100 %, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

The last hand-coded lists and settings pages look and work like the rest. Nothing they did is gone.

## Frozen clauses changed

None.

## Out of scope

Screens with a reason to stay; screens of tracks that are not finished; new functions on any page.

## Decisions taken by default

- Pages are taken in the order of use: company settings, developers, channels, portal, the modules, staff.
- A page whose track is changing it at the same time is left for the last conversion step.
- A missing function of a block becomes a general setting (rung 2) in the same step.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK12S01 | What is left | test | the list of Q60.220 in the report; missing browser cases. `node tools/checks/blocks-first.mjs --count`, the suites | opus, high | opus, high | Q60.220 |
| TBLK12S02 | Networks, audit log, privacy, retention | build | views, operations, pages, twins gone. Their suites, `pnpm kpi:k1 --gate` | opus, high | opus, high (rights) | Q60.221 |
| TBLK12S03 | Keys and webhooks | build | the same; secrets once. Their suites | opus, high | opus, high (secrets) | Q60.221 |
| TBLK12S04 | Scripts: installed, runs, the staff's list | build | the same | sonnet, medium | opus, high | Q60.221 |
| TBLK12S05 | Channels, templates, knowledge | build | the same | opus, high | opus, high (secrets) | Q60.221 |
| TBLK12S06 | Portal: users, address, public links | build | the same | opus, high | opus, high (rights) | Q60.221 |
| TBLK12S07 | Offline, scheduled reports, messages | build | the same | sonnet, medium | opus, high | Q60.221 |
| TBLK12S08 | Checklists, action links, signing lists | build | the same | sonnet, medium | opus, high | Q60.221 |
| TBLK12S09 | Post channels and posts; purposes, rules, numbers | build | the same | opus, high | opus, high (rights) | Q60.221 |
| TBLK12S10 | Staff pages that are left | build | the same with staff views | opus, high | opus, high (rights) | Q60.221 |
| TBLK12S11 | Break it, and the floor | harden | an agent that did not see the work walks every converted page of the part; the check's last rule; the lines of tables. `pnpm check:selftest`, `pnpm test:a11y` | opus, high | opus, high | Q60.222, Q60.223 |
| TBLK12S12 | Integration | integrate | `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, all figures of the part | opus, medium | opus, high | all |
| TBLK12S13 | Acceptance of the part | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k6 --strict`; K7 read | sonnet, medium | none | all |
| TBLK12S14 | Documents | docs | Q60.224, Q60.225; `docs/BUILD_REPORT.md` | sonnet, medium | opus, high | Q60.224, Q60.225 |

Order: S01; S02 to S10, two at a time where they own different folders; S11 to S14.
