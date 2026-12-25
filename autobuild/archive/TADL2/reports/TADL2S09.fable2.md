VERDICT: no edit weakens a check

Second isolation reading of TADL2S09: the reviewer's edits to the tests of the door (`git diff a7b70ac2e 0ffbb4d6d -- packages/server/test/advertising/transport`), by a reader that saw neither the builder's nor the reviewer's work. Nothing of the repository was changed but this file; nothing was committed; nothing contacted a platform.

`T` = `packages/server/src/advertising/transport`, `TT` = `packages/server/test/advertising/transport`. main = 60cd040ec (the merge base), builder = a7b70ac2e, reviewer = 0ffbb4d6d.

The diff holds four files and eight changed places, all below. No other file of `TT` differs between builder and reviewer (`door.test.ts`, `reduces.test.ts` and the rest are the builder's, read by the earlier reader).

## The table

| # | Place (reviewer's line) | In main | At the builder | At the reviewer | Weakens? |
|---|---|---|---|---|---|
| 1 | `TT/accounts.test.ts:628`, changed | row `['linkedin', 'www.linkedin.com/dms-uploads/x']`, `get()` must be exactly `not_listed` | the same | row `['linkedin', 'www.linkedin.com/dms-uploads/C5600FAKE0000000001/uploaded-image/0']`, must be exactly `not_listed` | No. See 1 below |
| 2 | `TT/reach.test.ts:919`, changed | title `a body is refused here, the account itself before` | the same | title `a body and the account itself are refused by the look before, and here as well` | No. A title; it says what lines 922 and 923 now ask |
| 3 | `TT/reach.test.ts:922`, changed | `expect(refusedBy(request)).toBe('reach')` for `DELETE …/adCampaigns/55555` with `content-type: application/json` and the body `{}` | the same | `expect(refusedBy(request)).toBe('account')`, same request | No. See 2 below |
| 4 | `TT/reach.test.ts:923`, added | none | none | `expect(staysInAccount('linkedin', request, true)).toBe(false)`, same request, asked directly | No. A new refusal asked for. See 2 below |
| 5 | `TT/requests.test.ts`, builder's lines 300-301 removed | `// … opaque: nothing in it is searched for ids.` and `if (s.request.url.includes('/dms-uploads/')) continue;`: no form at all was asked of the upload's ids | comment and `const isUpload = s.request.url.includes('/dms-uploads/');` | gone: the upload is a sample like any other | No. An exception removed |
| 6 | `TT/requests.test.ts:309`, changed | `/repeated/,` (but the upload never reached it, row 5) | `...(isUpload ? [] : [/repeated/]),` | `/repeated/,` | No. All seven forms are asked of the upload's picture; in main none, at the builder six |
| 7 | `TT/requests.ts`, builder's line 510 removed | none | comment `// The first segment of an upload address says whose it is; one behind it is no second picture.` | gone | No. A comment, and what it said is no longer true of the code |
| 8 | `TT/requests.ts:511`, changed (builder's 512-513) | `out.push(…)` for every form of `pathForms`, but an opaque sample had no id to swap (`draft.opaque ? []`) | `if (!draft.opaque \|\| s.form !== 'repeated') out.push(…)` | `out.push(…)` for every form | No. See 3 below |

### 1. `accounts.test.ts:628`: discovery and the upload address

- The expectation is unchanged, exact (`toBe('not_listed')`), and the loop still has its ten rows.
- The new address answers `not_listed` at discovery with the code of main, of the builder and of the reviewer alike. It is the harder input: it names a picture, so it is read, reaches `checkDiscovery`, and is refused by the rule the row was written for (no address outside the API's root).
- The OLD address is still refused, one rule earlier: with the reviewer's code `GET https://www.linkedin.com/dms-uploads/x` answers `unreadable` at the door of discovery, of the manager and of the tenant (main and builder: `not_listed`). `PICTURE` no longer reads `x` as a picture, and `checkAccount` returns `unreadable` before it looks at the door. Through `sendDiscovery` that is a `TypeError`, nothing is sent.
- Run to prove it: the builder's `accounts.test.ts` against the reviewer's code fails on this row with `expected 'unreadable' to be 'not_listed'`. So the edit was needed for the word only, and keeping the old row would have meant a case that no longer reaches its rule. The reviewer chose the input that still does.
- Does a test still say the old address is refused: no test names `…/dms-uploads/x` any more, and no test of `TT` asks for `unreadable` of an upload address at the door of discovery. Its refusal is implied twice: by row 628 (the same host and folder, in a form that gets further, is refused), and by the swapped forms of the upload, which are refused only because they are not read.
- Not a weakening. An addition that costs one line, if the old input should be pinned by name: in the same test, `expect(get('linkedin', 'www.linkedin.com/dms-uploads/x')).toBe('unreadable');`.

### 2. `reach.test.ts:922-923`: a `DELETE` with a body

What the three looks answer for the request of the test, by code version (run):

| Code | `checkRequest` | `checkAccount` | `staysInAccount(…, true)` asked directly |
|---|---|---|---|
| main | ok | ok | false |
| builder | ok | ok | false |
| reviewer | ok | `manager_call` | false |

- Old expectation `'reach'`: the account look lets it pass and the second look refuses it. New `'account'`: the first look refuses it. The refusal is asked exactly and earlier. It now also holds for a connected row, for which the second look never runs and the request went out before.
- Does a test still prove that `staysInAccount` refuses it by itself: yes, the added line 923 calls it directly, not through `refusedBy` (which stops at `'account'`). Mutation, run: with `isLinkedinCall` made blind to the body in `T/reach.ts` alone (`isLinkedinDraft({ ...request, body: undefined })`), line 923 fails with `expected true to be false`; nothing else of the three files goes red, so that line is the proof.
- The body is what is refused, not the header: the same `DELETE` with `content-type` and no body passes all three looks in all three versions.
- Second mutation, run: `isLinkedinDraft` without `body === undefined` makes line 922 fail (`expected '' to be 'account'`); without `at.query === null` the three unchanged cases `a batch beside one`, `any query`, `an empty query` fail. Both looks now use the one function `isLinkedinDraft`; each refuses at least what it refused before (the account look more), and the tests go red when either stops.
- No input was changed in this file. Not a weakening.

### 3. `requests.ts:511`, `requests.test.ts:309`: the form "repeated" of the upload

- Swapped forms of `uploadImage` in the samples: 3 in main (the method overrides only), 10 at the builder, 11 at the reviewer. The one that came back: `PUT https://www.linkedin.com/dms-uploads/C5600FAKE0000000001/otherC5600FAKE0000000001/uploaded-image/0?…`.
- What the door answers for it, with the own picture vouched for (run): main `ok`, builder `ok`, reviewer `unreadable`. So the builder's exception had hidden a form its code let out; the reviewer undid the exception and repaired the code. Proof by run: the reviewer's three test files against the builder's code fail in `the samples of linkedin > are refused in every swapped form` on exactly this form; with the builder's wide `PICTURE` put back into the reviewer's code the same test fails.
- A second picture is refused in either order and when it has the form of a real id (`…/C5600FAKE0000000001/C9600FAKE0000000001/uploaded-image/0` and the reverse: `unreadable`, probed).
- A strengthening against the builder and against main.

## What the door answers for Google, Meta, Microsoft and TikTok

Nothing changed. Compared by running, for the code of main, of the builder and of the reviewer, against the reviewer's samples file (and once more against main's and the builder's): for every sample and every swapped form the answers of `checkRequest`, of `checkAccount` at the tenant's door (objects owned, not given, not owned), at the door of discovery and of the manager, of `named`, of `staysInAccount` (vouched and not) and of `onlyReduces`; for every `build*` fixture of a wire the last three.

| Platform | Samples | Swapped forms | Fixtures | builder → reviewer | main → reviewer |
|---|---|---|---|---|---|
| Google | 41 | 1569 | 0 | identical | identical |
| Meta | 40 | 743 | 97 | identical | identical |
| Microsoft | 51 | 1538 | 0 | identical | identical |
| TikTok | 49 | 1195 | 81 | identical | identical |
| LinkedIn | 42 | 857 | 76 | 14 lines differ | (the builder's work as well) |

By reading: the reviewer's code changes are reached for LinkedIn alone (`pictureOf` only below `platform === 'linkedin' && isUpload`, `isLinkedinDraft` only below `platform === 'linkedin'` and in LinkedIn's entry of the table of `reach.ts`), with one exception: `T/reach.ts:359` answers for the host `www.linkedin.com` at any platform, and now asks the rule of the known headers instead of answering `true`. That can only refuse more, and `checkRequest` refuses that host for the other four before (`host`, probed).

The 14 LinkedIn lines, builder → reviewer:
- upload, swapped forms `plain`, `trailing slash`, `nested one level deeper`: `other_object` → `unreadable` (refused before and after);
- upload, swapped form `repeated`: `ok` → `unreadable`;
- upload, the three method overrides: `staysInAccount` `true` → `false` (`checkRequest` refused them already);
- the three `DELETE` samples with a second account in a further query member: `other_account` → `manager_call` (refused before and after; `sendWire` answers `wrong_account` with its alarm for every refusal of this check, whatever the word);
- the four fixtures `uploadImage/build-sp*.json`: `named` read `sp`, now the picture. This is the one answer that opens: `…/dms-uploads/sp/…/<own picture>/…` was `other_object` and is `ok`. The picture behind the words is compared: another tenant's there is `other_object` (probed).

## Seen beside the question (no edit, not counted)

- Since `PICTURE` asks for the form of a real id, none of the eight swapped forms of the upload reaches the comparison with `objects` any more: the samples write a foreign id as `other…`, which is no picture, so all eight are `unreadable`. The swapped-forms tests ask only that they are refused, so they hold. The comparison itself is still asked for, exactly: `TT/accounts.test.ts:262-265` (`other_object` for `[]`, `['544444444']`, `['C5600FAKE0000000002']`), `are refused when an object is left out, or is not owned`, `name exactly the ids they say they name`. Mutation, run: with the picture read but not added to the ids, these three tests fail. A foreign picture of the right form in the address answers `other_object` (probed); a case for it (`…/dms-uploads/C9600FAKE0000000001/uploaded-image/0` with the own picture vouched) would say so by name.
- The headers rule at the host of the uploads (`T/reach.ts:359`) is not asked for in `TT`: with `return true` put back the three files stay green. The reviewer's report names its test in `platforms/linkedin/door.test.ts` (`carries our credential with the two headers of the wire and no other`); read, not run by me.

## The smallest repair for each weakening edit

None: no edit weakens a check.

## How it was read

- Files from git, not from the working tree. One scratch worktree at 0ffbb4d6d (`/tmp/claude-0/s/762375716970/scratchpad/wt-read`, removed), in which `T/accounts.ts` and `T/reach.ts` were exchanged for the versions of main and of the builder (no other file of `T` differs) and the mutations were made.
- Run there, single files, with a config without the database setup: `accounts.test.ts`, `reach.test.ts`, `requests.test.ts`. Reviewer's tests on reviewer's code: 311 passed. Reviewer's tests on builder's code: 2 failed (the repeated upload; the `DELETE` with a body). Builder's tests on reviewer's code: 2 failed, each on the word of the refusal only (`unreadable` for `not_listed`, `account` for `reach`).
- Not run: `managed.test.ts` and `send-wire.test.ts` (they need the database), which also send every swapped form; the suites of `platforms/linkedin`.
- The answers compared: `/tmp/claude-0/s/762375716970/scratchpad/out/src-<code>.samples-<samples>.txt` and `probe-<code>.txt`.
