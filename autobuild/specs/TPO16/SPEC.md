# Spec of track TPO16: YouTube

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 3.1 to 3.5, 6, 7.2, 7.8 of it.** The company's videos on its YouTube channel.

Step ids are `TPO16S01` and so on; requirement ids `Q58.1601` to `Q58.1608`. Migrations: 5885 to 5889 (none expected). Feature keys: `posts.youtube`. Branch `claude/final-build-tpo16`.
Needs: TPO1.

## Where the track starts

- Google's sign-in exists for advertising; YouTube needs its own permissions and, by design D4, a connection of its own on the same project.
- Google's revoke ends all permissions of the project for that person (`docs/research/advertising-sign-in.md`, G1): TPO1's rule.
- Pages Y1 to Y4.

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

- **Q58.1601 Facts first.** `docs/research/posting-youtube.md`.
- **Q58.1602 Sign-in.** `youtube`: `youtube.upload`, `youtube.force-ssl`; the channels of the person.
- **Q58.1603 Posting.** Title 100, description 5,000, no `<` or `>`; upload in parts of at most 5,000,000 bytes that can go on; `containsSyntheticMedia`; made for children: asked, no default.
- **Q58.1604 Once.** `two_step`: uploaded private, id stored, then public. A lost upload leaves a private video, found by the link code in its description and used again.
- **Q58.1605 Quota.** 100 uploads a day for the whole project: a share per tenant (3 a day), kept in the pacing tables; over it `paced`, said to the person. Title and "made for children" are `choices` of the rules, which the editor draws by itself: no screen of its own.
- **Q58.1606 Figures.** Kept 30 days, renewed while the sign-in lives; no numbers of our own from them.
- **Q58.1607 Comments.** Read live, answer, 720 hours (TPO6 shows them when merged).
- **Q58.1608 Delete.** Own videos.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| Recorded answers | as TPO10 | 100 % | `pnpm test packages/posts-wire-youtube` |
| K1 | cases 1 to 3 for the new connector | pass | `pnpm kpi:k1 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/posts-wire-youtube/**`, `connectors/types/youtube.ts`, `docs/research/posting-youtube.md`, `tools/posts/live-youtube.mjs`, one line in `posts/wires.ts`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Live, playlists, thumbnails, monetisation, videos over 25 MB.

## Decisions taken by default

- Automatic mode allowed with the consent of D14, when the company has videos.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO16S01 | Facts | design | the research page | Opus, high | Opus, high | Q58.1601 |
| TPO16S02 | Sign-in and channels | build | connector | Sonnet, medium | Opus, high | Q58.1602 |
| TPO16S03 | Package and upload | build | parts, going on | Opus, high | Opus, high | Q58.1603 |
| TPO16S04 | Private, then public | build | `two_step`, lost upload | Opus, high | Opus, high | Q58.1604 |
| TPO16S05 | Quota | build | share per tenant | Opus, high | Opus, high | Q58.1605 |
| TPO16S06 | Figures, comments, delete | build | requests, keeping | Sonnet, medium | Opus, high | Q58.1606 to Q58.1608 |
| TPO16S07 | Attack cases | test | foreign channels | Opus, high | Opus, high | all |
| TPO16S08 | Acceptance | accept | live tool, documents | Sonnet, medium | Opus, high | all |
