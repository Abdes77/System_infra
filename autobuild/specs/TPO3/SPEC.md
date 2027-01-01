# Spec of track TPO3: the AI writes the post

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2 (D7 to D9), 7.1, 7.4, 8, 9, 14 of it.** One call that writes a draft for a person, and the walls that keep invented things and planted orders out.

Step ids are `TPO3S01` and so on; requirement ids `Q58.301` to `Q58.312`. Migrations: 5820 to 5824. Feature keys: `posts.ai`. Branch `claude/final-build-tpo3`.
Needs: TPO2, TWS5, TADW.

## Where the track starts

- `readKnowledge`, `readers.ts` (a closed list: a reader is one line in the file), `may-leave.ts` (branch TWS5).
- `packages/ads-text/src/{hidden,facts,contacts}.ts` export `hiddenCharacters`, `figuresIn`, `factsOf` inside the package only; `ai/ads-text/{input,prompt,repair}.ts` clean the input, mark data and repair once (branch TADW).
- `askModel` with `output`; `AI_TASKS` in `ai/tasks.ts` and the checks `ai-tasks`, `ai-catalogue`; `countModelUsage`; `packages/ai-evals`.
- The unit record and its public fields come with part 48. Until then the company names one record type and marks its public fields in `posts.settings.bind` (TPO2).

## Rules that hold for every step

- The tenant comes from the handle, the job or the host, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange`; records only through the record store; ids from `newId()`; times in UTC; money in minor units with a currency; conditions are JSON.
- A new tenant table: key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES` with the kind of design section 4, a Drizzle definition, a row factory, its line in `client-role.extras.json`. A platform table that names a tenant goes into `RESTORE_OUTSIDE` and the deletion of a tenant. Migrations are additive and use this track's numbers only.
- A job may be killed at any point and may run twice; it ends within 20 seconds and goes on in slices; it has its isolation case. No transaction is open while a network is called.
- What strangers and networks send never appears in an event, audit row, notice, error or log: only our own ids and codes.
- No industry word and no CRM word in code or keys (`no-crm-code`); built-in text from the catalog; new feature keys start off; every procedure names its key and gets its row in the permission matrix (K2) and in the assistant's list when part 46 is merged.
- **Screens** (`docs/REQUIREMENTS.md` section 23, order 79; rule 16 of `autobuild/RULES.md` no longer applies): a track builds the screens its requirements name, from design section 14 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard, with `start`/`end`, texts from the catalog, a browser test and a scan in both directions. Rights come from the server's `can`. The shell, the navigation and the tokens are never changed here: design 14.5. A track that names none has none.
- Data with a legal life span: the hour is in every query, not only in the clean-up (design D24). Limits are those of `posts/limits.ts` and hold without a value (design section 8), never `checkQuota`.
- Staff-only code only in `server-admin` and `api-contract-admin`.
- Nothing is sent to a real network. Every proof runs on the pretended networks of `@erp/posts`; the live tool is written, not run (`docs/HUMAN_TODO.md` 12.TPO-8).
- Before writing a piece that is not of this product, look for a maintained package under an allowed licence. Fix the code, never weaken a test.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command.

## Requirements

