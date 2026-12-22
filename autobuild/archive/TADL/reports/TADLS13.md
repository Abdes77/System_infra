STATUS: DONE

# TADLS13 · Manager operations

Verify: exit 0 in 1809 s (1519 test files, 57140 tests)

Rule 14: no new search (contract, section 2). Nothing copied, no package added; the package's own helpers are used.

Fixtures first: written from the vendor's pages by 11:30:27 UTC on 22 December 2026, before any change in `src`. The sums were taken then and still match.

```
08c6151bef872eba2deed213209fe7ab1db6b640bd52ea3c9d66f5e70a70dba6  packages/ads-wire-linkedin/test/fixtures/manager.closeAccount/answer.json
cd8c64a20ba50d4053997de3e06f80ff133f9dd42d7791cbfdd1dc193c46488e  packages/ads-wire-linkedin/test/fixtures/manager.closeAccount/build.json
8c59521ca5cd6c8af4ed9b6aef9d2969d3d7b36763dd1690b24d9a26d49f1f79  packages/ads-wire-linkedin/test/fixtures/manager.closeAccount/error.json
f40271e237f34ee94a04a8a43601e26c9ece074e98319e52c11d31970396345c  packages/ads-wire-linkedin/test/fixtures/manager.createAccount/answer.json
9107f35ef00b7b83c8f2897194653efc77a5581b93abc851ba69b7a85c994976  packages/ads-wire-linkedin/test/fixtures/manager.createAccount/build-no-identity.json
5d1e812b546cef6fca53dba4d26b20a1efcf14488d19a89a45d31cbef5115296  packages/ads-wire-linkedin/test/fixtures/manager.createAccount/build.json
d47bbbbb5b71b536341cfa649ad05ae4e700473e0e6b980951b703af802ccc55  packages/ads-wire-linkedin/test/fixtures/manager.createAccount/error.json
839d30955476760c6c5c37c797215dbf02af5234c0516d0f918c85851338f8bb  packages/ads-wire-linkedin/test/fixtures/manager.findAccounts/answer-empty-page.json
8ac17c6021ee937a0cd50dc89c7c29b526e45d2ad86be29047003dbd2d4593ea  packages/ads-wire-linkedin/test/fixtures/manager.findAccounts/answer-no-marker.json
33c2eaf4877ee635d3b0f88e44d58083806c59adeff768499ca5faa9019a8f17  packages/ads-wire-linkedin/test/fixtures/manager.findAccounts/answer.json
b8c5c2393a9c4741830880fcdc27141144cde09ed331cb54bda8a12a5c0c8d52  packages/ads-wire-linkedin/test/fixtures/manager.findAccounts/build-next.json
5162745be6bd040188cd8c17b151740ba1b3fb29112ba6d53be1bd2c6e4828bc  packages/ads-wire-linkedin/test/fixtures/manager.findAccounts/build.json
19e695305f8126aa1e7f0e2696fd24391047e34b2384499795f3c150bb379634  packages/ads-wire-linkedin/test/fixtures/manager.findAccounts/error.json
6ffd692c54b34c77c7a045d401187798d35f9ea43a49c66c372c2a6aeb4159c9  packages/ads-wire-linkedin/test/fixtures/manager.identityState/answer-granted.json
0530d1adf95da52781087e6a92a93734e6c43042c29b8a3e98c850d8c0913168  packages/ads-wire-linkedin/test/fixtures/manager.identityState/answer-none.json
aa24078cc91f17b50f7248276dd5c07857714ed9c1432e9f09ac3b06bd5b0f16  packages/ads-wire-linkedin/test/fixtures/manager.identityState/answer-older-form.json
42f6112a5a32d6f43e2ae17e0c2ae6ee8ace2abfe9a6bd41a0b9110cab803a43  packages/ads-wire-linkedin/test/fixtures/manager.identityState/answer-rejected.json
2f52bde55e265d0f5fefb2f29774af9b97909a3eb479e651158cf451b659e7df  packages/ads-wire-linkedin/test/fixtures/manager.identityState/answer.json
bdb7b1a264edd41533c917f5319883d68906ee15074b88ea7de167efcad4eeb3  packages/ads-wire-linkedin/test/fixtures/manager.identityState/build.json
143c33364affcbcfa1aa7b3ea89ccf1195abcac358c82c8dfc615882b08e2cdd  packages/ads-wire-linkedin/test/fixtures/manager.identityState/error-truncated.json
3a15d7dfb5bd4b63fc793168771cdb4f79438cafebd2ad8611e2aa6f846eb089  packages/ads-wire-linkedin/test/fixtures/manager.identityState/error.json
49ad2546c5ed37426895d87e66462a424e1b1cb68b12971b7023e81031f84f0b  packages/ads-wire-linkedin/test/fixtures/manager.requestIdentity/answer.json
4d612ddb66e2744f7fddc873ab9e20baab8d6215ebb82f3d3ed1ea6f4095a4a9  packages/ads-wire-linkedin/test/fixtures/manager.requestIdentity/build.json
3a15d7dfb5bd4b63fc793168771cdb4f79438cafebd2ad8611e2aa6f846eb089  packages/ads-wire-linkedin/test/fixtures/manager.requestIdentity/error-forbidden.json
66d4b6f1327ce80efd604bd2e1f848de2c7dc5cfdbb58d7533f9640c3dbdfb7c  packages/ads-wire-linkedin/test/fixtures/manager.requestIdentity/error.json
```

