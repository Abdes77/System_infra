# Review of TPO12S02c

Six problems found and fixed in the working tree, two left open below. No frozen contract file and no path under `protect` was changed. `autobuild/state.json` shows a change that is the orchestrator's, not mine.

## Found and changed

1. **`webAddress` refuses good links after a while** (`src/read.ts`; serious, there since TPO12S02). It asked `URL.canParse`. Node 22.24 answers false for a host with a Latin-1 letter (`https://müller.de/a`) once the engine has optimised that call; seen in plain `node` after some thousand calls. A German shop's link would pass `checkPost` and then fail at sending, depending on how long the server runs. Now `new URL` in a `try`. Test: `takes a host with an umlaut also when asked very often` (red with `canParse`). A comparison of 200,000 generated addresses with `isHttps` of `checkPost` then found none that the check takes and `webAddress` refuses.
2. **Wrong readers passed the run** (`run.ts`; medium). All now fall in `Google's error under another status is unclear`:
   - a reader that takes the good body before it looks for a member `error` under 200;
   - one that believes `NOT_FOUND` at any 4xx, 408 too;
   - one that believes 404 `NOT_FOUND` whose `code` is missing or 500.
3. **Waits** (`run.ts`; minor). The run accepted `retryAfterMs: 0` and a wait on `refused` or `unclear`. Item 8 says 0 is no wait and a wait stands on `later` alone; the run now asks so.
4. **Wrong requests passed the run** (`run.ts`; medium): an address that is an object (a `URL`, or a `toString` that says two things), a computed member (a getter) of the request or the headers, and a query member `__proto__`, which vanished in the object the run collected it in. All three now fall in the request case.
5. **A check without a test** (minor): decoding body bytes without `fatal` left everything green. Test added.
6. **`docs/DECISIONS.md`** (minor): "the two lengths of an address" of the brief are 2,048 for a link and 8,000 for a picture; the builder's line gave the limits of a request. One line added at the end, which also records points 1 to 4.

`run.test.ts` has a plant for each of these. Three lists of falling cases (`[status alone]`, `[foreign word as refusal]`, `[foreign word as code]`) grew by one case, because the run asks more; they are still written out in full. An overlong comment line in `read.ts` was wrapped.

## Left as it is

- **For the other tracks:** `URL.canParse` also stands in `packages/ads-wire-linkedin/src/ads.ts`, `packages/ads-wire-meta/src/media.ts` and, in `packages/server/src`, `procedures/webhooks.ts`, `sso/connections.ts`, `sso/fetch.ts`, `advertising/transport/pacing.ts`. I did not test those callers; any that takes a host with an umlaut has the same fault. They lie outside this step.
- The brief refuses U+E0000 to U+E007F in an address; `checkPost` takes them inside the flag of a part of a country (England). A link with that emoji written out passes the check and is refused by the wire. Kept as the brief says.
- The run still lets pass a reader that believes 203, 205, 207, 299, 304 or 503 alone. The brief lists the statuses; `errors.test.ts` holds 299 and 503 for `errorOf`.
- The limit of 8,000 for an address in `request.ts` cannot be reached (query 4,000, ids 128), so no test holds it. The builder says so too.

## Mistakes planted

36, one after the other, each file restored. 34 were red at once:
- The four of the brief: 206 as a success (`errors.test.ts`), the path without `typeof` (`request.test.ts`), the token limit before encoding (`read.test.ts`), `NEARLY_EMPTY` in both cases (`removed.test.ts`).
- `errors.ts`: `code` not compared, a row `403 RESOURCE_EXHAUSTED`, a wait of 0, the quota of 0 at any status (`errors.test.ts`).
- `request.ts`: either path without its end, 21 levels, the query one shorter, a boxed NaN, half a character in a name (`request.test.ts`).
- `read.ts`, `time.ts`: the length one shorter, `max` 8,000 by default, U+2069 and U+E0000 let through, `{{` let through, `instantOf` without `typeof` (`read.test.ts`).
- `run.ts`: thirteen checks loosened one by one (`run.test.ts`).
- `contract-beside.ts`: `NEARLY_EMPTY` in no case (`removed.test.ts`).

Green were the limit of 8,000 (above) and the strict bytes (point 5, red now).

## Old and new run compared

Nothing is asked less than before: no case is gone, `{}` is asked at every status for every key, the codes are a part of the old form, and no `toEqual` became a `toContain`. The plants the builder narrowed to the recorded error still fall in the case they name. Without `removedIsEmpty` the shared cases give the same answers under the same names.

## Run

- `pnpm test packages/posts-wire-google`: 664 passed, 1.6 s. `pnpm test packages/posts`: 4,420 passed.
- `tpo12-checks.mjs step TPO12S02c` and `contract TPO12S02c`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- Not run: the full `pnpm verify` (common file, section 5) and `tpo12-checks.mjs verified`.

Read: the brief, the common file, the builder's report, the whole diff; all of `src`; `run.ts`, `run.test.ts`, `requests.ts`, `keys.ts`, the four other tests of the package in full or in the diff; `contract-beside.ts` and `sending.ts` around the change; `check/hosts.ts` and `check/signs.ts` of `packages/posts`; `## Errors` of the research page. No recorded file exists yet, so there was none to compare with its section.
