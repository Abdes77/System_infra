# TPO10S01b: Facts: errors, contradictions, the live check

## Gate

`node autobuild/steps/tpo10-checks.mjs judged`, then `node tools/verify.mjs --only check`. No code, so no full verify.

## Outcome

`docs/research/posting-meta.md` is complete: every error code with a class and a reason, every contradiction between pages with what is built, and the questions only a live check can answer. A wrong word here doubles or loses a post on a customer's page.

## Read

- `autobuild/steps/TPO10-COMMON.md`; `docs/research/posting-meta.md` as TPO10S01a left it
- `autobuild/steps/TPO10S03.md`, "The rules, in this order" (the classes the plan expects)
- `docs/design/part-58.md` lines 83 to 135 (3.1 to 3.5) and 196 to 229 (section 6); `packages/posts/src/wire.ts`, `WireErrorClass`
- `docs/research/advertising-wire-meta.md`, "Error codes" (taken over with its day)
- Pages: `D/docs/graph-api/guides/error-handling`, `D/docs/graph-api/overview/rate-limiting`, `D/documentation/pages-api/error-codes.md`, `D/documentation/instagram-platform/instagram-graph-api/reference/error-codes.md`, the error parts of F3, F4, F6 and `page/video_reels` (`D` is `https://developers.facebook.com`); F8 `https://transparency.meta.com/enforcement/taking-action/transparency-for-ai-generated-media` (its text comes by script: what cannot be read keeps the design's day)

## Owns

`docs/research/posting-meta.md`; `docs/DECISIONS.md` (lines at its end).

## Do not change

Every other file.

## Form

- `## Error codes`: a table with the columns code, subcode, Meta's meaning, class, code of ours, page, day. A row for every code of the table in `TPO10S03.md`, the first cell written `<code>` or `<code>/<subcode>`, and for every other code the pages name for our requests. `later` and `not_found` only with the page's words that nothing was done. Where a page speaks against `TPO10S03.md`, say so under the table: TPO10S03 follows this page.
- `## Pages that differ`: what each page says and what is built. Among them:
  - **No page shows a Reel finished as `DRAFT` and finished again as `PUBLISHED`** (checked twice on 24 December 2026). The unseen first step is the upload that is not finished; the one finish is `PUBLISHED`. Q58.1003 of `autobuild/SPEC.md` says so. Correct it only if a page shows more.
  - 100/33 means three things at once (not there, no right, not possible) and never proves that a post is gone.
  - `ids=` in one request is closed to new apps since 4 November 2026: figures are asked one post at a time.
  - 50 or 100 posts a day at Instagram; `P/webhooks/setup` against `page/subscribed_apps` on Instagram's fields; `is_ai_generated` among the parameters for changing a Page post (F6) and nowhere at `photos` or `feed`.
- `## For the live check`: one line for each question, exactly `- <key>: <a question that yes or no can answer, ending with "?"> (live tool)` or `(by hand)`; `<key>` is `^[a-z][a-z0-9_]*$` and stands once. Every open point of design 3.4 that concerns Meta and every `Confirmed: no` of the sections has its question. At least: the longest text of a Page post; a field for AI on a picture; `is_published` on an unpublished post; deleting by our app, and what a refusal and a second delete look like; one container published twice; one Reel finished twice; `DRAFT` first; whether `subscribed_fields` replaces the list (`by hand`: the tool never writes it); a Reel's address, its `post_id` and changing its text; how long an upload is kept; whether an upload is taken when the app demands a proof of the secret; the first number of a post's id at a Page of the new kind.

## Done when

- The gate's commands exit 0.
- Every class has its reason; the report lists each row where the page and `TPO10S03.md` differ.
- The report has `For TPO9:` with every value of `packages/posts/src/rules/{facebook,instagram}.json` that a page contradicts or completes.

## Out of scope

Code; collecting requests again (correct a section only where you found it wrong, with page and day).

## Review

`TPO10-COMMON.md` section 5 is for code; here: open the error pages yourself and compare every row word by word. For each `later` and `not_found` ask: does the page really say that nothing was done? Then look for a `Confirmed: no` without its question. The report lists pages read and rows compared.
