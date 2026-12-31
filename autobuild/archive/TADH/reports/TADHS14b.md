STATUS: DONE

# TADHS14b: discovery, signed-in accounts, the fake

- `packages/server/src/advertising/transport/discovery.ts`: `sendDiscovery`, `signedInAccounts`.
- `packages/server/src/advertising/transport/fake.ts`: `setFakeWire`, `platformAvailable` with the fake in mind, `fakeAnswer`
  (called at the top of `sendConnected`), `fakeManager` (the one place for TADHS15's `managerOf`).
- `index.ts` exports `sendDiscovery`, `signedInAccounts`, `setFakeWire`.
- `accounts.ts`: the rule on a Page's token, moved from `index.ts` as `asksForPageToken` and now used by both doors.
- Tests: `discovery.test.ts`, `fake.test.ts` (new), helpers in `support.ts`.

## Done when

1. `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts` (run together with
   `tools/test/vitest-projects.test.ts`): `Test Files 13 passed (13)`, `Tests 732 passed (732)`. The attack cases of the brief are
   in the two new files.
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final files.
3. Full run, `.tmp/verify-TADHS14b.log`: `verify: ok in 1389.5 s`, last line `exit 0`. Nothing changed after it but this report.

Verify: exit 0

**It was the second full run.** The first ended with `exit 1`: one test of 58,826 failed,
`tools/db/prune-test-tenants.test.ts` ("touches no tenant inside a cutoff"), over its 120 s. That test deletes every closed test
tenant on the machine without a time limit. A backlog is the likely cause, not proven; my many test runs added to it. Alone it
passed (40 tests, 22 s), and no file of this step is near it. The log of the first run is `.tmp/verify-TADHS14b.run1.log`.

Seven faults put into the sources one at a time (no Page rule, a loose `fields` rule, a fake outside `APP_ENV=test`, no refusal in
discovery, no look at the connector, the id's letters, no `checkRequest`) each turned at least one test red; all were restored.

## The Page's token (the gap named in the notes)

Discovery now refuses `page_token` and every list of Pages, with `fields` too. One path is excepted, `/v27.0/me/accounts`, which
`listIdentities` needs. It passes only when `fields` stands there exactly once, in small letters, begins with a field name, and
names neither a token nor another list of Pages. The old rule also let an empty `fields=`, `FIELDS=id` and `fields=id&fields=`
through; Meta may read those as "no fields" and add the tokens. That reading is a guess, not confirmed on a vendor page.
`listIdentities` of `packages/ads-wire-meta` asks for `id,name,tasks` and fits.

## Deviations

- **Two files outside "Owns" for the fake:** `connected.ts` (one call of the fake, one import) and `vitest.config.ts` with one line
  in its test. Files of the shared test project run in one module context, so a fake left set would answer for the next file.
  `setFakeWire(` now gives a file its own context, like the other seams.
- **`sendDiscovery` raises no alarm**, unlike `sendWire`: no account is named, and a person who picks the wrong connection must not
  call staff. A connection of another connector is still `wrong_account`.
- **`signedInAccounts` is also empty when the connection is not signed in now**, even if its row still holds ids.
- **A managed row stays `not_available` under the fake** until TADHS15, as the notes say (the fake replaces `sendConnected` alone).
- "Two test files" is proven with a second instance of the module in one file and by the test of `vitest.config.ts`, not by two
  files that run side by side.
- Existing code (rule 14): all of it is glue between this repository's own modules, so no search was made. No screen was left out.

## For later steps

- **TADHS15:** `managerOf` returns `fakeManager(platform)` when no row is `ready`. The managed path and `sendWireAsPage` must ask
  `fakeAnswer(platform, request)` where their credential would be read; else the fake does not cover them.
- **TADS:** after discovery, `noteRate` takes `connection:<id>` in small letters as `accountId`. A failed `expect` inside a fake
  shows as `lost`, code `fake`. A tenant's share is one request a second at most platforms, so several reads in a row wait, and
  one that would wait over 2 seconds is `paced`.

## Skipped

None: the step has no live check.
