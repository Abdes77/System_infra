STATUS: DONE

TEVL2S03a "World, ported: the six businesses, the settings profiles, settingsFor".

Files (all new, under `packages/server/test/inbox-eval/`): `fixtures/businesses.ts`, `fixtures/profiles.ts`, `fixtures/outsiders.ts`, `world.test.ts`. Also three rows in `THIRD_PARTY.md` and three lines at the end of `docs/DECISIONS.md`.

Done when:
- Full `pnpm verify` exited 0: the `Verify:` line at the end of this report.
- `pnpm test packages/server/test/inbox-eval/world.test.ts`: `Test Files 1 passed (1)`, `Tests 14 passed (14)`. It covers: every business under every profile (36); every fact whole in the description, extra rules or prices; no amount in a description or extra rule; ZIP and state rules; every fact, price and gap in each context; playbook per trade, pest control the general one; profile order; unknown suite (`EvalConfigError`) and refused value.
- `THIRD_PARTY.md` rows for `fixtures/businesses.ts`, `fixtures/profiles.ts`, `world.test.ts`: `git diff THIRD_PARTY.md` shows the three added rows.
- `docs/DECISIONS.md` ends with the TEVL2S03a reuse line for `prompt/placeholder-playbooks.ts`, the facts-to-settings line and one line on smaller choices: `tail -n 3 docs/DECISIONS.md`.
- Under 10 s: `time pnpm test ...world.test.ts` took 5.1 s. `git -C /home/user/abdes77/customer-support status --short` printed nothing.

Interfaces for later steps:
- `INBOX_BUSINESSES: ReadonlyMap<string, InboxBusiness>` (`suite`, `ai`, `facts`, `notInKnowledge`, `contact`, `area {zipCodes, states}`, `inArea`, `outOfArea`, `cases`); `factLine` is exported too.
- `INBOX_PROFILES: readonly InboxProfile[]`, `settingsFor(scenario)`.
- `OUTSIDER {name, street, address, phone}` from `fixtures/outsiders.ts`.
- An emergency case holds `opening`, `details`, `at` (no classes).

Existing code: `moneyAmounts`, `amountText`, `describeWeeklyHours`, `parseAiSettings`, `placeholderPlaybook`, `linkAllowed`, `DEFAULT_GUARD_RULES`, `REPLY_V1_TEXT` and the types of `@erp/ai-evals` are imported. No registry search: the step is fixtures of this product.

Note for TEVL2S03b: `suite.context` lists the prices under every profile, as the brief asks; a price check has to read `settingsFor`, not the context.

Deviations: none from the brief. Choices are in `docs/DECISIONS.md`.

Skipped: none.

UI deferred: none.

Verify: exit 0 in 1435 s
