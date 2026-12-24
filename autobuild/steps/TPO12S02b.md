# TPO12S02b: What an answer that is no success means

## Gate

As `TPO12-COMMON.md` section 4, with step `TPO12S02b`. No full verify.

## Outcome

Every answer that is no success gets its class and a code of ours. The class decides whether a post is sent again: a wrong `later`, `sign_in` or `not_found` doubles it on a customer's profile, a wrong `refused` loses it.

## Read

- `autobuild/steps/TPO12-COMMON.md`; `docs/research/posting-google.md`: `## Errors`
- `packages/posts/src/wire.ts` lines 1 to 65 (`WireErrorClass` above all) and `errorOf` at its end
- `packages/posts-wire-google/src/{json,read}.ts`

## Owns

`packages/posts-wire-google/src/errors.ts`, `test/errors.test.ts`; `docs/DECISIONS.md`.

## Do not change

The paths under `protect` of this step.

## Interfaces

- `src/errors.ts`: `errorOf(r: WireResponse): WireError | null` (never throws; TPO12S05 adds `sent`), `failed(class, code, retryAfterMs?)`, `readAnswer<T>(r, read: (json: unknown) => T | null): WireAnswer<T>` (null is `unclear`, `unreadable`), and `CODES`, the closed list of every code of the package: `unknown`, `unreadable`, `not_approved`, `signed_out`, `no_right`, `gone`, `rate`, `invalid`, and those later steps use: `place_gone` (404 at create, TPO12S04), `rejected` (a post Google refused, TPO12S05), `not_verified` (`FoundAccount.blocked`, TPO12S03).

## The classes, in this order (where the research page differs, it wins; say so)

1. 1xx, 3xx, 408, 5xx: `unclear`, `unknown`, **before the body is looked at**: a tidy `{"error":{"code":503,"status":"UNAVAILABLE"}}` too.
2. 2xx: a member `error`: `unclear`, `unknown`. No JSON object: `unclear`, `unreadable`. Else null.
3. 4xx counts only with JSON `error` whose `code` is the HTTP status and whose `status` is the word of the row. Everything else (HTML, an empty body, `{}`, `[]`, `{"error":"blocked"}`, another code or word, 409, 499): `unclear`, `unreadable`. **So 401, 404 and 429 too: none is believed by its status alone** (`packages/posts/src/wire.ts`, `WireErrorClass`).

| Answer | Class, code |
| --- | --- |
| 403 or 429 with a member `quota_limit_value` `"0"` in `error.details[].metadata` | `refused`, `not_approved` (Q58.1207; before the rows below) |
| 401 `UNAUTHENTICATED` | `sign_in`, `signed_out` |
| 403 `PERMISSION_DENIED` | `refused`, `no_right` |
| 404 `NOT_FOUND` | `not_found`, `gone` |
| 429 `RESOURCE_EXHAUSTED` | `later`, `rate`; the wait from the header `retry-after` in seconds, at most 24 hours, else null |
| 400 `INVALID_ARGUMENT`, `FAILED_PRECONDITION` | `refused`, `invalid` |

The spec names 403 alone; Google documents 429 and, for "some services", 403: both are read. The quota is read from that member, never from Google's sentence; `"300"` there changes nothing. `OUT_OF_RANGE` is in no row, because no page names it for these calls: `unclear`. In the quota's row `error.status` may be `PERMISSION_DENIED` or `RESOURCE_EXHAUSTED`; a 403 `RESOURCE_EXHAUSTED` without the 0 is `unclear`. That the member is there is an assumption: without it a 429 is `later`, and the live check asks (`not_approved`). A comment at `errorOf` says: a class speaks of the one request that was answered; in answer to a look neither `refused` nor `not_found` says anything about the sending before it.

## Done when

- `test/errors.test.ts`: each row; each rule; every status 400, 401, 403, 404, 409, 429 with `''`, HTML, `{}`, `[]`, a wrong `code`, a wrong `status`; every status 500 to 599 with every word of the table; 2,000 generated answers (fixed seed) never throw and give a code of `CODES`; planted tokens and signed addresses in message, details and headers stand in no error.
- A test holds that every code of `CODES` has the form of the contract and stands there once.
- The gate's commands exit 0. The report names each row that differs from the research page, or `none`; `Rule 14: nothing generic in this step`.

## Out of scope

The member `sent` of `errorOf` (TPO12S05); 404 at a create (TPO12S04).

## Review

As section 5 of the common file. Plant in `errors.ts`: a 503 read by its body, a 429 by its status, the quota from the sentence, a 404 with `{}` as `not_found`. Then ask of each row: if Google had done the thing and still answered so, what would the caller do?
