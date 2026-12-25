# TADF2S04i · [after TADH, in main] The door reads a long lead id, and knows two requests we never send

A step of the door (`transport/`, built by TADH, in `main`), under the door's own review; the spec's part A1 lets a binding change it in a step of its own. **It guards one tenant from another: change as little as possible.**

## Outcome

The results of a customer whose lead id at Meta has 16 or 17 digits leave the door, and only when that very id was vouched for. Today such a request is `unreadable`, the tenant gets the alarm `wrong_account`, and one such lead stops its whole batch. Everything else the door refuses today it still refuses. And the door's test knows the two requests about Instagram accounts of a Page that no part of us sends, so `main`'s test is green with our wire.

**Why the door and not the wire.** Meta's page shows `"lead_id": 1234567890123456`, a bare whole number (https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration/payload-specification, read on 25 December 2026; 15 to 17 digits). The wire writes it so. The door's `parsed` wants `JSON.stringify(JSON.parse(text)) === text`, and JavaScript rounds a number above 9,007,199,254,740,991.

## Read

- `autobuild/steps/TADF2-common.md`; `node autobuild/steps/tadf2-checks.mjs req Q41.1552`; part A of `autobuild/reports/TADF2S04g.md`
- `packages/server/src/advertising/transport/accounts.ts`: `Look` whole, `isJson` to `named`, `checkTenant`, `asksForPageToken`; the other readers of the same body: `jsonOf` and `meta` in `reach.ts` (and `staysInAccount`), `checkMetaMembers` in `request.ts`, `jsonOf` in `reduces.ts`; `grep -n "body" packages/server/src/advertising/transport/{index,connected,managed}.ts`
- `packages/server/test/advertising/transport/{reach,reduces}.test.ts` from the top to the end of their `built`; in `send-wire.test.ts` and `support.ts` how a request is sent at the tenant's door and how `wrong_account` is looked for
- `packages/ads-wire-meta/src/json.ts` (how the engine's `JSON.rawJSON` and the `source` of a reviver are typed; read, never imported), `src/results.ts` `userData`; `test/fixtures/sendResults/build-lead-id*.json`

## Owns

- `packages/server/src/advertising/transport/accounts.ts`
- `packages/server/test/advertising/transport/meta-lead-id.test.ts` (new), `packages/server/test/advertising/transport/reach.test.ts`, `packages/server/test/advertising/transport/reduces.test.ts` (only `built` and, in `reach.test.ts`, `REFUSED` with its comment)

## Do not change

- `reach.ts`, `request.ts`, `reduces.ts` and every other file of `transport/`; the wire and its fixtures; any other expectation of a test that is there. `parsed` stays as it is for every other body, query and inner text.

## Settled

- **Where.** Only in `Look.read`, for the **body** of a `POST` at Meta to `graph.facebook.com` whose path is exactly `/v27.0/<digits>/events`: one function beside `parsed` reads it. Not for `act_<id>/events`, a path with a slash at its end or an encoded sign, a query, a text that holds JSON (`readInner`), nor any other platform.
- **What.** Only the member `lead_id` of the object `user_data` of an entry of the list `data` at the top; its text in the body is `^[1-9]\d{14,16}$` and the number is no safe integer. It is given on **as its exact text**, so `walk` adds it as the object it is today for a short id. Two ids that round to the same number stay two.
- **How, tried by the planning agent in Node 22.24:** `JSON.parse` with a reviver that gets `{ source }` puts `JSON.rawJSON(source)` in the place of such a number; then `JSON.stringify(value) === text` is asked **as before**, so a member written twice, an escape in its name, a blank, a sign, a point or an exponent still shows; then the raw ones at the one place become text, and **any raw one left anywhere is `Unreadable`** (`JSON.isRawJSON`). `rawJSON` is typed by a cast, as in the wire's `json.ts`. No own parser and no search in the text.
- **As today, and not changed:** a long number that JavaScript writes back the same (12345678901234568) passes `parsed`; under a name that holds an id `scalar` then refuses it, under another name (`event_time`) it names nothing. The tests take 12345678901234567 for the first and both for the second.
- **Stricter in one point:** when a long id is read, a second member of the same `user_data` whose name is `lead_id` but for letter case or blanks makes the body unreadable.
- **The other readers, looked at by the planning agent; the test proves each:** `reach.ts` (`meta`) and `asksForPageToken` look at the member `fields` at the top alone, `checkMetaMembers` at the names at the top; `staysInAccount` asks `named`, so it sees the same text; `onlyReduces` finds the body not written back the same and says no, as for every request to `events`. None sees another id. What leaves is the text of the caller, byte for byte: nothing writes the body anew. Another reader you find: name it; one that would see a rounded id is `STATUS: BLOCKED`.
- **Vouched for as a short one:** by its text in `objects.ids`, with `owned` true; one that is not there refuses the whole request (`other_object`), managed and connected, and with our manager's credential `staysInAccount` wants `objects`.
- **`REFUSED` in `reach.test.ts`** gets `'meta createPageInstagram/build.json'` and `'meta readPageInstagram/build.json'`. The path `page_backed_instagram_accounts` stays out of `META_PATH` (Q41.1552, 3): only a live check would send it, past the door. **This loosens nothing:** the list does not skip a file, the test asserts for each name on it that `staysInAccount` answers **false**; whoever lets the path in makes the test red. The comment above says so, for four requests.
- **Read what is built.** `built` in both test files read the fixture's `{"$int": "..."}`, a form of the fixtures for a long bare number that no wire sends; that hid this mistake. It becomes the bare number there. The new test builds with the wire (`wire.operations.sendResults.build`).

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S04i.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S04i <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Red before:` (which new tests failed without the change), `Readers of the body:` (each with file and line, and what it sees), `Tests changed:`
- `meta-lead-id.test.ts`, written first, both kinds of row, through `checkAccount` **and** `staysInAccount`. What passes: ids of 15, 16 and 17 digits, 9007199254740991, 9007199254740992, 9007199254740993; several leads in one batch; 500 generated ids: the id named is the id given, digit for digit.
  **Another tenant's id:** one that differs only in the last digit, one that rounds to the same number (12345678901234567 and 12345678901234568), a batch with one id that is not vouched for, `owned` false, no `objects`: refused.
  **What stays unreadable:** 18 digits, a sign, a point, an exponent; `lead_id` twice (both long, long and short, twice the same), once with an escape in its name, once in other letters, `user_data` twice; a long number under every other member (`event_time`, `campaign_id`, `custom_data.lead_id`, deeper in `user_data`, in a list, at the top); `data` as an object, as a text with JSON, in the query; a blank; the same body at `act_1001/events`, at another path, with `/` at the end.
  An object `{"rawJSON": "..."}` or `{"$int": "..."}` in the place of the id names nothing and never passes for one; TikTok's and Google's long numbers as before.
  Through `sendWire` with the simulated platform: the body that arrives equals the one that was built, byte for byte; the refused one never arrives and raises `wrong_account`
- every request built by any wire's fixtures gives the same answers as before, but for the two of `sendResults` with a long id (compared by a script with the code before; the planning agent tried this way in a copy: 624 requests of five wires, only those two changed)
- **planted, one at a time, each found:** the raw ones left over are ignored; the comparison with the text is dropped; the path is not looked at; the id is given on as a number
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/transport/meta-lead-id.test.ts packages/server/test/advertising/transport/reach.test.ts packages/server/test/advertising/transport/reduces.test.ts packages/server/test/advertising/transport/accounts.test.ts` and `pnpm test packages/server/test/advertising` pass
- `node autobuild/steps/tadf2-checks.mjs needs TADH TADK`, `untouched`, `types`, `scope TADF2S04i` pass; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- An entry for `page_backed_instagram_accounts`. `merged.test.ts` (TADF2S04g, next). When results are sent (TADC).

## Review

By an agent that did not see the work, as for every change to tenant isolation; TADF2S18 reads it again on Fable. Find a body in which Meta reads another lead id than the door does, or in which one tenant's lead passes for another's; and a request that was refused before and passes now, but for the one that is meant.
