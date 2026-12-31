# TPO9S02: Rules with sources

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S02` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.

Besides, **one full `pnpm verify` by the builder, last**, so that a break outside the package shows early. It takes 1,050 to 1,950 s here, more than one shell call may last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/tpo9-verify.log 2>&1; echo "exit $? in $(($(date +%s) - S)) s" >> .tmp/tpo9-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/tpo9-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0

Start no other `tools/verify.mjs` beside it. If a test outside your work fails, run it once alone and write both results into the report; repair it only if this track broke it. Report line, at the start of a line: `Verify: exit 0 in <n> s`. The reviewer does not repeat it: after a change he runs the gate's commands.

## Outcome

`rulesOf(network)` answers what a network allows, from one JSON file each, every number with its page. A file with a number without a source is refused.

## Read

- `docs/design/part-58.md` lines 83 to 133 (3.1 to 3.4), only to compare the table below
- `packages/posts/src/rules.ts`, `src/index.ts`, `test/pure.test.ts`, `test/surface.test.ts`

## Owns

`packages/posts/**`; `pnpm-lock.yaml`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S02: `.
- `zod` (in the catalog) reads the files; nothing else is needed.

## The values

**You invent no value and raise no `confirmed`.** Everything stands here; nothing comes from memory. `rev` is 1. "(f)": `confirmed: false` with a `note`; everything else is `confirmed: true`. "note": the page allows more, we build this much. In a `ByForm`, one value stands for all four forms. The code behind a value is its page.

| | facebook | instagram | linkedin | google_business |
| --- | --- | --- | --- | --- |
| text | 63,206 (f) F1 | 2,200; 30 hashtags; 20 mentions I2 | 3,000 L8 | 1,500 (f) G2 |
| link | `text` field; others in_text F1 | none I2 | `text`, `picture` field; others in_text L1 | field G1 |
| linkTitle | null | null | required, `max` null (TPO11S01 reads it) L1 | null |
| pictures | max 10 (f: "several"); 10,000,000 bytes; by address; F3 | max 10 (note: 20); 8,000,000 bytes; width 320 to 1,440; ratio 0.8 to 1.91; `oneRatio`; by address; I2 | max 10 (f: "several") L1; `maxPixels` 36,152,319 L5; `altMax` 4,086 L1; by bytes L5 | max 1 (note); `minBytes` 10,240; 250 wide and high; by address; G2b |
| video | mp4; 3 to 90 s; 540 × 960 at least; ratio 0.5625 both; by address; F4 | mp4, mov; 3 to 900 s; 300,000,000 bytes; by address; I2 | mp4; 3 to 1,800 s; by bytes; parts 4,194,304, rest own; L15 | null |
| mediaNeeded | no | yes | no | no |
| aiMark | picture line_if_photographic F8, video field F4 | field, field I2 | file, file | file, file |
| automatic, planAhead | allowed, true | allowed, true | needs_yes L10, false L9 | allowed, true |
| once | look F1; video two_step F4 | two_step I1 | look L1 | look G2 |
| edit, remove | text F1, api (f) F6 | none I3, api I3 | text L1, api L1 | text G1, api G1 |
| comments (hours of text, name) | inbox F5 | inbox I4 | live (48, 24) L11 | none G2 |
| figures (days) | shown, reached, clicks | shown, reached, interactions | shown, reached, clicks, reactions, comments, shares (365 L7) | none |
| perDay | video 30 F4; others null | 50 I1 | null | null |
| phoneInText | yes | yes | yes | **no** G3 |

| | tiktok | x | youtube |
| --- | --- | --- | --- |
| text | 2,200 T1 | 280 X1, `x_weighted` (page: the package `twitter-text`, XT) | 5,000; refused `<`, `>`; Y1 |
| title | null | null | 100, required, `utf16`; Y1 |
| link | none (f) T1 | in_text X1 | in_text Y1 |
| pictures | null | max 4 (note: 20) X1; by bytes (f) X1 | null |
| video | mp4 (f); by bytes; parts 5,000,000 to 6,291,456, rest in_last; T4 | mp4 (f); by bytes (f); parts most 5,000,000 (f), rest own; X1 | mp4 (f) Y2; by bytes Y5; parts most 5,000,000 (note: ours), step 262,144, rest own; Y5 |
| mediaNeeded | yes | no | yes |
| aiMark | field, field T1 | field, field X1 | picture file, video field Y1 |
| automatic, planAhead | needs_yes T2, false T2 | allowed, true | allowed, true |
| once | look T1 | keyed X1 | two_step Y1 |
| edit, remove | none T1, by_hand T1 | none (note: X has an edit; not built) X1, api X3 | none (note: not built) Y1, api Y1 |
| comments | none T3 | none (note: a choice, design 16) X3 | live (720, 720) Y3 |
| figures | none | none | none yet; 30 days Y3 |
| perDay | video 15 T2; others null | null | video 100, `perDayOf: app` Y2 |
| price | null | 15,000; 200,000; 5,000 X2 | null |

- Everywhere else: `count` is `utf16` and (f), "the page names no way of counting; UTF-16 never counts less than characters"; `formats` of pictures `['jpeg']`; `title`, `linkTitle`, `codecs`, `price`, `advised`, `refused` (empty) and whatever the table does not name null; `phoneInText` true; `perDayOf` account; `parts.least` and `parts.step` 1. In a row a code stands for all values before it back to the last code.
- `choices` (keys and answers are ours; the wire track reads the page). TikTok T2: `visibility` (everyone, friends, followers, only_me), `comment`, `duet`, `stitch` (on, off), `advertising` (none, own, partner), `music_declared` (yes); all `one`, all required. YouTube Y1: `made_for_children` (yes, no), required. Google G1: `topic` (standard, offer, event) and `button` (learn_more, book, call), not required; only `when` topic is offer or event: `heading` text, `from` date, `to` date, required; only when it is offer: `code` text, `terms` text, `redeem_at` address, not required. `max` of a text null until TPO12S01 reads the page.

### The pages

Fetched on 24 December 2026, each answered 200 with the title expected, except T3 (not fetched), XT (its npm page not opened; the numbers come from the package itself) and Y5 (read with a page reader only). `read` is `2026-12-23`, for F4, I2, Y1 and Y5 `2026-12-24`.

| Code | Address |
| --- | --- |
| F1, F4 | https://developers.facebook.com/docs/pages-api/posts, https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| F3, F5, F6 | https://developers.facebook.com/docs/graph-api/reference/page/photos, https://developers.facebook.com/docs/graph-api/webhooks/reference/page, https://developers.facebook.com/docs/graph-api/reference/page-post |
| F8 | https://transparency.meta.com/enforcement/taking-action/transparency-for-ai-generated-media |
| I1, I4 | https://developers.facebook.com/docs/instagram-platform/content-publishing, https://developers.facebook.com/docs/instagram-platform/comment-moderation |
| I2, I3 | https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media, https://developers.facebook.com/docs/instagram-platform/reference/instagram-media |
| L1, L5, L15 | https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api, `…/shares/images-api`, `…/shares/videos-api` (the same beginning up to `/community-management`) |
| L7 | https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics |
| L8, L9 | https://www.linkedin.com/help/linkedin/answer/a528176, https://www.linkedin.com/legal/l/api-terms-of-use |
| L10, L11 | https://learn.microsoft.com/en-us/linkedin/marketing/developer-ai-policy, https://learn.microsoft.com/en-us/linkedin/marketing/data-storage-requirements |
| G1, G3 | https://developers.google.com/my-business/content/posts-data, https://support.google.com/business/answer/7213077 |
| G2, G2b | https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts, https://developers.google.com/my-business/reference/rest/v4/accounts.locations.media |
| T1, T2, T4 | https://developers.tiktok.com/doc/content-posting-api-reference-direct-post, https://developers.tiktok.com/doc/content-sharing-guidelines, https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide |
| T3 | https://business-api.tiktok.com/portal/docs |
| X1, X2, X3 | https://docs.x.com/x-api/posts/create-post, https://docs.x.com/x-api/getting-started/pricing, https://docs.x.com/x-api/posts/manage-tweets/introduction |
| XT | https://www.npmjs.com/package/twitter-text |
| Y1, Y2, Y3 | https://developers.google.com/youtube/v3/docs/videos, https://developers.google.com/youtube/v3/docs/videos/insert, https://developers.google.com/youtube/terms/developer-policies |
| Y5 | https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol |

## Interfaces

- `src/rules/<network>.json`, `src/rules/schema.ts` (`readRules(input: unknown): ChannelRules`, throws one error that lists every problem), `src/rules/index.ts` (`rulesOf(network)`: read once at load, deeply frozen, a TypeError for an unknown name such as `__proto__`).
- The schema: no unknown member; every number has a source with exactly its path in `what` (only `perDay` and `price` may stand for all below them; no source needed for `rev` and for `parts.least` or `parts.step` of 1). A source too for `text.count`, `once`, `edit`, `remove`, `comments`, `link`, `pictures.by`, `video.by`, a `linkTitle`, a `text.refused` that is not empty, and for `automatic`, `planAhead`, `phoneInText`, `aiMark.picture`, `aiMark.video` where they restrict. No source for a path that is not there; `page` https; `read` a real day (compare the text; `src/time.ts` does not exist yet, so use zod's own `iso.date`); a `note` where `confirmed` is false; `from` not above `to`.
- `docs/DECISIONS.md`: the built values the design does not have (10 pictures at Facebook, LinkedIn and Instagram, 4 at X, 1 at Google; megabytes read as 1,000,000 bytes, the stricter; UTF-16; 262,144 at YouTube); that LinkedIn's escape signs are not counted until TPO11S01 has read L14; and: "Full `pnpm verify` runs in TPO9S02 and TPO9S10 only, not in every step as `COORDINATION.md` section 7 says: a pure package nobody imports, so a break outside it can only come from the shared lists, which S01 and S02 fill (planner, `autobuild/PLAN_REVIEW.md`)."

## Done when

- `test/rules.test.ts`: the seven files read; per network a golden object with the table above, written by hand and not from the files; a planted fault for each rule of the schema (a number without source, a wrong path, an unknown member, a false day …) refused with its path; frozen at every depth; every (f) above is `confirmed: false` and nothing else is.
- The gate's commands exit 0; `Verify: exit 0 in <n> s` stands in the report.

## Out of scope

Reading a platform's page again (each wire track does); any use of the numbers.
