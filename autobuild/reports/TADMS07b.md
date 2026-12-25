STATUS: DONE

# TADMS07b · TikTok's four calls in the door's table

Every "Done when" item holds. One thing does not work from end to end yet, and this step may not mend it: **the list of trades does not pass the door with TikTok's real wire** (first point of "Deviations", TADM-F34).

Verify: exit 0 in 3510 s (2550 test files, 111827 tests)

Attempt 2 changed this report alone: the answer of `Provides:` begins on its line. The file was gone when attempt 2 began and was written again with the same content; no code or test changed after the full run.

## Done when

- **Each sample passes with its `target`, is refused without it and in each swapped form; the trades need none; the closing is refused for `sendWire` and `sendDiscovery`.** `managed.test.ts`: "sends every manager sample" (22 samples, 18 before), "refuses a target that is missing, another one, not owned or that throws", "refuses every swapped form of a call", "the list of trades names nobody, and may not", "none of them leaves at the doors of a tenant" (all four, for a managed and a connected row and for discovery). `accounts.test.ts`: "TikTok's four calls with a form of their own": two ids, none, an id as a number, nested, repeated, under another name, in another place.
- **The list of linked accounts.** `managed.test.ts`, "the linked accounts: for the account of the target alone, in our center alone": passes with T1 as `target`; refused without `target`, with T2 in the request or in `target`, without a Business Center, with another one, with `TT_USER` and `CUSTOMIZED_USER`. `sendWire` of a managed row refuses every kind, also with `owned` true: `door-table.test.ts` and `reach.test.ts`.
- **Both ways of a connected tenant still pass:** "a tenant lists its own center, with a row of our manager and without" (`sendWire` and `sendDiscovery`). Tried without the entry of `DISCOVERY_SHARED`: 5 tests fail, that one among them; the entry was put back.
- **Every other row still refuses an `accountOf` that is not our manager:** "refuses an accountOf that is not the table's" (unchanged) and "no other row takes the target for `accountOf`, but LinkedIn's closing" (LinkedIn's was so before).
- **The ad create of a managed row:** `door-table.test.ts`: our Business Center in the body with `objects` is sent, in the query it is refused under both names.
- **`node autobuild/steps/tadm-checks.mjs attacks --step TADMS07b`:** `tadm-checks attacks: ok` (M4-18, asked for 1).
- **Every older test of `transport/` passes unchanged:** not to the letter; see "Older tests that changed".
- `tadm-checks.mjs needs tadh tadt`: ok. `contract`: ok. `tests packages/server/test/advertising/transport packages/server/test/advertising/managed/door-table.test.ts`: 19 files, 1329 tests passed, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `tadm-checks.mjs scope TADMS07b`: ok. `save TADMS07b`: ok, the line `Verify:` above.

The request of each sample was made once with the real wire (`managedExtras` of `@erp/ads-wire-tiktok`) and compared: method, address, headers, secrets and body are equal for all four, `targetOf` answers the sample's `target`, and the forms are those of `REQUESTS` in `transactions.test.ts` (TADMS07 has no fixture files). The scratch test was removed.

## Older tests that changed

The brief asks for both new behaviour and unchanged tests; where they exclude each other the brief's behaviour won. No test was removed or skipped.

- Lists and counts that hold one entry per sample grew: `requests.test.ts`, `door.test.ts`, `accounts.test.ts`, `managed.test.ts`, and the isolation test.
- `reach.test.ts`, `managed.test.ts`, `door.test.ts` expected that a managed row may ask `/identity/get/` with `TT_USER` and `CUSTOMIZED_USER`; they now expect the refusal the brief orders.
- `accounts.test.ts`, "takes no path of our manager but the ... discovery needs itself": the sample of the linked accounts is in the list, because that test asks with no center of ours. `discovery.test.ts` leaves the same sample out of one loop, because its answer there depends on whether another test file holds a manager row; `managed.test.ts` asks it with a row and expects the refusal.

## Notes

Rule 14: nothing searched and no package added; platform-specific code (the door's own table). Used what `transport/` has: `named`, `queryMembers`, `parsed`, the samples' swapped forms.

Deviations:

- **The list of trades and the real wire.** The door takes `accountOf` null there, but `accountOf` of `packages/ads-wire-tiktok/src/account-of.ts` still throws `no account` for `/bc/industry/get/`, so a real `listTrades` ends as `wrong_account` with an alarm. The last section of the brief asks for the change in the wire; "Owns" does not name the files, and `scope` answered "may not be changed by this step". The change was made, the wire's whole suite passed with it, and it was taken back. The exact change is TADM-F34 in `autobuild/FINDINGS.md`. It needs a step that owns `packages/ads-wire-tiktok/src/account-of.ts`, `test/account-of.test.ts` and `test/transactions.test.ts`; TADMS09 is the first that calls `listTrades`, TADMS24 the first that needs its answer.
- The four rows are stricter than asked: each says every member of its request (`form`), none missing and none beside it. Without that, `advertiser_ids` in the query of the list of transfers counted as naming T1, while TikTok may pass over it and list the transfers of every tenant. A wire that adds a member must change its row.
- At TADH's merged code `reach.ts` refused a Business Center with an id in the query already; added is the member without an id (`bc_id=[]`, or empty). TADH had taken neither the row of `/identity/get/` nor its entry of `DISCOVERY_SHARED`.
- docs/DECISIONS.md has no lines "TADM: names that differ from the specs"; the names were read from the merged code.
- TikTok's pages were not read again; the page numbers of the samples are those of TADMS07.

Also changed: packages/server/test/advertising/transport/door.test.ts (its table has one line per sample: four new lines, and the two lines of `/identity/get/` without a center now say `reach` for a managed row)
Also changed: packages/server/test/isolation/advertising-transport.test.ts (its list of calls that name a target grew by three; one comment that said the door has no line for the list yet)

Provides: four more calls that `sendManager(input: ManagerInput): Promise<SendAnswer>` takes; no new export.

- `sendManager` takes `listTransfers`, `closeAccount` and `listLinkedIdentities` of `managedExtras` with `target: { id, owned }`, and `listTrades` without a `target` once TADM-F34 is done.
- `accountOf` at the door: our Business Center for the list of transfers and the closing, the target for the linked accounts, null for the trades.
- `AccountAnswer` of `checkAccount` has one more optional member at the manager's door, `settled?: true`.
- `sendWire` refuses `/identity/get/` for every managed row: no `listIdentities` there for a managed account.

For the reviewer: `docs/DECISIONS.md` says that the four rows are to be reviewed as a contract; that review has not happened yet.

Skipped: none.
