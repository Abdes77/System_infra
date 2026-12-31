# Spec of track TPO12: the wire for Google Business Profile

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 3.1 to 3.5, 6, 7.2 of it.** Turns a post into Google's local post and reads its answers.

Step ids are `TPO12S01` and so on; requirement ids `Q58.1201` to `Q58.1207`. Migrations: none. Feature keys: none. Branch `claude/final-build-tpo12`.
Needs: TPO9.

## Where the track starts

- `main` has no code for Google Business Profile. Advertising's research (`docs/research/advertising-apis-search.md`) names the interface; `connectors/types/google-ads.ts` (branch TADH) shows the sign-in.
- Pages: G1 to G8 of design 3.5. Local posts are still in version 4 of the interface, accounts and places in newer ones.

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

- **Q58.1201 Facts first.** `docs/research/posting-google.md`; the limits of text and picture are looked for once more and marked.
- **Q58.1202 Accounts.** Accounts, then their places with name and address; only verified places.
- **Q58.1203 Posts.** `STANDARD`, `OFFER` (code, address, terms, dates), `EVENT` (title, dates); button by `actionType`; one picture by address; `languageCode`. No phone number in the text: the button `CALL`.
- **Q58.1204 States and look.** `PROCESSING` is `not_yet`, `LIVE` published, `REJECTED` refused; look by the list of the place.
- **Q58.1205 Change and delete.** `PATCH` with `updateMask=summary`; `DELETE`.
- **Q58.1206 No figures, no comments.** The wire has neither member; the rules say so.
- **Q58.1207 Whose account and errors.** `accountOf` from `accounts/…/locations/…`; 403 with a quota of 0 is `not_approved`; every 5xx is `unclear`.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| Recorded answers | as TPO10 | 100 % | `pnpm test packages/posts-wire-google` |

## What changes for people using the app

Nothing at release: the package is used by nobody yet.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/posts-wire-google/**`, `docs/research/posting-google.md`, `tools/posts/live-google.mjs`, one line in `posts/wires.ts`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Reviews and answers to them, opening hours, products, questions (ended by Google).

## Decisions taken by default

- Google's own planning (`scheduledTime`) and repeated events are not used: our queue plans for all networks alike.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO12S01 | Facts | design | the research page | Opus, high | Opus, high | Q58.1201 |
| TPO12S02 | Package and errors | build | frame | Sonnet, medium | Opus, high | Q58.1207 |
| TPO12S03 | Accounts and places | build | pages of answers | Sonnet, medium | Opus, high | Q58.1202 |
| TPO12S04 | Posts | build | three kinds, buttons; rules without figures and comments | Sonnet, medium | Opus, high | Q58.1203, Q58.1206 |
| TPO12S05 | Look, change, delete | build | states | Opus, high | Opus, high | Q58.1204, Q58.1205 |
| TPO12S06 | Whose account | test | foreign places refused | Opus, high | Opus, high | Q58.1207 |
| TPO12S07 | Acceptance | accept | live tool, documents | Sonnet, medium | Opus, high | all |
