STATUS: DONE

# TADHS15: the managed door, sendManager, Page tokens

- `packages/server/src/advertising/transport/managed.ts`: `managedSource` (the credential of a managed row), `sendManager`,
  `noteManagerVerified` after an accepted request.
- `packages/server/src/advertising/transport/page.ts`: `sendAsPage`, the read of the Page's token and what its failures mean.
- `index.ts`: `sendWire` and `sendWireAsPage` share their checks; exports `managerOf`, `sendManager`, `sendWireAsPage`.
- `fake.ts`: `managerOf` (the ready row, else the made-up manager under a fake). The managed path, `sendManager` and
  `sendWireAsPage` ask the fake where their credential would be read.
- `connected.ts`: `sendConnected` split into `exchange`, `cleaned`, `sendThrough` and a `TokenSource`, so that the pacing, the
  gate, the one repeat and the cleaning exist once for all three kinds of credential.
- Tests: `managed.test.ts` (100), `page.test.ts` (64), `importers.test.ts` (17), one case added to `fake.test.ts`, helpers in
  `support.ts`.

## Done when

1. `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts`:
   `Test Files 15 passed (15)`, `Tests 857 passed (857)`. The attack cases of the brief are in the new files.
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final files. The test files of the
   folder were also typechecked with a temporary config (removed). That found one error in `support.ts`, now fixed; the check was
   run again without an error. Small edits to two test files followed it (a planted text in `importers.test.ts`, two calls wrapped
   in functions in `page.test.ts`).
3. Full run, `.tmp/verify-TADHS15.log`: `Test Files 1525 passed | 26 skipped`, `Tests 58960 passed | 48 skipped`,
   `verify: ok in 1510.8 s`, last line `exit 0`. Nothing changed after it but this report.

Verify: exit 0

**It was the third full run.**
- Run 1 (`.tmp/verify-TADHS15.run1.log`), exit 1: `tools/db/prune-test-tenants.test.ts` ("touches no tenant inside a cutoff") ran over
  its 120 s, as in TADHS14b. It deletes every closed test tenant on the machine; the next start closed 2,165 more. My many test runs
  made most of them, I assume. This step does not touch the file. Alone it passed (40 tests, 20 s).
- Run 2 (`.tmp/verify-TADHS15.run2.log`), exit 1 with every test passed: an unhandled rejection from **my own**
  `page.test.ts`, which started two refused calls at once and awaited them in turn. Now it starts them one by one.

25 faults put into the sources one at a time (among them: no parent rule, no `owned`, no comparison of the target, no look at the
manager after a change of the row, TikTok's `code` ignored, a lost token read passed on, the first request's values not cleaned)
each turned at least one test red. All were taken back.

## Notes from earlier steps, and where they are kept

- No second table: `sendManager` uses the door `manager` of `accounts.ts`, which is unchanged. What that door leaves open is demanded in
  `isManagerCall`: a target equal to every `open` id and owned, nothing in `open` without one, `accountOf` as the table says.
- LinkedIn's `createAccount` with a page needs the page as `target` (ruling; stricter than the brief's "no").
- `sendWire` and discovery refuse a Page's token as before. `sendManager` refuses it too, except for `client_pages{id}`,
  `pending_client_pages` and the address `/<business>/client_pages`, which its own calls need.
- The repeat after a `401` passes `object: null`, also for the manager's credential.
- No protected test said that a managed row is `not_available`; none was changed.

## Deviations

- **`connected.ts`, `discovery.ts` and `support.ts` are outside "Owns".** The first two were changed to share the code above. The tests
  of TADHS14a and TADHS14b pass unchanged, but for the case added to `fake.test.ts`.
- **An answer is not cleaned of the manager's refresh token** (Google, Microsoft, LinkedIn), though Q41.416 line 9 says "every value it
  was derived from": `managerAccess` does not hand it out. It is never sent to a platform's API, only to the token endpoint. The access
  token, the proof and the app secret are cleaned.
- Stricter than the brief, each in `docs/DECISIONS.md`: a managed row that **is** our manager is `wrong_account`; a target the request
  does not name is refused; a call must name our manager itself, except at LinkedIn and in Microsoft's search.
- The credential is used only while the row still names the manager account that was checked, also between a `401` and the repeat;
  else `paced`, 1,000 ms.
- `sendWireAsPage` with a `pageId` that is no digits, not in `objects.ids` or not owned: `wrong_account` with an alarm. Meta's limit
  codes in the body of the token read (4, 17, 80004 and others) stop the account like a 429. The numbers are repeated from
  `packages/ads-wire-meta`, because the transport depends on no wire.
- `importers.test.ts` reads `.tsx` and JavaScript files too, and refuses namespaces, `export *`, dynamic imports and the inner files of
  the transport.
- `managerOf` is tested in `managed.test.ts`, which holds the lock on the manager rows, not in `fake.test.ts`.
- The DECISIONS lines stand at the end of the existing section "Final build, track TADH", before track TADF's.
- Existing code (rule 14): `managerAccess`, the door of `accounts.ts`, `@swc/core` for the imports. No search on npm: the rest is
  specific to this contract. No screen was left out.

## Not closed here

- **Which `fields` a Meta request asks for** is not checked for a managed row beyond a Page's token. `/act_<own>?fields=business{owned_ad_accounts}`
  names no foreign id and could list our business's accounts. The fields are constants of the wire; the review of the Meta binding must
  hold that none names such a list (TADHS12's review says the same).
- `noteManagerVerified` marks the row of the platform, not the credential used. If staff replace the credential while a request is under
  way, an answer to the old one could mark the new one as verified.

## For later steps

- **TADS:** `sign_in_again` for a managed row means that **our** credential is dead: work for staff, not for the tenant. Pass
  `parentExternalId` for Google, Meta and TikTok as `managerOf` gives it, for Microsoft as the account's own customer.
- **TADM:** give `target` exactly when the call names an id beside our manager: always for `requestIdentity`, `closeAccount` and
  `moveBalance`, for TikTok's `readBalance`, and for LinkedIn's `createAccount` with a page. At TikTok a marker with five digits in a row
  is read as an account id, so `findAccounts` would be refused: markers must not have that. `advertising/managed/` is the only folder
  that may import `sendManager`. Calls are paced under our manager's id: `noteRate` for them takes that id.
- **TADF2:** pass the Page's id and the form's id in `objects.ids`. A Page call costs one request more than its `cost`.

## Skipped

None: the step has no live check.
