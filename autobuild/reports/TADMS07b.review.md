# Review of TADMS07b · TikTok's four calls in the door's table

No changes needed. No code, test or document was changed by this review. One problem stays open that this step may not mend.

## Open, not mended here

**Medium: the list of trades does not pass the door with TikTok's real wire (TADM-F34).** Confirmed: `accountOf` of `packages/ads-wire-tiktok/src/account-of.ts` throws `no account` for `/bc/industry/get/`, so a real `listTrades` ends as `wrong_account` with an alarm. It fails closed: nothing leaves, nobody else's data is reached. The "Done when" items hold, because they ask for the sample; the "Outcome" holds for three of the four calls with the real wire.

The last section of the brief asks for the change, but its "Owns" does not name the files, and `tadm-checks.mjs scope` lists `packages/ads-wire-*` among the paths no step may change without that. The builder was right to stop there, and I did the same. It needs a brief that names the three files under "Owns" (below).

## What was checked

- **The four rows against TikTok's pages**, read on 25 December 2026 (docs 1792849810925569, 1752349244331009, 1883256234796033, 1740218420781057). Method, path, names, types and places of the members agree. The list of transfers without `account_ids` is that of all accounts of the center, and `account_ids` counts only at the level `ADVERTISER`: the row's `form` refuses a missing filter and any `transaction_level`. Closing takes one account at most. The trades name nobody.
- **The real wire.** In a scratch test, since removed, the four requests of `managedExtras` were equal to the samples in method, address, headers, secrets and body, and `targetOf` gave each sample's `target`. The door took the wire's own `accountOf` for all but the trades.
- **Hostile requests at the manager's door**, beside the builder's: a member twice in the JSON, an escaped member name, `__proto__`, a space before the JSON, the id as a number, `BC_ID` and `filtering[]` beside the right member, `;` as a separator, other spellings of the path, another method, a list in place of the body, an object in place of the list, a byte order mark. All refused, for each `accountOf`.
- **An id with a space behind it** passes `checkAccount` alone, which gives it back as `open`; `isManagerCall` compares it exactly with the caller's target and refuses it. No hole.
- **The tests prove what they say.** Ten guards were taken out one at a time (the form, a member twice, `accountOf`, a further member, a query beside a body, the center in the query, `/identity/get/` in the list of `reach.ts`, `needsTarget`, the entry of `DISCOVERY_SHARED`, `account_ids`): each time at least one test failed. The files were put back.
- **The older tests that changed:** lists that hold one entry per sample grew, and expectations for `/identity/get/` of a managed row became stricter, as the brief orders. None was loosened. The sample left out of one loop in `discovery.test.ts` is new, and `managed.test.ts` covers it.
- **Callers:** nothing in `packages/server/src` asks `/identity/get/` for a managed row, so the refusal breaks nothing.
- **The stricter rows (`form`)** go beyond the brief and are sound: they are what refuses a list without its account.
- No frozen contract file changed, no file was copied, no secret in code or logs.

## Commands

- `tadm-checks.mjs needs tadh tadt`, `contract`, `attacks --step TADMS07b`, `scope TADMS07b`, `report`, `verified`: ok each. `verified` still takes the builder's full run, because no code changed.
- `tadm-checks.mjs tests packages/server/test/advertising/transport packages/server/test/advertising/managed/door-table.test.ts`: 19 files, 1329 tests passed.
- `packages/server/test/isolation/advertising-transport.test.ts`: 96 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (contract section 1: not by a reviewer).

## For later steps

- TADMS09: its "Owns" needs `packages/ads-wire-tiktok/src/account-of.ts`, `packages/ads-wire-tiktok/test/account-of.test.ts` and `packages/ads-wire-tiktok/test/transactions.test.ts`, for the change TADM-F34 writes out. Without them `scope` refuses it there too.
- TADMS08b: its simulated wire can hide TADM-F34, because a simulated `accountOf` may answer null for the trades where the real one throws. A green test of `listTrades` there says nothing about the real wire.
