# Spec of track TPO8: TikTok

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 3.1 to 3.5, 6, 7.2, 14 of it.** A video on the company's own TikTok account, with the choices TikTok demands.

Step ids are `TPO8S01` and so on; requirement ids `Q58.801` to `Q58.808`. Migrations: 5875 to 5879 (none expected). Feature keys: `posts.tiktok`. Branch `claude/final-build-tpo8`.
Needs: TPO2.

## Where the track starts

- `connectors/types/tiktok-ads.ts` signs in at another interface (TikTok for Business); posting has its own app and sign-in.
- Pages T1 to T3. TikTok names "a utility tool to help upload contents to the account(s) you or your team manages" as not acceptable: the audit may refuse us (12.TPO-4).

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

- **Q58.801 Facts first.** `docs/research/posting-tiktok.md`, both interfaces side by side; which one is built is decided there by which grants access. Default: the Content Posting API.
- **Q58.802 Sign-in.** `tiktok_social`, dialect, `video.publish`, `user.info.basic`.
- **Q58.803 Posting.** What the account may do is asked before each post; video by upload in parts of 5,000,000 to 6,291,456 bytes with the rest in the last one (T4; the egress gate lets no more out), a size that cannot be divided so is refused before the release; `is_aigc`; title 2,200; state by `publish_id`. Pictures only when a domain of ours is proven.
- **Q58.804 Choices.** `choices` in the rules: who sees it (no default), comment, duet, stitch (off), advertising content; the declaration on music. Without them `choice_missing`.
- **Q58.805 A person each time.** `automatic: needs_yes`, `planAhead: false`. The press is a signed-in member's; an API key, workflow or script is refused. The text can be changed until then. No mark or logo on the video.
- **Q58.806 Once.** `look` by `publish_id`; no id: `unsure`, a person decides. No delete: `by_hand`.
- **Q58.807 Before the audit.** Only private posts: the channel says `not_approved` and stays off.
- **Q58.808 Screen.** The panel *TikTok* of `postEditor`: who sees it, comment, duet, stitch, advertising content, its declaration on music, nothing chosen beforehand; the name of the account; *Publish* blocked with the reason until all is chosen. Browser file `e2e/posts-tiktok.spec.ts`, scan.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| Recorded answers | as TPO10 | 100 % | `pnpm test packages/posts-wire-tiktok` |
| K1 | cases 1 to 3 for the new connector | pass | `pnpm kpi:k1 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/blocks/src/blocks/postEditor/panels/tiktok/**`, `packages/posts-wire-tiktok/**`, `connectors/types/tiktok-social.ts`, `docs/research/posting-tiktok.md`, `tools/posts/live-tiktok.mjs`, one line in `posts/wires.ts`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Comments, figures, photo posts, TikTok Shop.

## Decisions taken by default

- Six calls a minute and account; 15 posts a day.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO8S01 | Facts | design | the research page, which interface | Opus, high | Opus, high | Q58.801 |
| TPO8S02 | Sign-in | build | connector, dialect | Opus, high | Opus, high | Q58.802 |
| TPO8S03 | Package and errors | build | frame | Sonnet, medium | Opus, high | Q58.803 |
| TPO8S04 | Account and choices | build | rules, `choice_missing` | Opus, high | Opus, high | Q58.804 |
| TPO8S05 | Upload and publishing | build | parts, state | Opus, high | Opus, high | Q58.803 |
| TPO8S06 | Look | build | with and without id | Opus, high | Opus, high | Q58.806 |
| TPO8S07 | Screen: the choices | build | panel, declaration | Sonnet, medium | Opus, high | Q58.808 |
| TPO8S08 | A person each time | test | no way round it | Sonnet, medium | Opus, high | Q58.805, Q58.807 |
| TPO8S09 | Attack cases | test | foreign accounts | Opus, high | Opus, high | all |
| TPO8S10 | Acceptance | accept | live tool, documents | Sonnet, medium | Opus, high | all |
