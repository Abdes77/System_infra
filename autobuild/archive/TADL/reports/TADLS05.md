STATUS: DONE

# TADLS05 · Accounts and pages

Verify: exit 0 in 1543 s (1419 test files, 50885 tests)

Rule 14: no new search (contract, section 2: TADLS01 made the track's one search). Nothing copied, no package added.

Fixtures first: written from the vendor's page (opened on 22 December 2026, last updated 2026-04-30) before any file in `src`; unchanged since.

```
da54529f57b415ad9af394fc8f37b8b4edb3ab5859e6ffbf83fcb930eaaa170a  packages/ads-wire-linkedin/test/fixtures/listIdentities/answer-next.json
5b2e5a7c5a73ec87b095c245155e37322b967d0e6dbcfe23de15ee1638e9bf95  packages/ads-wire-linkedin/test/fixtures/listIdentities/answer-older-form.json
47453888449a07ea5bec301c1358ca920e70cda08a7cbba6559b250da1e06805  packages/ads-wire-linkedin/test/fixtures/listIdentities/answer.json
62fdade72ff9bec2eb288427d739b974f91a56bbe36f2af93a5820b17e13ed6c  packages/ads-wire-linkedin/test/fixtures/listIdentities/build-next.json
c5b4796cc8c060397d1b0daca86b0ec10a4409ee8a8570f453cbcb7ce7ab3b1d  packages/ads-wire-linkedin/test/fixtures/listIdentities/build.json
4440725d422a12d7d024f9e669ea215713b57b00ffeb7ac36feff4cebb34d652  packages/ads-wire-linkedin/test/fixtures/listIdentities/error.json
```

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listAccounts getAccount listIdentities`: `tadl fixtures ok`; `words`: `tadl words ok`;
  `notes listAccounts getAccount listIdentities`: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts accounts.test.ts vendor-words.test.ts`: `KAD14 3 of 28`,
  `401 tests passed`, `tadl tests ok`
- `node tools/checks/no-crm-code.mjs`: `no-crm-code ok: 1361 files`; the check is unchanged (`git diff -- tools` is empty)
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok`; `Fixtures first:` stands above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `node autobuild/steps/tadl-checks.mjs save TADLS05`: `tadl save ok`, the line at the top (first run). Nothing changed after it but this report.

Beyond the list: 8 deliberate breaks of the new code, one at a time (for example no `INTERNAL_HOLD`, the next cursor counted after the
roles are filtered, no `organizationTarget`), each made the tests fail.

## For the reviewer and the later steps

- `src/accounts.ts` exports `accountsRequest`, `readAccount` and `readAccounts`; TADLS13 uses them for `manager.findAccounts`.
- `src/json.ts` has `elementsOf` and `nextPageToken`, for the lists of TADLS06 too. Both throw on a form no page shows, which `parsing` turns
  into class `unknown`.
- `src/ids.ts` has `organizationIdOf` (both forms of the URN), for `manager.identityState` too.
- `listIdentities` goes on at `start` plus the rows received, as the brief says, not at the `start` in LinkedIn's `next` link. If LinkedIn gives
  fewer rows than `paging.count` with such a link, rows can come twice on two pages, never be missed.
- `test/vendor-words.test.ts` runs the real check over a small temporary tree, so the word rule is not written a second time.
- `confirmed` is false on one fixture, `answer-older-form.json`: no page shows the older URN for page roles (question 15). The text of the 403
  in `error.json` is the page's description of the status; the page shows no body.

Deviations:

- Small additions to `src/json.ts` (TADLS04's file, not under "Owns"): `elementsOf` and `nextPageToken`. No existing line changed.
- Stricter than the brief: an account's currency must be three capital letters; a page role without the name of its role, or with an
  advertising role and an organization that cannot be read, makes the answer `unknown` (line in `docs/DECISIONS.md`).

Skipped: none. Nothing was sent to LinkedIn's API.
