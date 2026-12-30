STATUS: DONE

The recipe (`docs/HOWTO.md`), the architecture section, the runbook section and the decisions of track TSI1 are written. No code, test or reading changed.

`Deploy: migrations 4400 to 4402 run; no variable, no start-up check; nothing behaves differently`

## Done when

1. `node autobuild/steps/tsi1-checks.mjs docs` -> `tsi1 docs ok`, exit 0 (four headings; recipe 57 of 60 lines; architecture section under 130; P1 to P26 named; no line of another track gone).
2. Every path and name in the new texts was searched outside `docs/` and `autobuild/` (176 quoted names). Not found as written, and each on purpose: `stillInForce` (a design name, not built, left to TSI3); the invented limit `reminders_per_offer` and the shapes `{ unit, figure, value, raw? }`, `{placeholders}`; `policyOf(kind).mode` and `family:automation` are facts of part 43, marked in the text as not in this tree.
3. `node tools/verify.mjs --only check` -> `check ok: ... automations-registered, selftest`, `verify: ok in 97.9 s`, exit 0.

## Faults of the code, not repaired (out of scope)

- `tools/checks/automations-registered.mjs`: an entry under `registered` needs a file that asks a model, so an automation that asks none (TSAL17, TSAL18, TSHO2) cannot be registered there ("no file beside those of ... calls registerAutomation"; found by reading the check, not run). The recipe sends its schedule to `schedules`.
- `withVersion` hands `mayAct` no staff values, so a `{ staff: true }` limit refuses nothing until TSI2 (as TSI1S06 orders). The recipe says it in bold.
- `automations.results` has the feature `automations.trials`, so for every other tenant figures are never computed and totals a kill left old are only repaired by a later run of the same day. Said in the recipe and in the architecture section.

## Deviations:

- RUNBOOK: the brief says that nothing runs differently when the admin app cannot be opened "because a process without a state runs its own base". The state comes from the platform database, not the admin app: runs keep the version in use. The text says what the code does (also in `docs/DECISIONS.md`).
- The recipe and a decision go beyond the brief on the `exceptions.json` line for an automation without a model (first fault above).
- Decisions about other chains start with `For the chain session:`; the one inside P26 carries the words within its line.
- `docs/ARCHITECTURE.md`, section of track TSI0, still says "No app and no package uses it yet. No table, procedure ...": not rewritten, the new section and the import list say what holds now.
- Readings in the architecture section are taken from the reports of TSI1S12a and TSI1S13, and the TSI0 costs of the send-back rule from the brief; none was measured again.
- The pages were not opened in a browser; the runbook follows the component code and the catalog.
- Rule 14: nothing generic to write, nothing searched.

## Skipped:

None.
