# Spec of track TIP11: the industry's words in every text

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 2.2, 4.3 and 10.4 of it.** 

Step ids are `TIP11S01` and so on. Migrations: none. Branch `claude/final-build-tip11`.
Needs: TIP8 (through it TIP1).

## Where the track starts

- `packages/i18n/src/init.ts` loads one file per language with i18next; nesting `$t(ns:key)` is a feature of the library. `NAMESPACES` lists the namespaces.
- Server texts go through `catalogText(catalogs, key, lang, values)` of `packages/server/src/emails/text.ts`; seven catalogs under `packages/server/src/*/locales/en.json`.
- `AI_TASKS` in `packages/server/src/ai/tasks.ts` lists the tasks; their system parts are in `loop.ts`, `builder-help.ts` and the workflow step.
- `config.resolved` is the first answer the app loads.
- The words of layers come out right already (TIP8).

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a case in K1; every job has its K1 case.
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys start off and are in no plan. Every procedure and block names one, has its row in K2 and, when part 46 is merged, its class of design 4.4 in the assistant's list. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.

## Requirements

- **Q48.1101 In the browser.** `config.resolved` answers `words` for the person's language and English (not in `ResolvedConfig`, whose contract stays); `@erp/i18n` lays them over the namespace `words` before the first text is drawn; the neutral words are in the catalog; a change of industry or language changes them without a reload.
- **Q48.1102 On the server.** `serverText(ctx, key, lang, values)` and `wordsOf(ctx, language)`, once per request or job; e-mails, notices, PDFs, exports and refusals. `catalogText` without words behaves as today.
- **Q48.1103 The check of catalogs.** `words-in-catalogs`: every `$t(words:…)` names a word and form that exist; none follows directly after `a`, `an`, `the`, `en`, `ett`; whether a text should have used a word is for the reviewer ("unit price" is an ordinary text). With fixtures.
- **Q48.1104 The AI.** `industryPrompt(ctx)`, at most 1,500 characters, as data under its own heading, in one place for every task with `industry: true`; tasks that only read or classify have it off. Without a pack it is empty.
- **Q48.1105 An evaluation.** `industry.words` in `@erp/ai-evals`: 40 texts per pack; a word of `avoid` or of another pack counts.
- **Q48.1106 Portal, website, chat on a website.** The same two functions; the language of the visitor. Where a part is not merged yet, one line for it in its list of open lines.
- **Q48.1107 What a member can always do.** A company's own names (in its document) win over words; the staff app stays neutral.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP13: placeholder shown; neutral word where the pack has one, in three packs, English texts with English and Swedish words (server texts and the sample screens here; the unit's screens in TIP12) | 0; 0 | `node tools/kpi/industry.mjs --only KIP13 --gate` |
| KIP14: a word to avoid; a word of another pack | at most 2 %; 0 | `pnpm ai:eval --task industry.words` |
| K6, first load | not worse than its limit | `pnpm kpi:k6 --gate` |

## What changes for people using the app

A company with a pack sees its own words everywhere. Others see what they see today.

## Frozen clauses changed

None: `ResolvedConfig` (configuration.md 5) is not changed; the answer around it is no frozen clause.

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/industry-words.spec.ts` | 15 s |
| Together | 15 s |

## Owns, and shared files

`packages/server/src/industry/{words,prompt}.ts`, the namespace `words` of the catalog.

## Out of scope

Writing the words of other parts, the pack editor, new languages of the app.

## Decisions taken by default

- Where a text cannot be put well with the five forms, it is written another way, never with a rule of grammar in code.
- An e-mail that waits in a queue takes the words of the moment it is made.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP11S01 | Words in the answer and in i18next | build | contract, overlay, change without reload | Opus, high | Opus, high | 1101 1107 |
| TIP11S02 | First paint | test | no neutral word flashes; K6 | Opus, high | Opus, high | 1101 |
| TIP11S03 | `serverText` and `wordsOf` | build | per request and job | Opus, high | Opus, high | 1102 |
| TIP11S04 | E-mails, notices, refusals | build | existing texts unchanged byte for byte without a pack | Sonnet, medium | Opus, high | 1102 |
| TIP11S05 | PDFs and exports | build | names of fields and types | Sonnet, medium | Opus, high | 1102 |
| TIP11S06 | The check of catalogs | build | check and fixtures | Sonnet, medium | Opus, high | 1103 |
| TIP11S07 | `industryPrompt` | build | all tasks, in one place; an order planted in a pack does nothing | Opus, high | Opus, high | 1104 |
| TIP11S08 | Evaluation | test | KIP14 on the stand-in, live run listed | Sonnet, medium | Opus, high | 1105 |
| TIP11S09 | Portal, website, chat | build | both functions | Sonnet, medium | Opus, high | 1106 |
| TIP11S10 | Measuring over three packs | test | KIP13 | Sonnet, medium | Opus, high | 1101 1102 |
| TIP11S11 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, decisions | Sonnet, medium | Opus, high | all |
