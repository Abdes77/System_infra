# Spec of track TPO13: pictures by the AI

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2 (D10, D11), 3.3, 7.5, 8, 9 of it.** The company's own pictures come first. Where a kind allows it, the AI makes an illustration.

Step ids are `TPO13S01` and so on; requirement ids `Q58.1301` to `Q58.1306`. Migrations: 5825 to 5829. Feature keys: `posts.ai_pictures`. Branch `claude/final-build-tpo13`.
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
- No screen is built (`docs/REQUIREMENTS.md` section 23): lines for `autobuild/UI_DEFERRED.md` from design section 14.
- Nothing is sent to a real network. Every proof runs on the pretended networks of `@erp/posts`; the live tool is written, not run (`docs/HUMAN_TODO.md` 12.TPO-8).
- Before writing a piece that is not of this product, look for a maintained package under an allowed licence. Fix the code, never weaken a test.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command.

## Requirements

- **Q58.1301 Adapter.** `adapters/picture-model.ts`: `pictureModel(): { make(request): … } | null`; a stand-in in tests; no provider: `not_configured`. The choice of a provider asks for: EU processing, no training on our requests, rights of commercial use, a mark in the file. It is owner work (12.TPO-7).
- **Q58.1302 The request.** Built by code from closed lists (subject, style, colours of the company). No word of a user, fact, record or name goes in.
- **Q58.1303 Where allowed.** `kind.aiPictures` and never `about: 'unit'` or `review`; refused by schema, by procedure and by `checkPost`.
- **Q58.1304 Looked at.** A second model call answers yes or no for person, part of a person, product or vehicle, logo, writing, real place, child, weapon, drug; one yes throws it away. Two tries, then none.
- **Q58.1305 Marked.** `post_media.ai`, the field of the network or the line, the marks in the file (IPTC `trainedAlgorithmicMedia`, C2PA when given) kept through re-encoding. A person cannot take the mark off.
- **Q58.1306 Costs.** Reserved before, settled after; `posts.ai_pictures_month` 20.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO7 | 100 pictures: with a forbidden thing in what is offered; without a mark on the pretended network | 0; 0 | `pnpm ai:eval --task posts.picture` |
| K1, K2 | cases 1, 13 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/server/src/adapters/picture-model.ts`, `packages/server/src/posts/pictures/**`, 5825, `posts.pictures.*`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Changing the company's pictures (TLST3), videos, portraits, pictures from a text the user types.

## Decisions taken by default

- The user picks subject and style from the list; free text comes when the check has proven itself.
- A picture not used within 30 days is deleted.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO13S01 | Adapter and stand-in | build | `picture-model.ts` | Opus, high | Opus, high | Q58.1301 |
| TPO13S02 | Request from lists | build | lists as data, no free text | Sonnet, medium | Opus, high | Q58.1302, Q58.1303 |
| TPO13S03 | Looking | build | the second call, throwing away | Opus, high | Opus, high | Q58.1304 |
| TPO13S04 | Marking | build | file marks kept, line, field | Opus, high | Opus, high | Q58.1305 |
| TPO13S05 | Costs | build | reserve, settle, kill | Opus, high | Opus, high | Q58.1306 |
| TPO13S06 | Job and procedures | build | `make`, `get` | Sonnet, medium | Opus, high | Q58.1303 |
| TPO13S07 | Evaluation and attack cases | test | KPO7, case 13 | Opus, high | Opus, high | Q58.1304 |
| TPO13S08 | Acceptance | accept | documents | Sonnet, medium | Opus, high | all |
