# Spec of track TPO9: the pure package of posting

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 3.1, 3.2, 5, 6, 7.1, 7.2 of it.** Everything of the module that needs no database and no network. The other fifteen tracks build on its types, so its exports are fixed in the first step.

Step ids are `TPO9S01` and so on; requirement ids `Q58.901` to `Q58.908`. Migrations: none. Feature keys: none. Branch `claude/final-build-tpo9`.
Needs: nothing; it can start now.

## Where the track starts

- There is no package of this kind. Patterns: `packages/ads-signals` (pure, no dependency), `packages/ads-wire-linkedin` (`request.ts`, `errors.ts`, `wire.ts`), with their lines in `.dependency-cruiser.cjs` and `tools/checks/layout.mjs`.
- `packages/ads-text` (branch `claude/final-build-tadw`) has a check of lengths and words for advertisements. Nothing is imported from it here: `@erp/posts` has no workspace dependency. TPO3 joins the two.
- The facts are in design 3.1 and 3.2 with their pages in 3.5. A value marked `confirmed: false` there is built as it stands and carries the mark.

## Rules that hold for every step

- A pure package: no Node built-in, no connection, no token, no tenant, no clock but as an argument; its lines in `.dependency-cruiser.cjs` and `tools/checks/layout.mjs`.
- Facts of a platform only from its own pages, each with page, date and `confirmed`; no code is copied from anywhere.
- An answer that cannot be read after something was sent is `unclear`, never "refused": the caller must not send again.
- No industry word and no CRM word in code or keys (`no-crm-code`); built-in text from the catalog; new feature keys start off; every procedure names its key and gets its row in the permission matrix (K2) and in the assistant's list when part 46 is merged.
- **Screens** (`docs/REQUIREMENTS.md` section 23, order 79; rule 16 of `autobuild/RULES.md` no longer applies): a track builds the screens its requirements name, from design section 14 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard, with `start`/`end`, texts from the catalog, a browser test and a scan in both directions. Rights come from the server's `can`. The shell, the navigation and the tokens are never changed here: design 14.5. A track that names none has none.
- Data with a legal life span: the hour is in every query, not only in the clean-up (design D24). Limits are those of `posts/limits.ts` and hold without a value (design section 8), never `checkQuota`.
- Staff-only code only in `server-admin` and `api-contract-admin`.
- Nothing is sent to a real network. Every proof runs on the pretended networks of `@erp/posts`; the live tool is written, not run (`docs/HUMAN_TODO.md` 12.TPO-8).
- Before writing a piece that is not of this product, look for a maintained package under an allowed licence. Fix the code, never weaken a test.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command.

## Requirements