Fixtures changed: none.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures` with the five operations: `tadl fixtures ok`; `notes` with the same five: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts manager.test.ts account-of.test.ts`: `KAD14 28 of 28`, `1508 tests passed`, `tadl tests ok`
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok`; this report has `Fixtures first:`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0
- `node autobuild/steps/tadl-checks.mjs save TADLS13`: the `Verify:` line above, then `tadl save ok`. First run, no test failed. It skips 48 tests, all in other packages.

Pages opened: (22 December 2026, `?view=li-lms-2026-11`)
https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts,
https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role,
https://learn.microsoft.com/en-us/linkedin/marketing/error-responses,
https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/supported-currencies (31 currencies, the same as in question 10).
The sample in `manager.findAccounts/error.json` is the one TADLS05 took from the page on error handling; that page was not opened again.

## For the reviewer and later steps

- Not confirmed by any page: the 201 of a single create, `count=500`, and the older form of the organization URN in a page role. Nothing was tried against LinkedIn.
- `findAccounts` sends the search of `listAccounts`, so it finds accounts with the status `ACTIVE` or `CANCELED` only. An account that `closeAccount` has sent to `PENDING_DELETION` is not found, and neither is a draft. `WIRE_NOTES` says so for the closing one.
- `identityState` reads only the role `DIRECT_SPONSORED_CONTENT_POSTER`. For a page where our member is an administrator without that role it says `none`, although `listIdentities` shows the page. `WIRE_NOTES` says so.
- `identityState` does not compare the member in a row with `ctx.accountId`. One sample of LinkedIn's page for this finder shows rows of four different members. If LinkedIn really gave those, another member's right would be read as ours. The live check should look at it. In `docs/DECISIONS.md`.

Deviations:

- When the page's row has no state at all (and no other row gives a right), `identityState` is class `unknown`, not `none`. In `docs/DECISIONS.md`.
- `findAccounts` throws for an empty marker, as `findByMarker` does. In `docs/DECISIONS.md`.
- Small changes in files of earlier steps: in `identities.ts` the reading of the rows is now the exported `readRoles`, which `listIdentities` uses too with the same behaviour, beside the exported `PAGE_ROLES` and `POSTER`; in `objects.ts` the check `needed` is exported and its comment reworded. `ids.ts` needed no change.
- The step is over the contract's guide of about 770 lines: 935 lines of fixtures, 254 of tests, 123 in `manager.ts`.

Skipped: no live check belongs to this step. No line was added to `docs/HUMAN_TODO.md`.
