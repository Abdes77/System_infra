# TPO11S02a: The packages, requests and reading

## Gate

As `TPO11-COMMON.md` section 4, with step `TPO11S02a`; besides `pnpm install --frozen-lockfile` and `pnpm test packages/ads-wire-linkedin`.

## Outcome

`packages/linkedin-restli` and `packages/posts-wire-linkedin` exist and are held pure by checks; the second can write a request and read JSON of LinkedIn safely. The wire of advertising behaves as before. No request of a post yet.

## Read

- `autobuild/steps/TPO11-COMMON.md`
- `packages/posts/src/wire.ts`; `packages/posts/{package.json,tsconfig.json,tsconfig.test.json}`; `packages/posts/src/time.ts`
- **The exemplar:** track TPO10 built and reviewed the same frame for Meta. `git fetch origin claude/final-build-tpo10`, then read, never check out: `git show c0ec6800d:packages/posts-wire-meta/<file>` for `package.json`, `src/{json,time,read,request}.ts`, `test/{pure,read,request}.test.ts`; and "Found and changed" of `git show c0ec6800d:autobuild/reports/TPO10S02.review.md`, whose mistakes are not made again. It is our own code: take the form over. What differs here: ids are URNs, values go through Rest.li's encoding, no proof in the address, `bodyOf`, paging by `start`, other headers. This package stands alone and imports nothing of that one.
- `packages/ads-wire-linkedin/{package.json,src/restli.ts,src/request.ts}`, `packages/ads-wire-linkedin/test/imports.test.ts` (`src` and `test` are not to be changed)
- `docs/research/posting-linkedin.md`, "Pages read", "Common to every request" and `accounts.list`

## Owns

`packages/linkedin-restli/**`; `packages/posts-wire-linkedin/**`; one entry in `packages/ads-wire-linkedin/package.json`; one line each, in the order of the list, in `.dependency-cruiser.cjs` (folder list; `allowed`; the loop of `script-sdk`; a rule) and `tools/checks/layout.mjs`; `pnpm-lock.yaml`; `docs/DECISIONS.md`.

## Do not change

- The paths under `protect` of this step: the types and samples of TPO9 and the other wires are read by several tracks; the sources and tests of `ads-wire-linkedin` prove that advertising stays as it is. No rule of a shared list is loosened, only lines are added.

## Interfaces

