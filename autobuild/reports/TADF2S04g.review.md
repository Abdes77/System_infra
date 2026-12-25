# Review of TADF2S04g

No error in `texts.ts` and no wrong answer in the table. Two gaps in what the tests hold and one imprecise statement, all repaired in `packages/server/test/advertising/platforms/meta/merged.test.ts`. No file the builder was not allowed to change was changed, and no frozen contract file.

## Found and repaired

1. **Minor: a wrong kind in the table passed.** The kinds were only compared with the list of allowed words, and TADF2S09a builds `objectIds` with them. New test "gives an id the same kind in every line". I also compared the kinds with the fixtures' inputs and addresses by hand: all are right. With `setEndDay/build` planted as `campaign:5001` the new test fails; no other test does.
2. **Minor: a Page operation whose line lost its Page passed.** `sendWireAsPage` sends nothing when its Page is not among the ids given, and only `listLeads` names it nowhere in the request. The test of doors and kinds now asks for a `page` in every line of `PAGE_OPERATIONS`. With `+page:3001` taken out of one line it fails; no other test does.
3. **Minor: "passes without a word about its campaign" holds for a connected account only.** For a managed one `staysInAccount` refuses a new ad set whose campaign nobody vouched for. The test's name says so now, and the test asserts the refusal. The builder's report ("The door does not ask for the campaign of a new ad set of a goal without a Page") is to be read with this.

## The question of the brief: is a request let through that our table calls safe?

No. I put 21 requests written by hand before `checkRequest`, `checkAccount` and `staysInAccount` (a probe, removed again). Those about another tenant or our business:

- `GET /act_1001?fields=business{owned_ad_accounts}` (our whole business): `checkAccount` passes, `staysInAccount` refuses it for a managed account.
- `GET /2001?fields=owned_ad_accounts`, even with 2001 vouched for: the same. `/2001/owned_ad_accounts` is `manager_call`, `/me/adaccounts` is `not_listed`.
- Another tenant's campaign in the path, in `filtering`, in `ids` or as `campaign_id`, and another tenant's picture, creative, pixel or dataset: `other_object` when other ids are given.
- The same campaign in `filtering` or as `campaign_id` of an ad set, with nothing given: passes for a connected account, refused for a managed one. This is why the binding always names it.

Remarks for the chain session, nothing changed:

- `DELETE /3001/subscribed_apps` with the Page vouched for passes both looks, as the builder's report says.
- **TADF2-door-3**, low, a call of the manager's door (money, our own business only, no tenant's data). Owner: TADM as the caller, the door's next step. Details by message to the chain session (board order 685); this line was shortened by the track's session, nothing else was.

## Checked

- `texts.ts` against `checkPlan` and `@erp/ads-text`: both count code points at Meta and refuse above the limit, as `refuseTexts` does.
- The planted faults fail: a removed table line, a wrong kind, a missing Page.
- `tadf2-checks.mjs`: `tests` (both files), `types`, `untouched`, `needs TADH TADK`, `scope TADF2S04g`: ok.
- `pnpm test packages/server/test/advertising/platforms/meta`: 19 files, 4637 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the repairs.
- The builder's log `.tmp/tadf2-verify-TADF2S04g.log` ends `TADF2-EXIT 0` with 115,784 tests passed. Before this file existed, `verified` and `paper` said "code changed after" the log. The step's files are older than the log; only the orchestrator's commit is newer.
- Not run: the full `pnpm verify` after my repairs. `TADF2-common.md`, section 3, asks a reviewer for it only when code outside `P`, `PT` and the wire changed; one test file in `PT` did.
- `THIRD_PARTY.md`: nothing was copied.
