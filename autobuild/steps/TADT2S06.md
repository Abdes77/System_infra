# TADT2S06 · The door

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1579, Q41.1509. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1579 Q41.1509`.

## Outcome

TikTok's ad create passes the door for a managed account with that tenant's own TikTok account, and only then. Everything else that names our Business
Center stays shut out.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.7 7` (the contract file: short names, gate, rules, what the plan settled)
- **`autobuild/steps/TADT2S06.door.md`**: what the door in `main` holds for TikTok, entry by entry, with lines (24 December 2026, `60cd040ec`)
- The report of TADT2S05, `Behaviours:` point 1; the lines "names that differ" in `docs/DECISIONS.md`
- `packages/server/src/advertising/transport/accounts.ts`: `MEMBERS`, `NamedRole`, `checkTenant`, `checkManager`, `MANAGER_CALLS`, `DISCOVERY_SHARED`;
  `packages/server/src/advertising/transport/reach.ts` whole; `packages/server/test/advertising/transport/{accounts,reach,requests}.test.ts`,
  `requests.ts`
- `packages/server/test/advertising/platforms/tiktok/attacks/door.json`;
  `packages/ads-wire-tiktok/test/fixtures/createAd/build-website-bc-auth-tt.json`

## Owns

- `packages/server/src/advertising/transport/{accounts,reach}.ts`; `packages/server/src/advertising/transport/{index,discovery}.ts` (only for
  the case that no row of our manager is there)
- `packages/server/test/advertising/transport/{accounts,reach,requests,discovery,send-wire}.test.ts`,
  `packages/server/test/advertising/transport/requests.ts` (added samples)
- `packages/server/test/advertising/platforms/tiktok/door.test.ts`; `packages/server/test/advertising/platforms/tiktok/attacks/door.json` (the code in
  attack-53 to 56, and added cases)

## Do not change

- Every line of another platform; `transport/{managed,fake,page,request,platforms}.ts`; TADM's rows and samples
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **Look first, build only what is missing.** For what the merged door holds, only the attack test is written. The report says entry by entry `held by
  <track>` or `built here`. By `TADT2S06.door.md`: entries 1 and 2 are held; of entry 3 the refusal of our Business Center is held. **TADM builds**
  (its step TADMS07b, confirmed on 25 December 2026): `/identity/get/` closed for managed rows with every `identity_type`, and the row of `sendManager`.
  **Left to build:** the case without a row of our manager, and entry 4.
- Entry 1 (held): `identity_authorized_bc_id` has the role **`manager`** and must equal the row's `parentExternalId` (`other_manager`), in connected and
  managed accounts. TikTok's `tiktok()` in `reach.ts` refuses every id of that role for a managed row, with **one** opening: method `POST`, path
  exactly `/open_api/v1.3/smart_plus/ad/create/`, `vouched` true, and in the **parsed body every** id of role `manager` stands at
  `creative_list[].creative_info.identity_authorized_bc_id`. The wire writes it once for each video (`packages/ads-wire-tiktok/src/create-ad.ts`), so
  an ad with several videos names it several times: all of them equal `parentExternalId`. One that differs, one at another place, a `bc_id` anywhere,
  a member twice in the JSON: refused. Nowhere in a query, on no other path, not with a path that only looks the same (`//`, another version, a
  trailing word, an encoded letter).