- `packages/ads-wire-linkedin/package.json`: `exports` gets `"./restli": "./src/restli.ts"`, nothing else. Why the file does not move: `TPO11-COMMON.md` section 1. A line in `docs/DECISIONS.md`.
- `packages/linkedin-restli` (`@erp/linkedin-restli`): `src/index.ts` alone, one clause `export { fields, list, literal, record, value, type Written } from '@erp/ads-wire-linkedin/restli'`; `package.json` in the form of `packages/posts/package.json` with that one dependency.
- `packages/posts-wire-linkedin/package.json`: name `@erp/posts-wire-linkedin`, the same form, entry `.` only, dependencies `@erp/posts`, `@erp/linkedin-restli` (`workspace:*`) and `@noble/hashes` (`catalog:`).
- `.dependency-cruiser.cjs`: `'packages/linkedin-restli': [T('ads-wire-linkedin', { subs: ['restli'] })]`, `'packages/posts-wire-linkedin': [T('posts'), T('linkedin-restli')]`; both skipped in the loop of `script-sdk` as `packages/posts` is; one rule in the form of `posts-core` (no Node built-in in `src`) for both. `tools/checks/layout.mjs`: both names in the list of packages.
- `src/json.ts`: `readJson(body: Uint8Array): unknown`, `undefined` for what is no JSON or no UTF-8; whole numbers beyond `Number.MAX_SAFE_INTEGER` become text with every digit.
- `src/time.ts`: `msOf(text)`, `instantOf(ms)` as in `packages/posts/src/time.ts`; `linkedInInstant(value: unknown): string | null` reads milliseconds since 1970 (a whole number above 0, or digits), else null.
- `src/ids.ts`: `organizationUrn(id)` (digits only, else `TypeError`), `organizationIdOf(urn): string | null`; `isPostUrn(x)` (`share` or `ugcPost`, 1 to 25 digits); `commentOf(x: unknown): { urn; thread; id } | null` reads a comment's URN in the long form and as the notice writes it (`urn:li:comment:(activity:63434434348, 12345)`: thread without `urn:li:`), each with or without a blank behind the comma (the notice's decorated `entity` is long and has one), and gives the long form without it; `imageUrn`, `videoUrn`, `personIdOf`. Everything else is null.
- `src/read.ts`: `at(x, ...path)` (own members only), `textOf` (not empty, else null), `wholeOf` (0 or more), `pageOf(json, start: number, count: number): { items: unknown[]; next: number | null } | null`: `elements` that is no list is null. `next` is `start + count` when `paging.links` holds `rel` `next`, or when the page is full and names no links; it is never read out of LinkedIn's address.
- `src/request.ts`: `get(path, query, account?)`, `finder(…)`, `batchGet(…)`, `post(path, body, { account?, query? })`, `patch(path, body, account)`, `del(path, account, query?)`; the names in them follow the research page. Header `authorization: Bearer {{secret:oauthAccessToken}}`, `linkedin-version` (not for a path below `v2`: its page shows the protocol header alone), `x-restli-protocol-version: 2.0.0`, `x-restli-method` where the page asks for it; `secrets` `['oauthAccessToken']`; a body as JSON with `content-type: application/json`. Values go through `value`, `list`, `record`. `src/request.ts` hands these three and the type `Written` on to the other files of `src`, for it alone may import `@erp/linkedin-restli` and no step before TPO11S10 may change it. `query` is `Readonly<Record<string, Written>>`, not the exemplar's texts and numbers: later steps write `ids=List(…)`, `ids=List((id:…),…)` and `timeRange=(start:<ms>)`. `path` is the list of its segments, each a name of ours or a `Written`, beginning with `rest` or, for the names of persons, `v2`. A test builds one address of each of these forms. They refuse, with a `TypeError`: a path segment that is empty or only dots, half a character in a text, `{{` in path, query or `account` (placeholders are filled in addresses and headers only, so a customer's text in the **body** may hold `{{secret:x}}` and arrives as it is), an address over 8,000 and a body over 262,144 bytes.

## Done when

- `test/pure.test.ts` holds the rules of `TPO11-COMMON.md` section 1 over the real files of both packages, tests included, and refuses each planted fault (the exemplar's form, with the packages allowed per file).
- `test/restli.test.ts`: `@erp/linkedin-restli` hands on exactly the five functions, the same ones (`===`) as `../../ads-wire-linkedin/src/restli.ts` (by this path: the package does not name advertising's as a dependency); the URN of a comment is encoded whole. The suite of `packages/ads-wire-linkedin` passes and `git diff --stat -- packages/ads-wire-linkedin/src packages/ads-wire-linkedin/test` is empty.
- `test/request.test.ts` and `test/read.test.ts` cover every refusal and every form named above, an id of 20 digits sent as a bare number and U+0000 in a text among them.
- `docs/DECISIONS.md`: a line on `restli.ts`: it stays in advertising's package, a neutral package hands it on, which is the unusual direction, and it can move once `packages/ads-wire-linkedin/test/imports.test.ts` may be changed.
- `node tools/checks/layout.mjs` and the gate's commands exit 0, and the report has its line `Verify: exit 0`.

## Out of scope

The run over recorded answers (TPO11S02b); `src/index.ts` with exports (TPO11S07; until then it holds `export {}`), `errorOf` (TPO11S03), `accountOf` (TPO11S14).

## Review

As `TPO11-COMMON.md` section 5. Above all: is anything of advertising's wire different for its callers? Does `pure.test.ts` really refuse what section 1 forbids? Can a value get into an address without being encoded?
