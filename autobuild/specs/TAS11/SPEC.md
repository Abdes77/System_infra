# Spec of track TAS11: keeping a screen as the user's own page

Part 46, the assistant (`docs/design/part-46.md`; read 4.7, 10 ("Needed from part 47")). "It disappears but he should have the option to add as a page." Needs: TAS10 (`ScreenDoc`, `checkScreen`), TUP3 (personal pages, part 47). It does not need the assistant to be in `main`. No migration (4665 to 4669 are reserved).
Step ids `TAS11S01` and on. Branch `claude/final-build-tas11`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- TUP3 is designed by chain B. Needed from it: a procedure that makes a page of the user's own from a title and a block tree with a command id, and rename, remove, list; own pages in the user's own navigation. Its names and shapes win; read `docs/design/part-47.md` and its archive first.
- TAS10: `screens.check`; a screen's blocks are references and filters.
- If TAS1 is in `main`: the actions of part 47 reach the assistant by their rows (`assistant/rules/personal.ts`, class `write`).

## Requirements

- **Q46.200 Keep.** `keepScreen({ screen, title })` in `packages/runtime/src/assistant/keep.ts`: `screens.check`, then TUP3's create with a command id; answers the page's id. Pressed twice: one page.
- **Q46.201 Same blocks.** A test proves that every block of `SCREEN_BLOCKS` with every member `checkScreen` allows is accepted by TUP3 and drawn the same on the page. A difference is repaired in the check of screens, not in part 47.
- **Q46.202 By asking.** "Keep this as a page" uses the same create through the assistant, asked or saved by the switch (it is the user's own); the row exists and one evaluation case covers it. The screen comes from the stored part, never from the model's memory.
- **Q46.203 Nobody else sees it.** An isolation case: a colleague and an administrator do not get the page in configuration, navigation or by id. Documents: `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Same on the page | 100 % of the generated screens of TAS10's suite | `pnpm test packages/runtime/test/assistant` |
| Pressed twice, killed | 1 page | the same with the server suite of TUP3 |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |

## What changes for people using the app

Under an answer screen: "Keep as page". The page is in the user's own navigation.

## Independent review

Step S03, Opus at high effort. The permission change (a personal page) is part 47's and has its Fable review there.

## Frozen clauses changed

None.

## Out of scope

Pages for everybody (the builder); sharing (TAS5).

## Decisions taken by default

- A kept page is a copy: a later change of the conversation does not change it.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| "Keep as page" with a title, and where the page then stands | TUP3's create |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS11S01 | Keep | build | Q46.200, Q46.201. `pnpm test packages/runtime/test/assistant` | opus, high | opus, high | Q46.200, Q46.201 |
| TAS11S02 | By asking | build | Row, evaluation case. `pnpm check`, `pnpm kpi:ai --gate` | sonnet, medium | opus, high | Q46.202 |
| TAS11S03 | Nobody else | harden | The isolation case, a read by an agent as a colleague. `pnpm kpi:k1 --gate` | opus, high | opus, high | Q46.203 |
| TAS11S04 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1,kpi:k2 --strict` | sonnet, medium | none | all |
| TAS11S05 | Documents | docs | The lines of Q46.203 | sonnet, medium | sonnet, medium | Q46.203 |

Order: as numbered. If TAS1 is not in `main`, S02 writes only the row (or leaves it to TAS8's check) and the case goes to TAS1.
