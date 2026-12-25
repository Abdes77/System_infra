# Spec of track TPO11: the wire for LinkedIn

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 3.1 to 3.5, 6, 7.2, 7.8 of it.** Turns a post into LinkedIn's requests and reads its answers, inside LinkedIn's narrow rules on data.

Step ids are `TPO11S01` and so on; requirement ids `Q58.1101` to `Q58.1108`. Migrations: none. Feature keys: none. Branch `claude/final-build-tpo11`.
Needs: TPO9.

## Where the track starts

- `packages/ads-wire-linkedin/src/{restli,request,errors,images,identities,lead-hook,constants}.ts` (merged): versioned header, encoded URNs, upload of an image, signature of a webhook. Copy no code between the packages by hand: what both need word for word (`restli.ts`) is handed on by `packages/linkedin-restli`. The file itself stays: `packages/ads-wire-linkedin/test/imports.test.ts` refuses every workspace import, so it cannot move with that suite unchanged; its package gets one more entry, `./restli`.
- Pages: L1 to L15 of design 3.5, with the page of access control and the schema of posts. They open with `curl` (24 December 2026, version 202611).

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
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; every step that changes code or tests (from TPO11S02a on) besides needs one full green verify and its review. TPO11S02a and TPO11S13 run `pnpm verify` on this machine, to its end, with exit 0 and the report line `Verify: exit 0`, which the gate compares with the log. For the steps between them the session that runs the build runs it once on the step's final commit, after the review, in a worktree of its own (`tpo11-checks.mjs prove`); the gate of the next step asks for it (`closed`), and TPO11S13 lists every such run with its commit. Orders 675 and 684; `autobuild/PLAN_REVIEW.md`, V2. It runs again at the closing after `main` is merged. `pg_ctlcluster 16 main start` before a database command.

## Requirements

- **Q58.1101 Facts first.** `docs/research/posting-linkedin.md`, with the terms that limit what is built (L9 to L12) word for word.
- **Q58.1102 Accounts.** The organisations the person administers, by the access-control finder; roles that may post (`ADMINISTRATOR`, `CONTENT_ADMINISTRATOR`). Names come from a second request. An organisation is listed once for each role: it is merged over all pages, the strong role winning. One account can be asked for by its id (`facts`).
- **Q58.1103 Posts.** Text, one or several pictures, article with our own title and picture, video in parts. The text is escaped by the reserved signs of L14; hashtags as hashtags; no mention. A 201 is `accepted` for every form: the look settles whether the post stands.
- **Q58.1104 Look.** Posts of the author, newest first, `viewContext=AUTHOR`; `PUBLISH_REQUESTED` is `not_yet`, `PUBLISH_FAILED` is `refused`; a state nobody named is `unclear` where it could be the lost post.
- **Q58.1105 Change and delete.** `commentary` by partial update; delete, 204 again when gone.
- **Q58.1106 Comments.** List by post, one, nested answer as the organisation, the notices of the webhook and the list of the last 60 days. The author is a URN; his name is asked for apart and marked for 24 hours (`commentNameHours` of the rule file; LinkedIn's Profile API page says "never store", which TPO6 has to settle for its table). LinkedIn sends notices only after a subscription for each administrator and organisation; its facts are recorded here and handed to TPO1, TPO6 and TPO9, for `CommentWire` has no place for it.
- **Q58.1107 Figures.** Share statistics by post (lifetime): impressions, unique, clicks, reactions, comments, shares. A post missing from the answer has 0 (its page says so), but null where the answer may be cut or mixes two kinds of id.
- **Q58.1108 Whose account and errors.** `accountOf` from author or organisation; 401, 403, 409, 422, 429 into the classes, each only with a body that can be read, else `unclear`; a 404, 409 or 422 in answer to a post is `unclear` too (it may already stand there); every 5xx is `unclear` unless its page says "not processed". Upload addresses under `www.linkedin.com/dms-uploads/`; videos in parts of 4,194,304 bytes (L15).

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| Recorded answers | as TPO10 | 100 % | `pnpm test packages/posts-wire-linkedin` |

## What changes for people using the app

Nothing at release: the package is used by nobody yet.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/posts-wire-linkedin/**`, `packages/linkedin-restli/**`, `docs/research/posting-linkedin.md`, `tools/posts/live-linkedin.mjs`, one line in `posts/wires.ts`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Personal profiles, mentions, polls, targeting, documents, keeping comments (TPO6 shows them).

## Decisions taken by default

- The rule file says `automatic: needs_yes`, `planAhead: false`. Only a written answer of LinkedIn changes them (12.TPO-3), by a reviewed change.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO11S01a | Facts: the pages and the requests | design | 29 requests and the terms, quoted | Sonnet, medium | Opus, high | Q58.1101 |
| TPO11S01b | Facts: errors, contradictions, the live check | design | classes with reasons, questions | Opus, high | Opus, high | Q58.1101, Q58.1108 |
| TPO11S02a | The packages, requests and reading | build | `linkedin-restli`, advertising's suite unchanged | Opus, high | Opus, high | Q58.1101, Q58.1108 |
| TPO11S02b | The run over recorded answers | build | the judge of the KPI | Opus, high | Opus, high | Q58.1101, Q58.1108 |
| TPO11S03 | Errors | build | classes, the closed list of codes | Sonnet, medium | Opus, high | Q58.1108 |
| TPO11S14 | Accounts and figures, and whose account a request names | build | organisations, roles, statistics, `accountOf` | Opus, high | Opus, high | Q58.1102, Q58.1107, Q58.1108 |
| TPO11S05 | Words, an article with our own picture, pictures | build | escaping, 2,000 hostile texts, nothing of a post lost | Sonnet, medium | Opus, high | Q58.1103 |
| TPO11S06 | Video, in parts | build | parts and state | Sonnet, medium | Opus, high | Q58.1103, Q58.1108 |
| TPO11S07 | Look, change, delete; the wire exists | build | `readLook`, the entry `linkedin` | Opus, high | Opus, high | Q58.1104, Q58.1105 |
| TPO11S15 | Comments: notices, list, one, answer, names | build | webhook, list of 60 days, `CommentWire` | Sonnet, medium | Opus, high | Q58.1106 |
| TPO11S10 | The whole wire | integrate | foreign ids, hostile answers, closed codes | Opus, high | Opus, high | Q58.1103, Q58.1106, Q58.1108 |
| TPO11S12a | A small LinkedIn before the pretended network, and the shared cases | integrate | the contract every wire passes | Opus, high | Opus, high | Q58.1103 to Q58.1107 |
| TPO11S12b | Histories: faults, kills, refusals nobody can read | integrate | 0 doubled posts | Opus, high | Opus, high | Q58.1103 to Q58.1107 |
| TPO11S11a | The live tool: nothing stays on the page | build | `tools/posts/live-linkedin.mjs`, written and not run | Sonnet, medium | Opus, high | Q58.1101, Q58.1105 |
| TPO11S11b | The live tool: every form and the open questions | build | 42 questions in two parts, written and not run | Sonnet, medium | Opus, high | Q58.1101, Q58.1105 |
| TPO11S13 | Documents and acceptance | accept | documents, KPI, the closing runs, the full verify | Sonnet, medium | Opus, high | all |
