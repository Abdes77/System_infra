# Spec of track TAS4: answers as a screen

Part 46, the assistant (`docs/design/part-46.md`; read D14, 4.6, 9 (KAS14)). "Sales of this week" is answered with the figure and the chart that show it, built from the existing blocks. Needs: TAS1 (the assistant), TAS10 (screens: checked, drawn). Keeping a screen is TAS11, sharing it TAS5. No migration (4660 to 4664 are reserved).
Step ids `TAS4S01` and on. Branch `claude/final-build-tas4`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- TAS10: `screenTools` (`get_blocks`, `show_screen` with check, dry run and one repair), `ScreenDoc`, `screens.check`, `AnswerScreen`; feature `assistant.screens`.
- TAS1: `registerAssistantTools`; `AnswerPart`; the answer's parts are stored with the conversation (T13D, `ai_messages.parts`) and removed with it; `packages/server/test/ai-eval/cases/assistant/`.
- T13D's `show_record`, `show_table`, `show_chart` stay for small answers in the text.

## Requirements

- **Q46.90 The part.** `AnswerPart` gains `{ kind: 'screen', screen: ScreenDoc }`, at most one an answer; stored as references only. A client that does not know the kind leaves it out.
- **Q46.91 The tools** are registered with `assistant.screens`; the instructions say when a screen helps (several figures, a comparison, something to look at) and when a sentence is enough. `get_blocks` is asked for when needed, so its text costs nothing otherwise.
- **Q46.92 Temporary.** The screen is shown to the user who asked and to nobody else; it goes with its conversation. Drawing it again asks `screens.check` first; what the user may no longer see is gone, with the count.
- **Q46.93 Going on.** "Only for Sweden" changes the last screen: the model gets the screen's document again from the stored part, not from its own memory, and answers with a whole new one.
- **Q46.94 Time.** Periods are given as filters relative to today when the block can, so the same screen tomorrow shows tomorrow.
- **Q46.95 Evaluation.** 30 requests in English, Swedish and German with the expected record types, measures and periods; 5 that must not give a screen; 5 with planted orders. Documents: `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KAS14 | live: ≥ 95 % valid at the first or second try, ≥ 85 % with the expected type, measure and period; stand-in 100 % | `pnpm kpi:ai --gate`; `pnpm ai:eval --task assistant --live` |
| Hidden things | 0 blocks or fields the user may not read | `pnpm test packages/server/test/assistant/answer-screen.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `assistant.screens` on: some answers are a small page of figures, charts and lists.

## Independent review

Step S04, Opus at high effort. A screen only reads with the viewer's rights; no Fable step.

## Frozen clauses changed

None.

## Out of scope

Keeping (TAS11), sharing (TAS5), forms and buttons.

## Decisions taken by default

- One screen an answer; a changed screen is a new one, the old one stays in the conversation.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Where a made screen appears (in the panel, full width, beside it) follows the mock-ups | `assistant.*`, `screens.check` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS4S01 | Part and tools | build | Q46.90 to Q46.92. `pnpm test packages/server/test/assistant/answer-screen.test.ts` | opus, high | opus, high | Q46.90, Q46.91, Q46.92 |
| TAS4S02 | Changing a screen, periods | build | The same suite | opus, high | opus, high | Q46.93, Q46.94 |
| TAS4S03 | Evaluation | test | 40 cases. `pnpm kpi:ai --gate` | opus, high | opus, high | Q46.95 |
| TAS4S04 | Harden | harden | Planted orders, a role taken away between answer and drawing. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TAS4S05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1,kpi:k2 --strict` | sonnet, medium | none | all |
| TAS4S06 | Documents | docs | The lines of Q46.95 | sonnet, medium | sonnet, medium | Q46.95 |

Order: as numbered.
