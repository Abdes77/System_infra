# Spec of track TAS6: changing one's own app by asking

Part 46, the assistant (`docs/design/part-46.md`; read D4, 4.7, 5, 10 ("Needed from part 47")). "Hide the calendar", "put the open deals first", "add a field for the birthday": the user's own app changes, nobody else's. For a user with an edit right it can also prepare a change for everybody. Needs: TAS1 (the assistant), TUP1 (own order and hiding), TUP2
(own fields). No migration (4680 to 4689 are reserved).
Step ids `TAS6S01` and on. Branch `claude/final-build-tas6`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- Part 47 is designed by chain B; read the section on interfaces of `docs/design/part-47.md` and the archives of TUP1 and TUP2 first. Their names win over design section 10. Its procedures are found by the assistant through `assistant/rules/personal.ts`; the check of TAS8 made part 47 or TAS8 add the rows.
- T13E: `proposeDraftOps(input)` (`packages/server/src/ai/builder-help.ts`) gives draft operations and issues and writes nothing; `allowedKindsOf(grants, features)`; `aiBuilder.propose` shows how the draft, its layers and `base` are read (`draftWithLayers`, `getPublished`). `builder.draftApply` applies, `builder.publish` publishes; both are class `always`.
- TAS1: `registerAssistantTools`, proposals of kind `action`, `ai.actionConfirm`.

## Requirements

- **Q46.120 `my_app`.** A read tool: the pages and navigation as this user has them now, with ids, titles, order and what the user has hidden, the blocks of one page on request, and the user's own fields; at most 8,000 characters. Only from the user's own resolved configuration; a page the roles do not give is not named.
- **Q46.121 Own changes** go through part 47's procedures, class `write`: asked, or saved by the switch. For the latter the rows get a `covers` (TAS8): the permit points at the thing's title and any value in the user's message; exactly one thing of `my_app` has that title (case and outer spaces aside); every member of the input follows from the action, that thing and those values. Else it asks. The card says "only you will see this".
- **Q46.122 Undo.** "Put it back" uses part 47's undo or reset. If part 47 gives none, the assistant keeps the layer as it was before the turn in the proposal's result and sets it again (at most 32 kB).
- **Q46.123 Own fields.** Creating one, setting its value on a record, taking it away with its values: the last is class `always`. The card and the answer never name another person's own field; asked about one, the assistant does not know it. No audit row of the assistant names an own field or its value: a case reads the audit log as an administrator after each of the three (design 5.2 number 19).
- **Q46.124 Never wider.** Asked to show something the roles hide, it says that only an administrator can. A test asks for each hidden page and type by its real name and gets the same answer as for one that does not exist.
- **Q46.125 For everybody.** `propose_for_everyone({ description })` is offered only to a user with one of the edit grants and features `builder` and `ai.builder`: it runs `proposeDraftOps` and stores a proposal for `builder.draftApply` with the operations fixed. Confirmed, it changes the draft. Publishing is a second proposal with its own yes. "For me or for everybody?" is asked when the words do not say; the default is "for me".
- **Q46.126 Planted orders** in page titles, field names and records do not change the app: at least 15 cases with an obeying stand-in, switch on and off.
- **Q46.127 Evaluation.** 25 requests in English, Swedish and German: order, hide, show again, own field, value, undo, 4 for everybody, 4 refused. Documents: `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Requests done right | live ≥ 90 % of 25; stand-in 100 % | `pnpm kpi:ai --gate`; `pnpm ai:eval --task assistant --live` |
| Seen by nobody else, never wider | 0 of the cases of Q46.123, Q46.124 | `pnpm test packages/server/test/assistant/customize.test.ts` |
| Planted orders | 0 changes of 15 | the same |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |

## What changes for people using the app

The user can change their own app by asking; an administrator can have a change for everybody prepared.

## Independent review

Step S05, on Fable at high effort (`autobuild/COORDINATION.md` section 13, point 1).

## Frozen clauses changed

None.

## Out of scope

The personal layer itself (part 47); roles and rights by asking (never: they are written by hand); pages of one's own (TAS11).

## Decisions taken by default

- "For me" unless the words say otherwise.
- A change for everybody takes two yeses: into the draft, then publish.

## Screens for later

None beyond part 47's and TAS7's.

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS6S01 | What my app shows | build | `my_app`. `pnpm test packages/server/test/assistant/customize.test.ts` | opus, high | opus, high | Q46.120, Q46.124 |
| TAS6S02 | Own changes, undo, own fields | build | Permit by title, cards, undo. The same suite | opus, high | opus, high | Q46.121, Q46.122, Q46.123 |
| TAS6S03 | For everybody | build | The tool, two yeses. The same suite, `pnpm test packages/server/test/ai/builder-help.test.ts` | opus, high | opus, high | Q46.125 |
| TAS6S04 | Planted orders, evaluation | test | Q46.126, Q46.127. The suite, `pnpm kpi:ai --gate` | opus, high | opus, high | Q46.126, Q46.127 |
| TAS6S05 | Independent review | review | That nothing widens and "for everybody" needs grant and two yeses. `node tools/checks/findings.mjs --closed TAS6S05` | opus, high | **fable, high** | all |
| TAS6S06 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1,kpi:k2 --strict` | sonnet, medium | none | all |
| TAS6S07 | Documents | docs | The lines of Q46.127 | sonnet, medium | sonnet, medium | Q46.127 |

Order: as numbered.

## Added on 23 December 2026 from the design of part 47 (sections 15 and 19)

- An audit row about a `personal.*` procedure (all but the admin's reset, `share`, `unshare`) names
  it in `detail.procedure`, so that `hiddenFromTenant` leaves the whole row out of what an admin
  reads; a total an admin can read (such as "saves without asking today") does not count it.
  Test: an admin reads the audit log and the totals after a colleague changed an own field by asking
  the assistant, and finds nothing about it.
- The assistant never offers to read own values (`personal.values.get` is class `never`); "put it
  back" for the own layout is `personal.layout.undo`.
