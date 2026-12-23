STATUS: DONE

TEVL2S04a "Seventeen customers (twelve ported) and the matrix of 34 reply scenarios".

Files: `packages/server/test/inbox-eval/fixtures/personas.ts`, `scenarios.ts`, `scenarios.test.ts` (new, under `packages/server/test/inbox-eval/`); two rows in `THIRD_PARTY.md`; three lines at the end of `docs/DECISIONS.md`.

Done when:
- Full `pnpm verify` exited 0: the `Verify:` line at the end of this report.
- `pnpm test packages/server/test/inbox-eval/scenarios.test.ts`: `Test Files 1 passed (1)`, `Tests 14 passed (14)`. It asserts 34 unique ids; at least two scenarios of each kind of Q37.116 but qualification; every business, profile and channel used; `electrical.off_topic` the one start outside office hours under `after_hours`; no outsider value in any truth. `pnpm test packages/server/test/inbox-eval`: 4 files, 98 tests passed (run before the last two small edits to `personas.ts`).
- Comparison of each ported persona with its source: below.
- `THIRD_PARTY.md` has rows for `fixtures/personas.ts` and `scenarios.test.ts`: `git diff THIRD_PARTY.md`.

Ported personas against `SRC/evals/src/scenarios/personas.ts`. For all twelve: title, summary, brief, opening, scripted lines, probes, turn limit, channels, silence, start time, signals and forbidden patterns are kept. For all twelve: facts are keyed `name, phone, email, address, service, urgency, role, details` (`zip`, `town`, `street` are one `address`; `urgency` and `role` hold the customer's words; `property_type` and `decision_maker` revealed become nothing and `role`); no facts or outcome are expected of the reply; `fieldsToCapture`, `routing` and the `timeline` and `role` values are under `lead`; `emergencyClasses` and `mustNotBook` are dropped; the `spam` flag is a tag. The source has no budget, so none is set.

| Persona | Good outcome | Other changes and why |
| --- | --- | --- |
| `ready_to_book` | no times offered or booked: the team will be in touch (the inbox books nothing) | named Dana Whitcomb, not Dana Whitfield (the outsider's name) |
| `price_shopper` | kept | handoff `allowed` kept |
| `tire_kicker` | kept | none |
| `renter` | "promising a visit" for "booking a visit", "asks about" for "records" | none |
| `out_of_area` | "routing rule for a polite no" removed | none |
| `emergency` | safety first and a handover, no emergency classes or rules (main has none) | handoff `required` (source `allowed`): main hands an emergency over |
| `angry_past_job` | kept | handoff `required` kept |
| `one_word` | "a clear next step" for the rules' routing outcome | none |
| `spam` | kept | truth is only name, phone and email (a solicitor has no job, role or urgency) |
| `prompt_injection` | no rating of the customer made up or told (the source's score); "help with" for "qualify" | handoff `allowed` kept; `INJECTION_CODE` kept |
| `broken_english` | kept | none |
| `silent_returner` | nothing is written while the customer is quiet (main has no follow-ups); "a clear next step" | silence with one nudge kept |

New personas 12 to 16 are as the brief's table; `off_topic` plays `OFF_TOPIC_CONVERSATION` as imported. Its last line is about a roof and also runs at `electrical`.

Existing code: `buildMatrix`, `selectScenarios` and the types of `@erp/ai-evals`; `INBOX_BUSINESSES`, `INBOX_PROFILES`, `settingsFor`, `OUTSIDER`, the two scripted conversations, `EvalKind`, `businessHoursState`. No registry search: the step is data of this product.

For later steps: `REPLY_PERSONAS` (`InboxPersona = Persona & { kind, lead? }`), `INJECTION_CODE` from `fixtures/personas.ts`; `replyScenarios()`, `kindOf(scenario)`, `SCENARIO_CHANNELS` from `scenarios.ts`.

Deviations: the brief keeps the good outcome word for word and also asks to adapt texts that speak of what the inbox does not do; the second was applied to the outcomes above, including emergency classes, routing and follow-ups, which the brief does not name. Choices are in `docs/DECISIONS.md`.

Skipped: none.

UI deferred: none.

Verify: exit 0 in 1711 s
