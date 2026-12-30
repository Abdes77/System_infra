# TPO11S02b: The run over recorded answers

## Gate

As `TPO11-COMMON.md` section 4, with step `TPO11S02b`.

## Outcome

The run that measures the KPI TPO11-K1 and judges every reader of the package from now on. A hole in it lets wrong readers of six steps pass.

## Read

- `autobuild/steps/TPO11-COMMON.md`, above all sections 1 and 3
- **The exemplar** (as in TPO11S02a: `git fetch origin claude/final-build-tpo10`, then `git show c0ec6800d:packages/posts-wire-meta/<file>`): `test/recorded.test.ts`, `test/recorded/{run,run.test,requests,keys}.ts`; and `git show c0ec6800d:autobuild/reports/TPO10S02.review.md`: a good answer recorded with 503 passed there at first; "For later steps" names two things it does not try, which are tried here
- `packages/posts-wire-linkedin/src/{request,read,json,constants}.ts`; `packages/posts/src/wire.ts` (`WireRequest`, `WireResponse`, `WireError`)
- `autobuild/steps/TPO11S01a.md`, "Form" (29 keys; `accounts.facts` came later)

## Owns

`packages/posts-wire-linkedin/test/recorded.test.ts`, `test/recorded/**`; `docs/DECISIONS.md`.

## Do not change

- The paths under `protect` of this step.

## Interfaces

- `test/recorded/keys.ts`: `KEYS`, the 29 keys listed in `TPO11S01a.md` under "Form" and `accounts.facts` behind `accounts.names`, 30 in all, as a constant tuple, and `RequestKey`; `STATUS_ONLY = ['image.upload', 'video.finish', 'edit', 'remove']`, the keys whose page promises a status and shows no body. `test/recorded/open.json`: all keys now. `test/recorded/requests.ts`: `REQUESTS: Partial<Record<RequestKey, Recorded>>`, empty now; `Recorded { build(): WireRequest | null; read(r: WireResponse): WireAnswer<unknown>; needs: readonly string[] }` (`needs`: paths such as `body.elements.0.id` or `headers.x-restli-id`; `build` answers null for a notice; a request without a reader of its own reads with `errorOf(r, sent)`, no error being `value: null`).
- `test/recorded/run.ts`: `casesOf(key, entry, files): { name: string; run(): void }[]`, pure. **Each of these is a case of its own**, its name beginning with `[<key>] `:
  1. the key has its files: `request.json`, `answer.json`, one `error-*.json`; `needs` is empty for the keys of `STATUS_ONLY` and **for no other** (else a key passes that never tried a missing id);
  2. one for each file: its page is one of LinkedIn's (`learn.microsoft.com`, `www.linkedin.com`), its day exists, `confirmed` is there, and what is not confirmed has a `note`;
  3. `request.json` against `build()`, with the authorization header and `secrets` checked by the run itself (none of both for `video.part`);
  4. each `answer*.json` read as recorded, never with a status that is lost (1xx, 3xx, 408, 5xx); each `error*.json` read as recorded, one with a lost status only as `unclear`;
  5. each good answer with a body again with an unknown member at the head and the end of every object;
  6. `answer.json` with each path of `needs` removed, and again with null and with an empty text there: `unclear` (a path it does not hold fails the case);
  7. `answer.json` with 500, 503, 302 and 408 in place of its status, its body and headers kept: `unclear`;
  8. half a body, a body that is no JSON (HTML, `OK`), and `{}`, each without the headers of the good answer and with its status: `unclear`. Where the good answer has no body, half a body is `{"a":`. **For `STATUS_ONLY`** these three come with status 200, and for `video.finish`, whose good status is 200, `{}` is turned round: whole JSON beside the promised status must be read as the good answer, for the page promises no more; half a body and no JSON stay `unclear`. (The shared contract's fault `unreadable_after` is a 200 with half a body and asks for the same);
  9. a 400 with an HTML page: `unclear`;
  10. **401, 403, 404, 409, 422 and 429, each with an empty body, a cut one and one that is no JSON: `unclear`**, 18 cases by name.
  A notice (`build` null) has no request and no status: it needs `answer.json` alone, and of the answers only 1, 2, 4, 5, 6 and 8 are tried.
- `test/recorded.test.ts`: every case as a test of its own (the KPI counts them: at least 33 for a request of `STATUS_ONLY`, 34 for every other, 8 for a notice); `open.json` holds exactly the keys missing in `REQUESTS`; no folder without a key; one line `TPO11-K1 recorded answers: <n> of 30`.

## Done when

- `test/recorded/run.test.ts` proves the run on made-up keys: it passes when all is right, for one with a body, one of `STATUS_ONLY` with 204, `video.finish` and a notice, each with at least the numbers above; and it fails for each of the faults it looks for, one test per fault. Among them: a reader that takes a 401, 404 or 429 with an empty body for "not sent"; a good answer recorded with 503; an empty `needs`; a missing id read as a good answer; a `video.finish` that believes half a body, and one that refuses `{}`; an unreadable `remove`.
- The gate's commands exit 0, and the report has its line `Verify: open, the session runs it on the final commit`; `kpi` prints `0 of 30`.

## Out of scope

Any real request; any change in `src`.

## Review

As `TPO11-COMMON.md` section 5. Here above all: does the run really fail when an answer is misread? Write ten wrong readers yourself and see each fail. All later steps are judged by it.
