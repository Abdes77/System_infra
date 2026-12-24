STATUS: DONE

# TADL2S09: the door's entries

`T` is `packages/server/src/advertising/transport`, `TT` its tests, `PT` is `packages/server/test/advertising/platforms/linkedin`.

Already there: `GET images/<urn of one image>`, vouched only (`reach.ts`, TADHS16d); `DELETE: 'DELETE'` in `RESTLI_METHODS` (`request.ts`, TADHS16c); `DELETE` only for one group, one LinkedIn campaign or one creative, managed and connected (`LINKEDIN_DRAFT` in `accounts.ts`, TADHS16c and TADHS16d); `organizationsLookup` refused for a managed row and let through by discovery; the search for audiences refused. Each was judged by its attack cases; nothing was built for them.

Built: `PUT campaignConversions/(campaign:…,conversion:…)` (`isLinkedinTie`, used by `accounts.ts` for both kinds of row and by `reach.ts`), and the comparison of the picture in an upload's address with the ids that are passed (`attacks-46`, `158`, `159`; before, any id was enough).

## Done when

1. **`casesFor('TADL2S09')` pass.** 276 cases: 221 of `attacks.json` and 55 new ones in `PT/cases/more-TADL2S09.json` (other spellings of a tie, a member twice in its body, another `PUT`, addresses of an upload). `PT/door.test.ts` runs each for every row it names, through `checkRequest`, the wire's `accountOf`, `checkAccount` and `staysInAccount`. Against the door as it was (the two files of `HEAD` put back for one run) 62 of its 456 tests fail; now all pass.
2. **Each request of the binding passes for its own row; the table is complete.** The table in `PT/door.test.ts` has all 72 `build*` fixtures of the 28 operations and the seven: a connected and a managed row with the ids the speaker heard, the same two without ids, discovery, the manager's door. A second test holds that it has every operation, a third that nothing but the list below is refused for a managed row.
3. **The other four platforms unchanged.** Their tables in `TT/door.test.ts` and their cases have no changed line; the one added line there is LinkedIn's `tieConversion`.
4. **Tests.** `pnpm test packages/server/test/advertising/transport`: 18 files, 1267 tests passed. `pnpm test packages/server/test/advertising/platforms/linkedin`: 7 files, 1389 tests passed.
5. **Gate.** `tadl2-checks.mjs needs tadh`, `cases TADL2S09`, `scope`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `report` and `verified`, run on this file: ok.

Verify: exit 0 in 3037.7 s

The one full `pnpm verify`, after the last change of code, tests, cases and `docs/DECISIONS.md`: 2370 test files passed, 34 skipped; 98309 tests passed, 63 skipped. `packages/server/test/inbox/ai/kpi.test.ts` did not fail. After it only the two test folders of item 4 were run once more and this report was written.

## Every `build*` fixture the door refuses for a managed row (13 of 72)

| Fixture | Answer | Reason |
| --- | --- | --- |
| `listAccounts/build`, `listIdentities/build`, `listIdentities/build-next` | `manager_call` | lists what the signed-in member sees; with our credential, every tenant's. Discovery sends them with the tenant's own sign-in |
| `findTargets/build-audience` | `reach` | would list the audiences of every tenant; audiences are out of scope |
| `pageNames/build` | `reach` | names any Page there is; discovery alone sends it |
| `sendResults/build-nothing-to-send` | `names_nothing` | an empty batch names no rule; there is nothing to send, so a binding must not send it. A connected row is refused as well |
| `manager.createAccount/build`, `build-no-identity`; `manager.findAccounts/build`, `build-next`; `manager.requestIdentity/build`; `manager.identityState/build`; `manager.closeAccount/build` | `manager_call` | calls of our own manager: `sendManager` alone |

None of the 13 is a request the binding sends for a managed row, so nothing more was added to `reach.ts`. The other 59 go out with the ids the speaker heard; 39 of them are refused when the core passes no `objects`, which the table shows line by line.

Rule 14: no search; the step is tenant isolation, which is the platform's own. Used: the speaker, `buildFixtures` and `spotsOf` of this track, and the samples and tables of TADH's tests. Nothing copied, no dependency added.

Provides: `isLinkedinTie(request: WireRequest): boolean` in `T/accounts.ts`; `named()` and `checkAccount()` now read the picture of an upload's address as an `object` in the `path`.

Deviations: five.
- The rule for a tie is wider than the brief: at a tenant's door every `PUT` at LinkedIn's API but an exact tie is refused, for connected rows too, as TADHS16d did for `DELETE`. No wire sends another one there for a row. The body must be the text the path gives, byte for byte.
- `request.ts` is unchanged, because its entry was there.
- Two tests of the transport were red on the merged tree before this step (fixtures of TADL2S02 and TADL2S03 met tests of TADH). Corrected: `reach.test.ts` lists `pageNames/build.json` as refused, as this brief settles; `reduces.test.ts` counts the three `deleteDraft` fixtures as removals, which `reduces.ts` says since TADHS16e.
- `accounts.test.ts` expected that an upload names no id and that empty `objects` answer `no_account`; it names its picture now, so the general rule holds for it and the answer is `other_object`. In `requests.ts` the upload's id is swapped as every other one is, but for the form "repeated" (a second id behind the first): the first segment says whose address it is.
- `attacks-187` (`nothing_stored`): discovery lets the name of a public Page out; that nothing of it is stored is for TADL2S12 to prove. `attacks-1` and `attacks-3`: a row is refused; that the bytes hold nothing of the context is what the test shows.

For the reviewer: the door compares ids without their kind, at every platform, so a tie whose two numbers are swapped passes when both are ours (docs/DECISIONS.md). That the first segment of an upload's address is the picture is LinkedIn's page and the wire's reading, not yet seen live; another form would be refused, never let out.

Types in tests: checked with a config below `.tmp/` (removed again) that extends the server's and includes both folders: no error in a file of this step; three in files it does not touch (`leak.test.ts` line 419, `test/procedures/support.ts` lines 9 and 101).

Skipped: none; the brief asks for no live check.

Size: 40 lines of code + 497 of tests, and 55 cases in JSON.
