# Plan review: TUI01, part A

23 December 2026. Three critics who had not seen the plan being made: C completeness and architecture, D step design, M model, effort
and cost. The track session ruled which findings to apply; each was checked against the code before the plan was changed.
The plan went from 8 to 9 steps: pictures and layout repairs are a step of their own (D12).

## Applied

| Finding | Checked in the code | Done |
| --- | --- | --- |
| C1, C2 A hand-kept index with `merge=union` | Right: Biome refuses unsorted exports (`organizeImports`), so a union merge fails lint | No index at all, so nothing is generated either: a module registers its entries in its own handler file, which `procedures/index.ts` imports already (static imports; the hosted bundle uses `ignoreAnnotations`, so the calls stay). S01 tests two branches merging cleanly and passing lint, and that the hosted bundle holds the entries |
| C3 A locked module whose page exists | Right: a page without `body.feature` stays in the configuration, one with it is dropped with its menu item (`resolve.ts` 699) | Locked entries carry `pageId` (S02); `menuOf` puts the lock in the item's place, nested too (S03); `/p/<id>` shows the module page (S04). Both kinds of page are tested. For a dropped page only its id is read, from the member's own configuration resolved with the feature added |
| C4 "Off because of the trial" | Right: `BillingState.trialFeaturesOff`, applied by `allowance.ts` | `locked: 'plan'` or `'trial'`; "switched off by staff" says nothing. A menu lock is tested through `me.get` and `shell.module`. The S02 and S08 reports say that no real menu module is locked yet |
| C5 Pages under another one, a member's own page, parameters | Right: `/settings/staff-access` has no entry of its own | A screen file may export `entry` or `access: 'member'`; `$id` in the file name is a parameter. `/settings/staff-access` moves there as the second example |
| C6, M2, D12 Reviews on Fable | `COORDINATION.md` section 13, item 1 | Fable at high on S02 and on S04; the S04 review covers the whole client half. Above 70 % usage: Opus at high and a line in `FABLE_OWED.md`. S07's repairs have an Opus review, who sees what is protected there; S08 repairs nothing |
| C7, C8 Icon map | Right: only `@erp/ui` declares `lucide-react` | Names in `@erp/config`, pictures in `@erp/ui`, one type for both, so a missing icon does not compile; 60 to 80 names, at most 8 kB; HOWTO part 2 |
| C9 Company-made roles | Right: the template pages name their roles (three, or admin alone) | Page and menu item `today` have no `roles`; server test and `builder-roles.spec.ts`. A block without the right shows the text it shows today and asks for no record |
| C10 Two "Settings" | Right: the template's group `nav_settings` | Rule 4 of `menuOf`: an item with the same label joins the shell's entry, on every template version. The template rename is dropped, so `crm.spec.ts` and `templates.test.ts` keep that part. Rollout of Today in the `Deploy:` line (S08) and the build report (S09) |
| D11 Upgrade test | Both files exist | `crm-upgrade.test.ts` and `crm-template-reach.test.ts` in S06's check, plus a test of this upgrade |
| C11 The member's own menu choice | Right: BRIEF.md 6.3 | DECISIONS line in S03; the sentence about TUP1 is gone |
| C12 Shape of `own` | Read in `origin/claude/part-47-design`, section 5 | `PersonalOrder` for the container `root` with part 47's placing rule; test with an item added later |
| C13 Rights by record type | `ctx.policy.types` is keyed by type id, `ctx.schema` has the keys | `ShellRight` takes `{ type, action }`; the case "type does not exist yet" is written down; the billing user sees every lock |
| C14, D9 `me` without `shell` | Right: the device copy seeds an older `me` | "Not known yet": the gate fetches `me.get` anew first; test with a warm start on `/settings/connections` |
| C15 Test of S02 | Right: two workspaces differ in more than records | The same workspace before and after records were added, with a strict output schema |
| D1 Tests that assert the old address | Every line read; all are right | Named in S06 with their lines, in "Owns" and in the check; two helpers, one of them for the gallery |
| D2 A dead entry between S03 and S04 | Right | `me.shell` is handed over in S04 only |
| D3 `report.mjs --extras` fails on main | Right: two rows of `test:split`, the first says `fail`, `suites.json` records `pass` (826.5 s, 17 December) | S09 makes one row with the recorded reading and the later failing run in its text |
| D4 `frozen.mjs --reviewed` | Exits 0 on the full clone | Nothing to change; the check stays in S08 |
| D5 K1 and K2 | Yes | `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` directly |
| D6, M9 Every test still ran | `count.mjs --write` and `--compare` exist | S01 takes the baseline on the untouched tree, S08 compares; `tui01-checks.mjs record` refuses a record older than the last change of code |
| D7 Browser time | 2,103 s of 2,400 s on 22 December | One budget of about 60 s for part A; seconds before and after in each report |
| D8 Staff console | `apps/admin` uses the same `AppShell` | `apps/admin/test` in S03 and S05 (and S07), `e2e/a11y/admin.spec.ts` in S03 |
| D10 `builder-gates` | The admin there is the billing user | It proves the buyer's case; "Ask {name}" by component and server tests |
| D12 Pictures | - | S07, with an Opus review; S08 is measurement on Sonnet |
| D13 Splitting S04 and S05 | - | Not split: S04 is one app and its parts share the gate; S05's two parts share the header and the bar |
| M1 S04 on Sonnet | The step is one app now; `packages/builder` is not needed | Written out fully, Sonnet at medium, the other packages protected |
| M3 A reviewer who changes code | The gate runs again after a review | `tui01-checks.mjs report` asks for `Verify: exit 0` in the review report unless it begins with "No changes needed." |
| M5, M12, M13 Reading lists | - | Line ranges for large files; sizes in "The look"; mock-ups drawn to PNG in the run of the pictures |

## Not applied (ruling of the track session)

M6, M7, M8, M10, M11: they asked to run a test, check, suite or review less often. Nothing is run less often. Time is saved by running
independent commands at the same time and the narrow command before the full one (`steps/TUI01A-DESIGN.md`, section 7).

## Warnings of `ab.mjs validate`

- *no step of kind "harden"*: the security question of this part is who sees what of what he may not use; it is judged by two reviews on Fable (S02, S04) and by K1 and K2 in S08.
- *the last step should be kind "accept"*: the documents come last on purpose, because they quote the readings of S08; they change no code.
