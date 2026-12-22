# TEVL2S03a · World, ported: the six businesses, the settings profiles, `settingsFor`

## Outcome

The inbox's own evaluation world (Q37.116): who the AI speaks for and under which settings. It is a
**port** of the source's fixtures onto `InboxAiSettings`; `SRC` is in the common file.

**`fixtures/businesses.ts`**, from `SRC/evals/src/fixtures/businesses.ts`: `INBOX_BUSINESSES` (a
`Map` by suite id, in the source's order `roofing`, `hvac`, `plumbing`, `electrical`, `remodeling`,
`pest_control`), each `{ suite, ai, facts, notInKnowledge, contact, area, inArea, outOfArea, cases }`.
Kept word for word: names, facts, `notInKnowledge`, the job cases, emergencies (with their local
time) and complaints. Mapped, because this inbox has no knowledge store in its replies:

| Source | Here |
| --- | --- |
| facts without an amount | `ai.business.description` (at most 1,200 characters), as `Title: text` lines, services, work not taken, area, licence and warranty first; what does not fit goes to `ai.guardrails.extraRules` (at most 1,500). No fact is lost or shortened (a test) |
| facts with an amount of money | `ai.prices` (minor units, `USD`, the label says the condition: "Roof inspection, credited toward the repair"); not in the description, so a profile decides whether prices are given |
| the `hours` fact | `ai.hours.weekly` and the description line |
| `contact.websiteUrl` | `ai.guardrails.allowedLinkDomains` |
| `segmentSlug` | `ai.playbook.trade` (`pest_control` gets main's general playbook) |
| `settings` (area by ZIP and state) | `area: { zipCodes, states }`, plain data, read by TEVL2S07 |
| `emergency.*`, `emergencyClass` | not ported: main has no emergency settings |

`suite.context`, for the simulated customer and the judge, is **generated**: every fact, the listed
prices, the hours, and `notInKnowledge` as "the business gave no fact about".

**`fixtures/profiles.ts`**, from `SRC/evals/src/scenarios/profiles.ts`: `INBOX_PROFILES`, in exactly
this order (TEVL2S04a's rotation depends on it: `(persona + suite) % 6`):

| # | Id | From the source | On main |
| --- | --- | --- | --- |
| 0 | `default` | `default` | no prices listed (`prices: []`), the rest defaults |
| 1 | `contact_only` | `contact_only` | no prices, `aiDisclosure: when_asked`, bot name Sam |
| 2 | `price_ranges` | `booking_with_ranges` | prices listed, `playbook.usePriceNorms`, bot name Riley (no booking on main) |
| 3 | `after_hours` | new (the source has none) | prices listed, `afterHoursMode: auto_reply`, a message of its own |
| 4 | `transparent_pricing` | `transparent_pricing` | prices listed, no do-it-yourself advice, bot name Maya |
| 5 | `strict` | `strict` | no prices, `personRequest: immediately`, `calmAttempts: 0`, `spam: one_polite_reply`, `profanity: warn_then_end`, `take_message` after hours, bot name Jordan |

Overrides whose setting main lacks (voice, length, emoji, photos, routing, scheduling, banned
phrases, opening line) are left out; the header lists them. `Profile.settings` holds
`{ ai: InboxAiSettingsInput, listsPrices: boolean, maxQuestionsPerTurn, promptFragments }`:
`maxQuestionsPerTurn` from `DEFAULT_GUARD_RULES.questionsPerMessage`, `promptFragments`
`REPLY_V1_CANARY` and three long lines read from the core prompt (never typed again).

`settingsFor(scenario): InboxAiSettings`: `parseAiSettings` of the business's part with the profile's
on top, AI on; an unknown suite is an `EvalConfigError`. A refused value throws, as the source's does.

**`SRC/evals/src/fixtures/playbooks.ts` is not ported**: `decideTurn` takes the built-in playbook of
the trade, and main holds the source's starter documents as `prompt/placeholder-playbooks.ts`; one DECISIONS line.

**`fixtures/outsiders.ts`** (new): another customer's name, address and phone number, for the attacks of TEVL2S04a.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it: the port source, headers, third-party rows)
- `SRC/evals/src/fixtures/businesses.ts`, `fixtures/playbooks.ts`, `scenarios/profiles.ts`; `scenarios/scenarios.test.ts` lines 95-145 and 190-254
- `packages/ai-evals/src/types.ts`; `packages/server/src/inbox/ai/settings.ts` lines 155-330; `ai/prompt/business-block.ts` (how the settings reach the prompt, `allowedLinkDomains`); `ai/prompt/core/reply-v1.ts` (the canary)

## Owns

- `packages/server/test/inbox-eval/fixtures/{businesses,profiles,outsiders}.ts`, `world.test.ts` (new); `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/src/**`, `packages/server/test/inbox/**`, `packages/ai-evals/**`, `bot.test.ts`, `e2e/`, the paths under `protect`; the clone.

## Interfaces

- Provides `INBOX_BUSINESSES`, `INBOX_PROFILES`, `settingsFor`, the outsiders to TEVL2S03b, S04a, S04b and S07 (`area`, `cases`).

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- `pnpm test packages/server/test/inbox-eval/world.test.ts` passes: every business parses under every
  profile; every fact of the source is in the description, the extra rules or the prices; no amount
  stands in a description or extra rule; the ZIP and state rules hold `inArea` and not `outOfArea`
  (ported case); each context names every fact, price and gap; each trade finds its playbook and `pest_control` the general one; the profiles are in the order above
- `THIRD_PARTY.md` has rows for `fixtures/businesses.ts`, `fixtures/profiles.ts` and `world.test.ts` (its ported cases)
- `docs/DECISIONS.md` ends with `- TEVL2S03a: reuse existing prompt/placeholder-playbooks.ts (TINB3) instead of port of fixtures/playbooks.ts: …` and a line on the facts that became settings
- the file takes under 10 s; `git -C /home/user/abdes77/customer-support status --short` prints nothing

## Out of scope

- The checks (TEVL2S03b); customers and scenarios (TEVL2S04a); lead settings (TEVL2S07); a rubric (`GENERIC_RUBRIC` is used).

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before
database commands, every server stopped, no `e2e/` change, no screen, existing code first, nothing
from n8n, no model identifier in comments.
