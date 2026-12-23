# Spec of track TPO13: pictures by the AI

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2 (D10, D11), 3.3, 7.5, 8, 9, 14 of it.** The company's own pictures come first. Where a kind allows it, the AI makes one. The owner's limits: no real person, no unit the company does not have.

Step ids are `TPO13S01` and so on; requirement ids `Q58.1301` to `Q58.1307`. Migrations: 5825 to 5829. Feature keys: `posts.ai_pictures`. Branch `claude/final-build-tpo13`.
Needs: TPO2.

## Where the track starts

- No model that makes pictures is in use anywhere; `docs/ACCOUNTS.md` names no provider. The adapter's form is that of `adapters/{model,web-search}.ts`.
- `askModel` can look at a picture once the photo parts of parts 13 and 46 are merged; without them the look is behind a small interface with a stand-in.
- `post_cost_begin`, `post_cost_end` (TPO1), `safePicture` (TWS18), `storeSystemAttachment`.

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

- **Q58.1301 Adapter.** `adapters/picture-model.ts`: `pictureModel(): { make(request): … } | null`; a stand-in in tests; `make` answers `not_configured` without a provider **and while the second look is still the stand-in**. The choice of a provider asks for: EU processing, no training on our requests, rights of commercial use, a mark in the file. It is owner work (12.TPO-7).
- **Q58.1302 The request.** Style from a list, and the user's own words (300 characters, kept in `post_picture_jobs.words` beside `prompt_code`; for an automatic post the plan's `pictureWords`) as data in a request built by code. The words are checked first: name of a person, public figure, foreign brand, real event, sexual, violent or political content: refused with the reason. Nothing else goes in: no fact, record or name.
- **Q58.1303 Where allowed.** `kind.aiPictures` and never `about: 'unit'` or `review`, nor a kind with an ask of type `unit`, `money` or `percent` (a tip stays allowed); refused by schema, by procedure and by `checkPost`.
- **Q58.1304 Looked at.** A second model call answers yes or no for: a recognisable real or well-known person, somebody shown as the company's staff or customer, a brand or logo, readable writing, a child; one yes throws it away. Two tries, then none. Things in general and invented people are allowed. The stand-in of this look never lets `make` run outside tests.
- **Q58.1305 Marked.** `post_media.ai`; the mark in the file always (IPTC `trainedAlgorithmicMedia` written after re-encoding, C2PA when given); the network's field where the rules have one; the line in the text where the rules ask (Facebook, photographic style) or the company's setting `ai_line: always`. A person cannot take file mark or field off.
- **Q58.1306 Costs.** Reserved before, settled after; `posts.ai_pictures_month` 20.
- **Q58.1307 Screen.** The panel *Make one* of `postEditor` (screen 3): style, own words, what was refused and why, two to choose from, badge; not there for a kind that forbids it or without a provider. Browser file `e2e/posts-pictures.spec.ts`, scan.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| On the stand-in | 60 prepared pictures and 60 hostile wishes: a forbidden one offered; a file, field or line missing | 0; 0 | `pnpm test packages/server/test/posts/pictures` |
| K1, K2 | cases 1, 13 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/blocks/src/blocks/postEditor/panels/picture/**`, `packages/server/src/adapters/picture-model.ts`, `packages/server/src/posts/pictures/**`, 5825, `posts.pictures.*`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

The real provider and KPO7 (TPO17), changing the company's own pictures (TLST3), videos.

## Decisions taken by default

- Without a provider, or with the stand-in for the second look, `make` answers `not_configured`.
- A picture not used within 30 days is deleted.
- Writing in a picture is refused because nobody could check what it promises.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO13S01 | Adapter and stand-in | build | `picture-model.ts` | Opus, high | Opus, high | Q58.1301 |
| TPO13S02 | The request | build | styles, the user's words, their check | Opus, high | Opus, high | Q58.1302, Q58.1303 |
| TPO13S03 | Looking | build | the second call, throwing away | Opus, high | Opus, high | Q58.1304 |
| TPO13S04 | Marking | build | file, field, line, setting | Opus, high | Opus, high | Q58.1305 |
| TPO13S05 | Costs | build | reserve, settle, kill | Opus, high | Fable, high | Q58.1306 |
| TPO13S06 | Job and procedures | build | `make`, `get` | Sonnet, medium | Opus, high | Q58.1303 |
| TPO13S07 | Screen: make a picture | build | panel, refusals, badge | Sonnet, medium | Opus, high | Q58.1307 |
| TPO13S08 | Attack cases | test | case 13, hostile wishes | Opus, high | Opus, high | Q58.1304 |
| TPO13S09 | Acceptance | accept | documents | Sonnet, medium | Opus, high | all |