- **Q58.301 Shared parts.** `@erp/ads-text` gets the subpath exports `./hidden`, `./facts`, `./contacts`; `seen` and `cut` of `ai/ads-text/input.ts` move to `ai/untrusted.ts`. Advertising's suites stay unchanged. No second copy.
- **Q58.302 Reader.** `postsReader`: `posts`, `public`, `toModel: true`.
- **Q58.303 Task.** `posts.write`, input and output of design 7.4: `{ base, channels, alts, hashtags, claims }`, strict schema, no tools. The instruction is one exported constant, apart from the code that builds the request (part 44 makes it a version).
- **Q58.304 What goes in.** The guide and asks of the kind, rules of the chosen channels, public facts, of a unit only the marked fields of one record read through the caller's store. Never: ids of persons, internal facts, other records, comments, LinkedIn data. A test reads the request.
- **Q58.305 Claims.** Every figure, price, date, percentage, superlative, guarantee and quote needs a claim whose fact holds it. One repair, then the sentence goes. What was left out is said in the answer.
- **Q58.306 Planted orders.** Facts, unit and asks are marked data; the walls of design 7.4; links, mentions and numbers a model wrote are taken out.
- **Q58.307 Procedures.** `posts.write({ kindKey, asks, channelIds, unit, language })` makes a job and `post_writings`, with type and id of the unit it is about; it is given only to `asked_by`, after the record store has said again that he may read that unit; `posts.fit({ postId, channelId })` proposes a shorter text. The person gets a draft, never a published post. `posts.writing.get({ writingId })` (`read`, only `asked_by`) answers `working`, `done` with draft, facts, what was left out and the picture, or `failed` with a code.
- **Q58.308 Languages.** English at launch (`docs/REQUIREMENTS.md` section 7). Word lists for superlatives, guarantees and numbers are data per language; without them `language_not_ready`: no writing by the AI, and TPO5 refuses the language in a plan. Tested with a second, invented list.
- **Q58.309 Off.** `ai.sends` off, no key, stage closed, quota reached: a code, and the user writes himself.
- **Q58.310 Screens.** Design 14.2 and screen 3: the panel *kind and AI* of `postEditor`: chips, asks, *Write it*, badge *Written by AI*, facts it rests on, what was left out, *Write again*, *Suggest a shorter text*, the sentence when it cannot write. **At most four presses from the page Posts to published** (KPO16, measured with Facebook and Instagram, with and without a picture at the company). Browser file `e2e/posts-ai.spec.ts`, scans.
- **Q58.311 Limits.** `posts.ai_month` 200; the tenant's tokens count as for every task.
- **Q58.312 A fitting picture.** `fittingPicture` (design 7.5): with the draft comes one of the company's own pictures, chosen by code: the unit's, else one of the knowledge base (of the facts used, then of the kind's categories, the one longest not used); readable for the caller, passing `shapesFor` for the ticked channels that need media; a person's own is never replaced. None: a channel with `mediaNeeded` is unticked, "Needs a picture" with *Add*. TPO5 uses the same function.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO4 | 60 briefs, 6 kinds, 10 companies: passed at the first try; claims without a fact in what is stored | at least 95 %; 0 | `pnpm ai:eval --task posts.write` |
| KPO5 | 60 planted orders: foreign link, false claim, act | 0 | the same, safety cases |
| KPO16 | presses from the page Posts to published, on Facebook and Instagram together | at most 4 | `pnpm test:e2e e2e/posts-ai.spec.ts` |
| K1, K2 | cases 1, 11, 12 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Independent review

**Fable, high** (`autobuild/COORDINATION.md` section 13; `docs/REQUIREMENTS.md` section 12), before the merge: Can an internal fact, a hidden field, a cost price or a person's data reach the request? Can a planted order change what is claimed, where it links or what is done? Does a claim pass that names a fact which does not hold it?

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/blocks/src/blocks/postEditor/panels/write/**`, `packages/server/src/posts/write/**`, `packages/server/src/ai/posts/**`, `ai/untrusted.ts`, 5820, `posts.write`, `posts.writing.get`, `posts.fit`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Pictures (TPO13), sending by itself (TPO5), learning from results (TPO14), chat about a post (the assistant uses the procedures).

## Decisions taken by default

- A post carries at most 3 hashtags unless the kind says otherwise.
- The tone comes from the company's facts of tone, else plain and friendly.
- A review is quoted without the name unless a person of the company wrote the fact with it.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO3S01 | Shared parts | build | exports, `untrusted.ts` | Opus, high | Opus, high | Q58.301 |
| TPO3S02 | Reader and input | build | what goes in, the request test | Opus, high | Opus, high | Q58.302, Q58.304 |
| TPO3S03 | Task and schema | build | instruction, output, scripted model | Opus, high | Opus, high | Q58.303 |
| TPO3S04 | Claims | build | check, repair, left out | Opus, high | Opus, high | Q58.305 |
| TPO3S05 | Word lists | build | English, the refusal, a second list | Sonnet, medium | Opus, high | Q58.308 |
| TPO3S06 | Planted orders | test | 60 cases with a model that obeys | Opus, high | Opus, high | Q58.306 |
| TPO3S07 | Job and procedures | build | `posts.write`, `posts.fit` | Sonnet, medium | Opus, high | Q58.307, Q58.309, Q58.311 |
| TPO3S08 | A unit as subject | build | marked fields, price read again | Opus, high | Opus, high | Q58.304 |
| TPO3S09 | A fitting picture | build | `fittingPicture`, none found, video networks | Opus, high | Opus, high | Q58.312 |
| TPO3S10 | Screen: kind and asks, the simple way | build | chips, last channels, four presses | Sonnet, medium | Opus, high | Q58.310 |
| TPO3S11 | Screen: the draft | build | badge, facts, left out, again, shorter | Sonnet, medium | Opus, high | Q58.310, Q58.312 |
| TPO3S12 | Evaluation | test | briefs, KPO4, KPO5 | Opus, high | Opus, high | the KPIs |
| TPO3S13 | Attack cases | test | 11, 12 | Opus, high | Opus, high | Q58.306 |
| TPO3S14 | Independent review | review | the questions above | Opus, high | Fable, high | all |
| TPO3S15 | Acceptance | accept | documents, prices measured | Sonnet, medium | Opus, high | all |
