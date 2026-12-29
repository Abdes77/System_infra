# TPO9S08b: Pretended networks: the rest

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S08b` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

The pretended networks also have accounts in pages, changes, removals, comments and figures, each exactly where the rule file says so.

## Read

- `packages/posts/src/stand-in/`, `test/stand-in/`, `src/wire.ts` (`CommentWire`, `figures`, `accounts`)
- `docs/design/part-58.md` lines 384 to 400 (7.8, 7.9)

## Owns

`packages/posts/**`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S08b: `.
- `src/stand-in/` keeps its list of imports; the judge of TPO9S08a is used for a changed text and not written again.

## Interfaces

Added to `pretendedWire` and `PretendedNetwork`:

- `accounts`, `readAccounts`: at most two accounts a page, then the next; `granted`; `facts` where the account's own numbers matter (X, TikTok, Instagram). An account can be `blocked`.
- `edit` where `rules.edit` is `text`; `remove` where `rules.remove` is `api` (a second time: `not_found`); at TikTok neither member is there. A changed text is judged like a new one; `StandingPost.edited` says so.
- `comments` where `rules.comments` is not `none`: `hook` for `inbox` networks (signature: a plain sum of our own over body and secret, compared in constant time; `verify` never throws), `list` with pages and answers under a comment, `one`, `answer`, `hide`; `notices` and `names` at LinkedIn. On the network: `comment(post, { text, author, now, under? }): CommentNotice`, `editComment`, `removeComment`, `hideComment`, and `noticeOf(notice): { headers; body }` as the webhook would bring it, so that a test can repeat and mix them up.
- `figures` where the rules name any: `setFigures(post, values)`; a figure never set is `null` at Facebook and Instagram; at LinkedIn a post missing in the answer is 0 (TPO11 Q58.1107).
- `save` and `load` hold all of it; every fault works on these calls too.
- `wireCases` gets cases for all of these, each only where the wire has the member.

`docs/DECISIONS.md`: two accounts a page; the plain signature is no pattern for a real one.

## Done when

- `test/stand-in/beside.test.ts`: all seven: the members are there exactly as the rules say; three accounts over two pages; change, remove, remove again; a comment from notice to answer, edited, removed, hidden, twice, in the wrong order; a wrong signature, an empty secret, a body that is no JSON; figures given, not given, 0; `lost_after` at `remove` and at `answer` with what stands there.
- Saved and loaded in the middle it goes on.
- The gate's commands exit 0; the tests of TPO9S08a are unchanged but for the list of members.

## Out of scope

The inbox, life spans of comments (TPO6), real signatures (wire tracks).
