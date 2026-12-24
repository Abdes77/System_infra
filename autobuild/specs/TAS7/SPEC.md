# Spec of track TAS7: the plain button and the assistant's section

Part 46, the assistant (`docs/design/part-46.md`; read 4.8, 7, 8, 9 (KAS9), 11 (point 8)). `docs/REQUIREMENTS.md` section 23 allows a plain working screen from the existing design system for "the assistant's button and panel", because the part cannot be tried without one; it is replaced when the mock-up comes. This track builds that and nothing more.
Needs: TAS1, TAS3 (voice), TAS9 (files), TAS10 (drawing a screen). No migration (4690 to 4699 are reserved).
Step ids `TAS7S01` and on. Branch `claude/final-build-tas7`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- Without a look, already there: `packages/runtime/src/assistant/runner.ts` (TAS1: send, go on, cancel, confirm, confirm all, dismiss), `recorder.ts` (TAS3), `files.ts` (TAS9), `AnswerScreen` (TAS10); `keep.ts` if TAS11 is in `main`.
- T13D: `ai.conversationList`, `.conversationGet`, `.conversationRemove`; `packages/blocks/src/blocks/chat/markup.ts` turns an answer into headings, lists and bold only. T13B's and T13D's cards and parts were put off (`autobuild/UI_DEFERRED.md`, rows T13B and T13D): their look is not in `main`.
- The shell: `packages/runtime/src/nav/RuntimeShell.tsx`, `packages/ui/src/layout`; routes: `apps/client/src/router.tsx` with lazy pages as `/settings/connections`.
- Tokens: `packages/ui/src/styles.css`; texts: `packages/i18n/locales`; logical directions only; WCAG 2.2 AA; `pnpm test:e2e`, `pnpm test:a11y`.
- `apps/client/vercel.json` allows connections to `'self'` only: whether an upload to the hosted object store passes is not known.

## Requirements

- **Q46.140 The button** on every page of the workspace app, bottom end corner, above page content and never over a form's save button on a telephone; opens the panel. Also by keyboard (`Ctrl`/`Cmd` + `J`), if no page uses it.
- **Q46.141 The panel**: a sheet beside the page (full width on a telephone) that stays open while the user goes to another page; the messages, an input, a button for a file and one for speaking, "Stop" while it works, what it is doing in catalog words.
  The input uses TAS1's `typedParts`, so what was pasted, dropped or filled in is not taken for the user's own words.
- **Q46.142 The section** `/assistant`: the same with the list of conversations, new, remove; an entry in the navigation. A closed or hidden conversation says so (T13D's states).
- **Q46.143 Parts of an answer**: text through `markup.ts`; record, table and chart as T13D's parts say; the card of a proposal (title, rows, old and new value, "Confirm", "Dismiss", its state, "Confirm all" when all may be); a page to open; a screen through `AnswerScreen` with "Keep as page" and "Share" when those features and tracks are there. Every value comes through the hooks, not from the answer.
- **Q46.144 Voice**: press, speak, press again; the text heard is shown and sent; the answer's text is spoken when the user has that setting on or spoke the question; the server's `statement` is always shown under the card and spoken last, whole, as its own request; "Stop speaking". A refused microphone says how to allow it. Without `assistant.voice` there is no such button.
- **Q46.145 Files**: choose, drop, paste, or take a photo; the state of the check; remove; at most 5. Without `assistant.files` there is no such button.
- **Q46.146 The setting** "ask before saving" and "speak answers", with a plain sentence of what each means and that deleting, sending and publishing always ask; shown only with `assistant.autosave` for the first.
- **Q46.147 Nothing for others.** Without `assistant.core` in `me.features` there is no button, no route, no entry, no request and no file loaded. With it, the panel's file is loaded at the first press; at most 3 kB more at the start of the app; no request of the assistant on any page before it is opened.
- **Q46.148 Access.** Names, focus, `aria-live` for new answers, usable by keyboard alone, right-to-left; 0 serious findings.
- **Q46.149 Browser tests** with the stand-in: ask and get an answer; confirm a new contact and find it in the list; dismiss; with the switch off a contact whose name is typed is saved at once and one whose name is pasted gives a card; "yes" confirms the one stated change and not two; a photo gives a question; speak with a made-up microphone; go to another page while it works; a colleague's conversation is not there.
- **Q46.150 The hosted app.** The upload of a file in the hosted app is checked by reading its answer header and, where it can be reached, trying it; a block is a finding for the keeper with the exact line to change.
- **Q46.151 Documents.** `autobuild/UI_DEFERRED.md` (what the mock-up replaces; rows of T13B and T13D marked "plain one built in TAS7"), `docs/HUMAN_TODO.md` (try on an iPhone and an Android telephone), `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KAS9 normal pages | 0 more requests; ≤ 3 kB more at the start; K3, K5, K6, K7 as before | `pnpm kpi:k5 --gate`, `pnpm kpi:k6`, `pnpm kpi:k7`; request count in `e2e/assistant.spec.ts` |
| Browser suite, access | 100 % pass, none skipped; 0 serious or critical findings | `pnpm test:e2e`, `pnpm test:a11y` |
| Opening the panel the second time | ≤ 100 ms | the browser test, printed |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `assistant.core` on: a button on every page, a section in the navigation, plain in the present design.

## Independent review

Step S09, Opus at high effort. The browser decides nothing about rights, so no Fable step.

## Frozen clauses changed

None.

## Out of scope

The look (mock-ups); a new home page around the assistant; staff pages; the chat block's own cards.

## Decisions taken by default

- Plain now, replaced later: no new token, no picture, no animation beyond what the design system has.
- The chat block keeps its present look.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Everything of this track, in the look of the owner's mock-ups | all of `assistant.*`, `assistantFiles.*`, `voice.*`, `screens.*`, `ai.conversation*`, `ai.action*` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS7S01 | Button, panel, loading | build | Q46.140, Q46.141, Q46.147. `pnpm test packages/runtime`, `pnpm kpi:k5 --gate` | opus, high | opus, high | Q46.140, Q46.141, Q46.147 |
| TAS7S02 | Parts of an answer | build | Text, record, table, chart, page, screen. `pnpm test packages/runtime` | sonnet, medium | opus, high | Q46.143 |
| TAS7S03 | The card | build | States, confirm all, refresh of lists. The same | sonnet, medium | opus, high | Q46.143 |
| TAS7S04 | The section | build | `/assistant`, conversations, entry. `pnpm test apps/client` | sonnet, medium | opus, high | Q46.142 |
| TAS7S05 | Files | build | Q46.145, Q46.150. The same | sonnet, medium | opus, high | Q46.145, Q46.150 |
| TAS7S06 | Voice | build | Q46.144. The same | sonnet, medium | opus, high | Q46.144 |
| TAS7S07 | The setting | build | Q46.146. The same | sonnet, medium | opus, high | Q46.146 |
| TAS7S08 | Browser tests and access | test | `e2e/assistant.spec.ts`, access scans. `pnpm test:e2e`, `pnpm test:a11y` | opus, high | opus, high | Q46.148, Q46.149 |
| TAS7S09 | Harden | harden | Hostile answers (HTML, addresses, long words), slow and failing answers, a role taken away while open. The suites | opus, high | opus, high | all |
| TAS7S10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,kpi:k1,kpi:k2 --strict`; KAS9 | sonnet, medium | none | all |
| TAS7S11 | Documents | docs | Q46.151 | sonnet, medium | sonnet, medium | Q46.151 |

Order: S01; S02 to S07 after it (S03 after S02; the others beside each other); S08; S09 to S11.
