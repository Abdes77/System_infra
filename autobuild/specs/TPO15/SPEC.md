# Spec of track TPO15: X

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 3.1 to 3.5, 6, 7.2, 8 (costs) of it.** Short posts on the company's X account. Each one costs the owner's company money.

Step ids are `TPO15S01` and so on; requirement ids `Q58.1501` to `Q58.1507`. Migrations: 5880 to 5884 (none expected). Feature keys: `posts.x`. Branch `claude/final-build-tpo15`.
Needs: TPO2.

## Where the track starts

- Sign-in is the standard flow with PKCE (`connectors/oauth/flow.ts`); refresh tokens change at each use, which the lease of `refresh.ts` allows for.
- `post_cost_begin` (TPO1), `x_weighted` (TPO9). Pages X1 to X4.

## Rules that hold for every step

- The tenant comes from the handle, the job or the host, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange`; records only through the record store; ids from `newId()`; times in UTC; money in minor units with a currency; conditions are JSON.
- A new tenant table: key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES` with the kind of design section 4, a Drizzle definition, a row factory, its line in `client-role.extras.json`. A platform table that names a tenant goes into `RESTORE_OUTSIDE` and the deletion of a tenant. Migrations are additive and use this track's numbers only.
- A job may be killed at any point and may run twice; it ends within 20 seconds and goes on in slices; it has its isolation case. No transaction is open while a network is called.
- What strangers and networks send never appears in an event, audit row, notice, error or log: only our own ids and codes.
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

- **Q58.1501 Facts first.** `docs/research/posting-x.md`, prices with their date.
- **Q58.1502 Sign-in.** `x_social`: `tweet.read`, `tweet.write`, `users.read`, `media.write`, `offline.access`.
- **Q58.1503 Posting.** Text, up to 4 pictures or 1 video (more is allowed, but most readers show four), `made_with_ai`; the length by what the account is.
- **Q58.1504 Once.** `Idempotency-Key` = the attempt's key, the same for every repeat within 24 hours, each through the gate; later `look`.
- **Q58.1505 Costs.** Before each call the price of the rule file is reserved (`post_cost_begin`; with a link the higher one); without a ceiling of staff X is off; `posts.x_month` 30; the daily check, `found` and looks count too. KPO15 (TPO1) is run again with X's wire.
- **Q58.1506 Delete.** Own posts.
- **Q58.1507 No comments.** A choice (design 16, 2): X lets an app of the open tier answer only who names the account, and each read costs.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO15 | again, with X's prices and reads | 0 | `node tools/kpi/posts.mjs --only KPO15 --gate` |
| Recorded answers | as TPO10 | 100 % | `pnpm test packages/posts-wire-x` |

## What changes for people using the app

Nothing at release: the feature keys are off.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/posts-wire-x/**`, `connectors/types/x-social.ts`, `docs/research/posting-x.md`, `tools/posts/live-x.mjs`, one line in `posts/wires.ts`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Threads of posts, polls, comments, several X accounts for one post.

## Decisions taken by default

- A post for X without a link is offered when the link would cost the higher price; the person chooses.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO15S01 | Facts | design | the research page | Opus, high | Opus, high | Q58.1501 |
| TPO15S02 | Sign-in | build | connector | Sonnet, medium | Opus, high | Q58.1502 |
| TPO15S03 | Package, text, pictures, video | build | requests, errors | Sonnet, medium | Opus, high | Q58.1503 |
| TPO15S04 | Once and delete | build | the key, 24 hours, look | Opus, high | Opus, high | Q58.1504, Q58.1506 |
| TPO15S05 | Costs | build | reserve, settle, races | Opus, high | Fable, high | Q58.1505 |
| TPO15S06 | Attack cases | test | foreign accounts, over the ceiling, no comment asked for | Opus, high | Opus, high | Q58.1505, Q58.1507 |
| TPO15S07 | Acceptance | accept | live tool, documents | Sonnet, medium | Opus, high | all |