- **Q58.901 Types.** `packages/posts/src/types.ts`: `Network`, `ChannelRules`, `PostKind`, `PostDoc`, `PostIssue`, `PostWire`, `CommentWire`, `SendPlan`, `Prepared`, `LookAnswer`, `TargetState`, `TargetMove`, `PostState`, `PlanDoc`, as design 7.1 and 7.2. A later change of a type is an additive one.
- **Q58.902 Rules as data.** One JSON file per network in `src/rules/`, all seven, each number with `page`, `read` and `confirmed`, also the price per post and read (X). A schema refuses a file with a number that has no source. `rulesOf` answers them frozen.
- **Q58.903 Kinds.** Built in, neutral, off or on by the company: `arrival` (about a unit), `offer`, `news`, `tip`, `review`, `event`, `hours`, `team`. `checkPostKind` checks foreign ones (an industry pack): size, languages, keys that begin `pack.<pack>.`, no pictures by the AI for a kind about a unit or a review, or with an ask of type `unit`, `money` or `percent` (`tip` stays allowed), `team` never automatic. A required amount, percentage or date without `from` makes a kind automatic only through an entry of a plan (`ask_without_source`, design 7.7). A guide is text for the writer; it can switch nothing off.
- **Q58.904 Counting and fitting.** `count` for the three ways (`x_weighted`: 1 for Latin and similar, 2 for other scripts and emoji, 23 for an address). `fitText` puts link, hashtags and, where one is due, the line for AI pictures in; it never cuts a text. `shapesFor` says which sizes are needed: at most 15 % cut off, else a plain ground.
- **Q58.905 The check.** `checkPost(doc, ctx)` answers every issue at once with channel, code, severity and place; all codes of design 7.1. It throws for no input. `ctx` brings what only the caller knows: the claims already proven, unit and offer now, earlier texts on the channel, own hosts, phone numbers and names.
- **Q58.906 States.** `nextTarget`, `postState`, the table of design section 5, with `sending` to `waiting` for `not_sent` and 429, and the two marks of `needs_yes` (24 and 72 hours). Every move not in the table is `null`.
- **Q58.907 Slots.** `slotsBetween(plan, from, to)`: same answer for the same input, right when the clocks change, 1 to 14 a week, never two within 3 hours on one channel, spread by a number made from the plan id.
- **Q58.908 Pretended networks.** `src/stand-in/`: `createPretendedNetwork(rules, options)` keeps accounts, drafts, posts, comments and figures; refuses what the rules refuse; loses an answer before or after the act, answers late, twice, 429, 401, 5xx before and **after the act**; deletes; and tells a test what stands on it. A wire for each (`pretendedWire(network)`) speaks a simple form of its own, not the real one.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO3 | 5,000 documents, hostile ones too: accepted by `checkPost` and refused by the pretended network; exceptions | 0; 0 | `node tools/kpi/posts.mjs --only KPO3 --gate` |

## What changes for people using the app

Nothing at release: the package is used by nobody yet.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/posts/**`, `tools/kpi/posts.mjs`, `tools/kpi/posts/kpo3.mjs`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Requests of real networks (TPO10 to TPO12, TPO8, TPO15, TPO16), anything with a database, what the AI writes.

## Decisions taken by default

- A text that is too long is an error with the number of characters over, never cut.
- Hashtags count as text everywhere.
- Kinds are switched off by the company in `posts.settings.set` (TPO2).

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO9S01 | Types and the package | design | types, exports, dependency rules; the reviewer walks the seven networks through them | Sonnet, medium | Opus, high | Q58.901 |
| TPO9S02 | Rules with sources | build | seven files, the schema; one full `pnpm verify` | Sonnet, medium | Opus, high | Q58.902 |
| TPO9S03a | Counting and fitting a text | build | `countText`, `fitText`, `normalText`, `formOf`, the finders | Sonnet, medium | Opus, high | Q58.904 |
| TPO9S03b | Fitting pictures and videos | build | `shapesFor`, `partsOf` | Sonnet, medium | Opus, high | Q58.904 |
| TPO9S04 | States, and time | build | `nextTarget`, `postState`, all pairs tested; `src/time.ts` | Sonnet, medium | Opus, high | Q58.906 |
| TPO9S05 | Kinds | build | eight kinds, `checkPostKind` | Sonnet, medium | Opus, high | Q58.903 |
| TPO9S06a | Reading any document | build | the reader of hostile documents, hidden signs, phone numbers, mail addresses | Sonnet, medium | Opus, high | Q58.905 |
| TPO9S06b | The check | build | `checkPost`, every code with a case | Opus, high | Opus, high | Q58.905 |
| TPO9S07 | Slots | build | `slotsBetween`, clock changes, 10,000 plans | Sonnet, medium | Opus, high | Q58.907 |
| TPO9S08a | Pretended networks: sending | build | the seven, with faults, the judge, the cases for any wire | Opus, high | Opus, high | Q58.908 |
| TPO9S08b | Pretended networks: the rest | build | accounts, changes, comments, figures | Sonnet, medium | Opus, high | Q58.908 |
| TPO9S09 | Measuring | test | KPO3, planted faults, repairs | Opus, high | Opus, high | Q58.902, Q58.905 |
| TPO9S10 | Acceptance | accept | full `pnpm verify`, `docs/HOWTO.md` "Add a network for posts", decisions | Sonnet, medium | Opus, high | all |
