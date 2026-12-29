# Spec of track TPO10: the wire for Facebook and Instagram

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 3.1 to 3.5, 6, 7.2 of it.** Turns a post into Meta's requests and reads its answers. It opens no connection and holds no token.

Step ids are `TPO10S01` and so on; requirement ids `Q58.1001` to `Q58.1010`. Migrations: none. Feature keys: none. Branch `claude/final-build-tpo10`.
Needs: TPO9.

## Where the track starts

- `packages/ads-wire-meta/src/{request,errors,json,hash,media,lead-hook,constants}.ts` (merged) show the form: version v27.0, `WireRequest`, errors by code, signature of a webhook. `inbox/meta/{graph,errors,signature}.ts` do the same for messages.
- Pages to read again in full: F1 to F8, I1 to I6 of design 3.5.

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

- **Q58.1001 Facts first.** `docs/research/posting-meta.md`: every request with its page, date and `confirmed`. The open ones of design 3.4 are on the list of the live check.
- **Q58.1002 Accounts.** Pages the person can post for (task `CREATE_CONTENT`) and the Instagram account joined to each; granted permissions.
- **Q58.1003 Facebook.** Text and link; one or several pictures (each uploaded with `published=false`, then attached); Reel by `video_reels` in three phases, state `DRAFT`, then `PUBLISHED`, with `is_ai_generated`. `once`: `look` for posts, `two_step` for Reels. If the live check proves `is_published` on an unpublished post, `once` becomes `two_step` by changing the rule file and one function.
- **Q58.1004 Instagram.** Container with JPEG address, caption, `alt_text`, `is_ai_generated` (on the row, never on its children); up to 10 of the 20 allowed; Reel; `status_code` once a minute, 5 times; `media_publish`. `config_issue` counts as published. Before each publishing `content_publishing_limit` is read; 50 a day is the ceiling when it says more.
- **Q58.1005 Look.** Facebook: the Page's feed with `application`, time, text, link. Instagram: `status_code` of the container, then the newest media.
- **Q58.1006 Change and delete.** Facebook text; delete for both. An answer that says only selected developers may delete becomes `by_hand`.
- **Q58.1007 Comments.** `feed` and `comments` webhooks read into one form, `add`, `edited`, `remove`, `hide`; own comments marked as own; answer; list of answers under a comment; reading and writing the Page's list of webhook fields.
- **Q58.1008 Figures.** `post_media_view`, `post_total_media_view_unique`, `post_clicks`; `views`, `viewers`, `total_interactions`. "Not given" is null.
- **Q58.1009 Whose account.** `accountOf` finds the Page or Instagram account in every request, also behind an object id (`<page>_<post>`); what names none is refused.
- **Q58.1010 Errors.** Codes into `refused`, `later`, `sign_in`, `not_found`, `unclear`; the text of Meta goes nowhere. `later` only for 429 and the codes whose page says nothing was done; every other 5xx is `unclear`.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| Recorded answers | every request against a recorded or documented answer; unknown members ignored; a missing id is `unclear` | 100 % | `pnpm test packages/posts-wire-meta` |

## What changes for people using the app

Nothing at release: the package is used by nobody yet.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/posts-wire-meta/**`, `docs/research/posting-meta.md`, `tools/posts/live-meta.mjs`, one line in `posts/wires.ts`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Sending, tokens, the Page's token (TPO1), stories, shopping tags, personal profiles.

## Decisions taken by default

- Instagram through Facebook Login, because deleting exists only there.
- The package is `packages/posts-wire-meta`.
- Videos only as Reels.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO10S01 | Facts | design | the research page | Opus, high | Opus, high | Q58.1001 |
| TPO10S02 | Package, requests, errors | build | frame, `errorOf` | Opus, high | Opus, high | Q58.1010 |
| TPO10S03 | Accounts | build | pages, accounts, permissions | Sonnet, medium | Opus, high | Q58.1002 |
| TPO10S04 | Facebook text, link, pictures | build | requests and answers | Sonnet, medium | Opus, high | Q58.1003 |
| TPO10S05 | Facebook Reel | build | three phases | Sonnet, medium | Opus, high | Q58.1003 |
| TPO10S06 | Instagram pictures | build | container, row, publishing | Opus, high | Opus, high | Q58.1004 |
| TPO10S07 | Instagram Reel | build | upload and state | Sonnet, medium | Opus, high | Q58.1004 |
| TPO10S08 | Look, change, delete | build | `readLook`, all fits | Opus, high | Opus, high | Q58.1005, Q58.1006 |
| TPO10S09 | Comments | build | hooks and answers | Opus, high | Opus, high | Q58.1007 |
| TPO10S10 | Figures | build | metrics | Sonnet, medium | Opus, high | Q58.1008 |
| TPO10S11 | Whose account | test | every request of the package, foreign ids | Opus, high | Opus, high | Q58.1009 |
| TPO10S12 | Acceptance | accept | live tool (not run), documents | Sonnet, medium | Opus, high | all |
