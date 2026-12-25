**T15IS11a is built and its checks pass in the worktree.** The full `pnpm verify` was not run, as you instructed. The patch is `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-T15IS11a.patch` (1,201 lines; it reverse-applies cleanly). Nothing is committed.

## Files changed
In `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-02a`:
- **New:**
  - `packages/server/src/invoicing/errors.ts`
  - `packages/server/src/invoicing/settings.ts`
  - `packages/server/test/invoicing/support.ts`
  - `packages/server/test/invoicing/settings.test.ts` (16 tests)
- **Changed:**
  - `packages/config/src/features.ts`: `invoicing.core` is last.
  - `packages/api-contract/test/contract.test.ts`: title and ordered list.
  - `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts`: comment and filter.

## Tests
All ran through the `side` lock on port 5434, in one run on the final code:
- `pnpm test packages/server/test/invoicing packages/api-contract/ packages/server/test/billing packages/config`: exit 0, 69 files and 1,654 tests passed.
- `pnpm typecheck`, `pnpm lint` and `pnpm check` each exited 0.
- An earlier run of `packages/server/test/invoicing` alone also passed (49 tests).

I also removed the locks one at a time to see whether the tests notice:
- **Without `for share` on the entity:** both archive-order tests fail.
- **Without `for update` on the settings row:** the "two sets at one version" test fails.
- **Without the lost-insert refusal:** not run, because another agent held the lock both times. The test "an insert that loses to an uncommitted first row" covers that path and passes on the real code.

The source file was restored afterwards and compared as identical.

## What the report must say
- `Verify:` line: still owed, from the main checkout.
- **No second connection inside `commitChange`:** the entity lookup and the published configuration are read before the transaction. A page unpublished between that check and the write is therefore stored. The brief already allows a stored page that is no longer published.
- **Archive race:** the order is forced with held locks in both directions, using the real `setEntityArchived`.
- **Rule 14 (existing code):**
  - Reused: `parseParticipantId`; `ocrOk` of `@erp/einvoice` for the Luhn check of giro numbers; `LANGUAGE_PATTERN`, `effectiveConfig` and `loadConfigInput` of `@erp/config`; `getEntityFor`.
  - Written here: the IBAN modulo 97 check, about ten lines. The repository and its installed packages have no IBAN validator. I did not search the npm registry, because a new dependency would change `package.json` and the lockfile, which this step does not own.
- **Deviations:**
  - The brief names `getPublished`. It returns only the tenant's own document, so pages from a pinned template would have been refused as `unknown_page`. I used `loadConfigInput` with `effectiveConfig` instead.
  - Issue paths go one level deeper where that helps: `patch.accounts.<n>` and `patch.footer.<lang>`, like the existing `codes.<n>` and `address.city`.
- **`Skipped:`** none.

## Lines to append:
To `docs/DECISIONS.md`, under `## Final build, track T15I`:
```
- T15IS11a: T15IS11 was split in two: this step has the feature key, the errors and the settings as functions, T15IS11b the procedures; a contract without handlers cannot stand alone, because the generated isolation suite calls every procedure and expects 200. `sender_id` is neither taken nor answered by the settings: T15S owns it.
- T15IS11a: a page of the settings is checked against the effective published configuration (`loadConfigInput` with `effectiveConfig`), not the document of `getPublished`, which lacks the pages of the pinned template; it is read before `commitChange`, because it takes a connection of its own, so a page unpublished in between is stored and answered as any page that is no longer published.
- T15IS11a: an unknown, malformed or other tenant's entity is `MoneyEntityNotFound` for reading and setting, before the patch is judged; a patch that changes nothing writes nothing (as `money.entity.update`), so an entity without a row stays at version 0; a named version other than 0 on an entity without a row is `stale_version`.
- T15IS11a: issue paths name the place inside a member (`patch.accounts.<n>`, `patch.footer.<lang>`); a wrong type is `invalid_value`, a footer text over 1,000 characters `too_long`; a footer needs no `en` text (a Swedish company may write Swedish only) and blank texts are dropped; IBAN and BIC are stored in upper case; a BIC is checked for its ISO 9362 form with any kind of account; IBAN check digits 00, 01 and 99 are refused, the length per country is not checked.
```
No other shared append-only file needs a line.

## Unfinished or uncertain
- **For T15IS11b:** the function does not limit how many languages a footer may have, so the contract schema should. `updatedAt` is null and `version` is 0 until the first save. The handler should map `MoneyEntityNotFound` to `NOT_FOUND`. `InvoicingNotFound` exists as the brief asks, but nothing throws it yet.
- **`node_modules` was stale:** the worktree lacked the links for `@erp/einvoice`, `@erp/tax` and `@erp/country-packs`. I ran `pnpm install --offline --frozen-lockfile` there, and no tracked file changed. The main checkout may need the same if it was installed before T15IS05a.
- **`git add -A` also staged `.env.test`** in the worktree. The patch leaves it out.
