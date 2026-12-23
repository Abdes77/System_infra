# Review of TADAS04c

Changed after the full run: `packages/server/src/advertising/planner/facts.ts`, `packages/server/src/advertising/planner/trades.json`, `packages/server/src/advertising/planner/words/languages.json`, `packages/server/test/advertising/planner/facts.test.ts`, `packages/server/test/advertising/planner/trades.test.ts`

## Found and fixed

1. **Serious: many common restricted trades were not found** (`trades.json`). Of 20 to 40 trades a category named from memory, more than half gave no restriction: "Assisted living", "Alquiler de pisos", "Servicios inmobiliarios", "Employee leasing", "Agencia de contratación", "Equipment financing", "Cooperativa de crédito", "Political consultants", "Partidos políticos". Entries were added to the four restricted lists, each still at most 60 a language. `trades.test.ts` now has ten more trades a category, in both languages, and 14 more harmless sentences.
2. **Medium: the list `other` held English and Spanish words**, against the rule: "per", "pour", "die", "est", "il" (Illinois), "des" (Des Moines), "dos", "os". So "$95 per hour", "Naperville, IL" and "Dos horas" voted for another language. Replaced by "siamo", "cette", "wir", "leur", "nostra", "sind", "ao", "muito"; the list still has 60 words, none in two lists. Tests added.
3. **Medium: a telephone number or an e-mail address in a fact `brands` became a brand** ("Norvane 813-555-0142"). It would have entered the brief and, being covered as a brand, stayed in `what` (Q41.1405). `brandsIn` now leaves such a name out. Tests added.
4. **Small: "- We sell paint." gave the brand "We"**, because the dash counted as the first word. Fixed, with a test.

## Not changed, for the planner

- "candidate for" is political because the rules file prints it, so a dentist's "Are you a candidate for implants?" in a fact `services` ends the run. The rules file is not ours to edit; narrow it there ("candidate for mayor", "candidate for congress", ...).
- The name of a person in a fact `brands` ("recommended by Oswaldo Prieto") is taken as a brand, so it enters `brands` and stays in `what`. The brand rule says so, and code cannot tell it from "John Deere" or "Pumps by Hydrelle". It is a remaining gap against Q41.1405 that needs a rule.
- Some trades are still not found, because their words are also harmless: see the `TADAS04c (review)` line of `docs/DECISIONS.md`. A bank, a home inspector, or a campaign that only says "Vote for ..." can therefore pass as unrestricted.
- A single short fact in French, Italian or German can still vote for Spanish or for nothing ("Le meilleur service de la ville"), because "de", "la" and "le" are Spanish words too. The majority over the facts decides; the French case passes. "ET" as a time zone still votes `other`, because French needs "et".
- `customers` cannot hold a person's name: its value is made only of the words of `customers.json`.

## Checked

- `node autobuild/steps/tada-checks.mjs tests` on facts, trades and imports: 277 passed; `pnpm test packages/server/test/advertising/planner`: 9 files, 1831 tests passed.
- `tada-checks.mjs free` and `scope`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- The full `pnpm verify` was not run again: `autobuild/steps/TADA-contract.md`, section 1, forbids it to a reviewer; the next step's full run covers these changes.
- No frozen contract file changed, nothing was copied, no test was loosened.
