# Spec of track TBLK7: the settings pages for people and organisation, made of blocks

Part 60, order 935. Design: `docs/design/part-60.md` (4.2, 4.6 to 4.9; 5; 7; 9 KB7). Steps `TBLK7S01` to `TBLK7S13`. No migration, no online step. Branch `claude/final-build-tblk7`. Needs: `TBLK4`, `TBLK5`, `TBLK6`, `TUI01`. It may run beside `TBLK8` to `TBLK11`.

Words: a *standard page* is a configured page that ships with the app: `apps/client/src/pages/<name>.json`. Its *twin* is the hand-coded view it replaces.

## Where the track starts

- The pieces: module views (`TBLK2`), operations (`TBLK3`), standard pages and the block `settings` (`TBLK4`), `list` with sources and actions, `layout`, `f.pick` (`TBLK5`), `summary` (`TBLK6`). In place already: views `members.all`, `members.invitations`, `members.seats`, `roles.all`, `people.all`; operations `members.invite`, `.setRoles`, `.remove`, `.revokeInvitation`.
- The twins, in `apps/client/src/views/settings/`: `members.tsx` (515 lines), `member-org.tsx` (296), `organisation.tsx` (377), `groups.tsx` (440), `staff-access.tsx` (123). Procedures: `members.*`, `org.unitsList`, `.unitSave`, `.groupsList`, `.groupSave`, `.groupMembersSet`, `.membershipGet`, `.membershipSet`, `staffAccess.list`.
- Browser suites: `e2e/members.spec.ts`, `e2e/seats.spec.ts`, `e2e/org-units.spec.ts`, `e2e/a11y/{client,org-units}.spec.ts`. Settings pages read ahead when their menu item is hovered (`apps/client/test/page-data-settings.test.tsx`).
- Other tracks may have changed the twins since this spec was written: the first step lists what each does on the day it starts, and that list is the measure.

## Requirements

- **Q60.120 The same, proven first.** Before a page changes, its browser suite covers everything its twin does (list of S01). The suite passes before and after with the same assertions; only how an element is found may change, and each such change is named in the report.
- **Q60.121 Conversion.** Address, access rule, place in the menu, title and reading ahead stay. The twin and its component tests that test nothing else are removed in the same step, with the lines of `blocks-first-allow.json`.
- **Q60.122 Members.** Page `members`: `summary` of `members.seats`; `list` of `members.all` with search, roles, unit; head action *Invite*; row actions for roles, unit and groups, remove; `list` of `members.invitations` with *Revoke*. Nobody can take the last admin away or give more than he holds: the texts of the refusals stay.
- **Q60.123 A member's place.** Operation `org.setMembership` with picks over `orgUnits.all` and `groups.all`, opened from the row; the values of today are filled in from the view `org.membership` (kind `one`).
- **Q60.124 Organisation.** View `orgUnits.all` in the order of the tree with `depth`; `list` with `indentBy`; operation `orgUnits.save` for new, rename, move, close; a circle is refused in words.
- **Q60.125 Groups.** View `groups.all`; operations `groups.save` and `groups.setMembers` (pick, several).
- **Q60.126 Staff access.** View `staffAccess.entries` (paged); page `staff_access`, reading only.
- **Q60.127 Attack cases.** For each new view the helper `viewCases` of `TBLK2`; for each operation the comparison of Q60.49.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB1 | four addresses fewer to convert | `node tools/checks/blocks-first.mjs --count` |
| KB7 same as before | the four suites pass before and after | `pnpm test:e2e e2e/members.spec.ts e2e/seats.spec.ts e2e/org-units.spec.ts` |
| Opening a page from the menu | p95 at most 150 ms, as K6 | `pnpm kpi:k6 --gate` |
| KB3 | 0 leaks, 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| Lines | the five twins (about 1,750 lines) are gone; new code in `apps/client` at most 100 lines besides JSON | the diff, read by the reviewer |

## What changes for people using the app

The pages for members, organisation, groups and staff access look like every other list: search, sorting, "load more", ticks where many can be handled at once. Addresses and rights are the same. An admin with the builder can make his own version.

## Frozen clauses changed

None.

## Out of scope

New functions for members; role editor (stays, `TUI02`); directory groups (`TUI03`).

## Decisions taken by default

- Where the twin shows something no block can show, the block gets a general setting (rung 2) in the same step, with its default as today; if that is more than a day's work it is written into the report and the twin's part stays with its line, for `TBLK12`.
- What works better in the block than in the twin (sorting, search) is kept, and named in `docs/BUILD_REPORT.md`.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK7S01 | What the pages do today | test | the list per twin (every field, action, refusal, state) in the report; the missing browser cases. The three suites | opus, high | opus, high | Q60.120 |
| TBLK7S02 | Views and operations of a member's place | build | `org.membership`, `groups.all`, `orgUnits.all`, `org.setMembership`. `pnpm test packages/server/test/module-views`, `pnpm kpi:k1 --gate` | opus, high | opus, high (rights) | Q60.123 to 127 |
| TBLK7S03 | Views and operations of units, groups, staff access | build | `orgUnits.save`, `groups.save`, `.setMembers`, `staffAccess.entries`. The same | opus, high | opus, high (rights) | Q60.124 to 127 |
| TBLK7S04 | Page: members | build | `members.json`, route, twin gone. `pnpm test:e2e e2e/members.spec.ts e2e/seats.spec.ts` | opus, high | opus, high | Q60.121, Q60.122 |
| TBLK7S05 | A member's place | build | the row action, `member-org.tsx` gone. `pnpm test:e2e e2e/members.spec.ts e2e/org-units.spec.ts` | opus, high | opus, high | Q60.123 |
| TBLK7S06 | Page: organisation | build | `organisation.json`, twin gone. `pnpm test:e2e e2e/org-units.spec.ts` | sonnet, medium | opus, high | Q60.124 |
| TBLK7S07 | Page: groups | build | `groups.json`, twin gone. The same suite | sonnet, medium | opus, high | Q60.125 |
| TBLK7S08 | Page: staff access | build | `staff_access.json`, twin gone. `pnpm test:e2e e2e/support.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q60.126 |
| TBLK7S09 | Reading ahead, phone, both directions | test | the four pages at 360 points, keyboard alone, `ar-XB`, dark; reading ahead from the menu. `pnpm test apps/client`, `pnpm test:a11y` | sonnet, medium | opus, high | Q60.121 |
| TBLK7S10 | Break it | harden | an agent that did not see the work, with the list of S01 in hand: two admins at once, the last admin, a right taken away, 5,000 members. The suites above | opus, high | opus, high | all |
| TBLK7S11 | Integration | integrate | `pnpm verify`, the three suites, `pnpm test:a11y` | opus, medium | opus, high | all |
| TBLK7S12 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| TBLK7S13 | Documents | docs | `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`; `docs/HOWTO.md` "Turn a coded page into a standard page" | sonnet, medium | sonnet, medium | all |

Order: S01; S02, S03; S04 then S05; S06, S07, S08 beside them; S09 to S13.
