# TPO10S08b: The account guard: headers, values, names

## Gate

As `TPO10-COMMON.md` section 4, with step `TPO10S08b`.

## Outcome

`accountOf` is the guard that keeps one tenant's request from reaching another's account (Q58.1009). Today it reads the address and the names in the body, and passes a request whose headers, values or oddly written names make Meta do something else. After this step it knows only what this package writes. Two readers also stop believing answers that contradict themselves.

## Read

- `autobuild/steps/TPO10-COMMON.md`
- `packages/posts-wire-meta/src/**`; `test/{account-of,accounts,errors}.test.ts`; `test/recorded/requests.ts`
- `packages/posts/src/wire.ts` (`WireRequest`, `accountOf`)
- `docs/research/posting-meta.md`, "What the pages do not tell" (the line on `is_transient`)

## Owns

`packages/posts-wire-meta/src/{account-of,accounts,errors,request}.ts`; `src/facebook/{reel,look}.ts` and `src/instagram/{post,look}.ts` (only where a list for `fields` is taken from); `test/{account-of,accounts,errors}.test.ts`; `test/facebook/post.test.ts` (only the request of the stand-in `look`); `test/facebook/reel.test.ts` (only `lookOnce`); `test/recorded/granted/**`; the line on `is_transient` of `docs/research/posting-meta.md`; `docs/DECISIONS.md`.

## Do not change

- The paths under `protect` of this step.
- What a request says that the wires write today: address, headers and body stay sign for sign, and no `request.json` changes.

## Interfaces

**Only stricter.** A request that is null or a `TypeError` today never gives an account afterwards; a request that gives one gives the same or none. That a row answered by `account` repeats it for a foreign object too (`DELETE /4002_9001` with account 3001) is meant so: a post's id can begin with another number (`TPO10-COMMON.md` section 1). It stays.

`src/account-of.ts`, for both wires, on the request as the wire wrote it (placeholders not yet filled):

| What is read | Passes | Else |
| --- | --- | --- |
| Headers | exactly `authorization` with the text of `request.ts`, and with a body exactly `content-type: application/json` besides; no other name in any spelling | null |
| The address | as today, and no `;` | null |
| Names in the query | `fields`, `limit`, `after`, `hide`, written plainly, each once; last, once and only there `appsecret_proof={{secret:appSecretProof}}` | null; for a name of the last row but one a `TypeError` |
| Values in the query | can be decoded, no `{{` | null |
| `fields` | in a `GET`, exactly one of the lists of the table `FIELDS` for this wire and edge | null |
| Names in the body | `^[a-z_]+$`, not `fields` | null |
| Names that carry a credential or mean another request, in query or body: those of today, `access_token`, `appsecret_proof` (in a body at any depth, by the walk of `request.ts`), `asyncbatch`, `include_headers` | never | `TypeError` |
| A path that begins with `me` | `accounts(page)` and `granted()` as this package writes them: null, as today | `TypeError`, for null is what the sender lets through there, and the list without our `fields` answers the token of every Page |

- **`FIELDS`** is one closed table in `account-of.ts`: by wire and edge (`''` for the object itself, and `me`), the lists a request may ask for, word for word. The builders of S04 to S08 take their list from it, so it stands once. Not a pattern: `feed`, `conversations` and `access_token` are plain names too. A `GET` without `fields` is judged as today, but for `me`.
- Text in a value of the body is never judged: a customer may write `{{secret:x}}`, `access_token` or `&method=delete` in a post. A body too deep for the walk is null.
- An upload (`uploadOf`) and a `bodyOf` stay null; the upload is held by its address.

`readGranted` (`src/accounts.ts`): one permission with two different `status` makes the answer `unclear` (declined and granted read as granted today); the same twice counts once.

`errorOf` (`src/errors.ts`): `is_transient: true` turns `sign_in` into `unclear`, `unknown` too, as `refused` and `not_found` already: one passing failure would sign a customer out of every channel. `later` stays. This wins over rule 3 of TPO10S03; correct the line of the research page.

**Old tests that change, none looser** (each with its reason in `docs/DECISIONS.md`): the helpers of `test/account-of.test.ts` send `content-type` with a body, and so does its test of a body of bytes; its row with `subscribed_fields` in the query has it in the body, as TPO10S11 writes it; `/me`, `/me/feed` and `POST /me/accounts` are a `TypeError` and no longer null; 190 with `is_transient` is `unclear`; the stand-in `look` of `test/facebook/post.test.ts` asks for the list of the real look, not for `fields=id` (Instagram's asks for the container's list already). `lookOnce` of the 2,000 histories in `test/facebook/reel.test.ts` asks by the real `look` and `readLook`, no longer by `reelState` alone; its three `never` tests stay as they are, and a count of the histories that shifts is explained in the report, never lowered.

## Done when

- **Each of these gives no account**, with `account` 3001 and without, null or `TypeError` as the table says: `POST /3001/feed` with the body `{"message":"&method=delete&ids=4002&x="}` and `content-type` `application/x-www-form-urlencoded`, `text/plain`, none, or a second header `Content-Type`; `x-http-method-override` with and without a body; `GET /4002` with `fields` `access_token`, `access%5Ftoken`, `access_token,feed{message}`, `feed`, `media{comments{text}}`; `GET /3001` with `conversations{messages{message}}`, `business_discovery.username(x){media}`; a list of another edge, and each list of ours with one name more; `?access_token=x`, the body `access_token`, also three levels deep; `{{secret:oauthAccessToken}}` as `fields` and as `message` in a query, `x={{secret:clientId}}`; no proof, two, one that is not last; body names `Method`, `IDS`, `Batch`, ` ids`, `ids `, `ids.x`, `ids%5B%5D`, `asyncbatch`, `include_headers`, `fields`; `?fields=a;ids=4002;method=delete`.
- `GET /me/accounts` without `fields`, without `limit`, with `fields=access_token`, with one name more or a strange header, and `/me/permissions` with a query are a `TypeError`; `accounts(null)`, `accounts('QQ==')` and `granted()` stay null.
- **Every request the wires really write still names its account**: each entry of `test/recorded/requests.ts` that has a `build`, but for `accounts`, `granted` and `fb.reel.upload`, which stay null, and by hand every other form of S04 to S08 (first and later pages, a post that begins with another number, a Reel, a row's child, a text that holds `{{secret:oauthAccessToken}}` and `access_token`).
- 20,000 generated requests (fixed seed; headers, queries, bodies, ids, `account`): an account that is given is the one in the address or in `account`, and the headers, names and `fields` are ours. The report says that the guard of the commit before was run beside the new one over the same requests (a script outside the repository) and that none of its nulls or errors became an account.
- `test/accounts.test.ts` and a recorded `error-<case>.json` of `granted`: declined and granted, granted and declined, granted twice. `test/errors.test.ts`: 102, 190 and 463 with `is_transient` `true`, `"true"`, `false`, with and without a `DELETE`.
- The gate's commands exit 0; the report has its `Verify:` line.

## Out of scope

Which ids belong to a channel (TPO1, TPO2, TPO6); the lists of comments, figures and webhook fields (TPO10S10, S11).

## Review

As `TPO10-COMMON.md` section 5. Above all: write your own requests that Meta would read as another one than the guard does (a header, a name, a value, an encoding, a member twice), and see whether one that a wire writes is refused.