- Entry 2 (held): `call_to_action_id` is an `object`: a portfolio that is not in `objects.ids` is `other_object`.
- Entry 3, the closed ways, and **our Business Center at every tenant's door**: a request to `/identity/get/` that names the id of
  `managerOf('tiktok')`, under any member and place, is refused for a **connected** row (also one whose `parentExternalId` is our BC) and through
  `sendDiscovery`: with it TikTok would list every tenant's TikTok accounts. This is held, with the code
  `manager_call`: `ourCenterFor` in `discovery.ts` reads our manager's row for this one path only and hands the id to the pure `checkAccount`; when the
  read throws, nothing is sent. A tenant's list with its own BC passes.
  **Without a row of our manager** `ourCenter` is null and nothing is compared. Judge whether that can be while a managed account exists; write a case
  for it, and when it can be, close it so that nothing is sent.
  For a **managed** row: `/bc/`, `/oauth2/`, `/user/` and the whole path **`/identity/get/`**, whatever `objects` and `owned`
  say and whatever kind is asked (contract section 4, isolation 1). At `60cd040ec` `TT_USER` and `CUSTOMIZED_USER` pass (attack-24, 25, 159, 160).
  TADMS07b closes it. **This step never writes that line of `reach.ts`** (built on TADM's branch: 960b0c03f). It tests that the path is refused at the tenant's door for every
  `identity_type`; when it still passes: `STATUS: BLOCKED` with the need for TADM. Connected rows and `sendDiscovery` list their own identities as before.
- **The other half:** TADM's row of `sendManager` for `/identity/get/` (one named account, our Business Center, `BC_AUTH_TT` only) must be in
  `MANAGER_CALLS`, else no door answers the yes or no about a
  managed account's identity. If it is not there: `STATUS: BLOCKED`. It passes with its sample and is refused in each swapped form. If its test needs
  another expectation, stop: `STATUS: BLOCKED`.
- Entry 4, **the button at a managed account**. `TIKTOK_CALLS` in `reach.ts` gets two paths, each named: `GET creative/cta/recommend/` and `POST
  creative/portfolio/create/`. The door does not know the member `asset_ids`, so the second path alone opens nothing. In `accounts.ts` it becomes an
  id that names nothing of anybody (TikTok's own words), **only** as `portfolio_content.asset_ids`; the cases of the order give `portfolio` no object.
  Each of the three has attack tests: T2's account in the request, our BC in query and body, `asset_ids` at another place and on another path, a path
  that only looks the same, the other method. Fable review 1 reads them.
- **attack-53 to 56** expect `other_manager`; the merged door refuses the same requests with `manager_call`. Correct the code in these four cases,
  nothing else in them, with one line in `docs/DECISIONS.md`: same refusal, other name.
- **Every request of Q41.1579 point 3** in one table in `door.test.ts`: built by the real wire, sent through both `checkAccount` and `staysInAccount`,
  managed and connected, with the right `objects`, with each id left out of `objects`, with each id swapped for T2's. A managed request always carries
  `objects`, an empty list when it names nothing. For the two requests of a lead file the right `objects` are the form and the task (TADT2S16).
- An entry changes nothing for Google, Meta, Microsoft and LinkedIn: their samples run unchanged.

- **Spending by country** (contract 5.29): the request of `tiktokAds.readSpendByCountry` for a managed row. Its path is in the list; look whether the
  dimension `country_code` passes. One attack test: the same request with another account's id.

## Done when

- `cases --step TADT2S06` passes: every case of `attacks/door.json`
- `door.test.ts`: the table above over every operation of the wire, `tiktokAds` included; for each entry one test that fails when the entry is taken
  out (planted by a copy of the table, not by editing the file)
- 2,000 generated requests to `/identity/get/` and to the ad create for a managed row (members in any order, twice, nested, as number, in query and
  body): the first never passes, the second only in the one form, with one to five videos; and 500 to `/identity/get/` for a connected row and through
  discovery: never one that names our BC
- an ad of the real wire with two videos passes for a managed row; every other request at a connected row costs no read of our manager's row more
  than before (counted)
- every older test of `transport/` passes unchanged
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok/door.test.ts
  packages/server/test/advertising/transport`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S06`, `node autobuild/steps/tadt2-checks.mjs
  proof K1`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S06` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S06` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Entries:`, `Provides:`

## Out of scope

- Which identity belongs to whom (TADT2S12); a lead file (TADT2S16).

## Review

By an agent that did not see the work, on Opus at high effort. As a frozen contract. Read both files from the top, not the diff alone. Try: two
Business Centers, the right one in the query, `objects` with an empty list, `owned` true for a foreign id, a second member that ends in `bc_id`, two
videos with two centres, our own centre as a connected account's parent. Fable review 1 reads the same two files again (TADT2S20). A reviewer does not
run the full `pnpm verify` (contract section 1).
