STATUS: DONE

# TADHS14a: sendWire for connected accounts

- `packages/server/src/advertising/transport/index.ts`: the contract's types, `sendWire` (lines 1 and 4, the alarm), the
  refusal of a Page's token; exports `platformAvailable`, `noteRate`, `registerPlatformStop`.
- `packages/server/src/advertising/transport/connected.ts`: `closedFor` (lines 2 and 3), `sendConnected` (lines 5 to 9).
- `packages/server/test/advertising/transport/send-wire.test.ts` (116 cases), `support.ts` (the local server, tenants, sign-ins).

## Done when

1. `pnpm test packages/server/test/advertising/transport packages/server/test/adapters packages/server/test/connectors/oauth-golden.test.ts`:
   `Test Files 26 passed (26)`, `Tests 811 passed (811)`, all attack cases of the brief in `send-wire.test.ts`.
2. `node tools/verify.mjs --only typecheck`: exit 0 (`39 successful, 39 total`) on a first version of the two source files; the
   final ones were typechecked by the full run. `--only lint`: exit 0. `--only check`: exit 0 (`selftest ok: 203 fixtures of 37
   checks`). The new test files were also typechecked with a temporary config, removed again: no error in this folder.
3. Full run, one, `.tmp/verify-TADHS14a.log`: `verify: ok in 1566.0 s`, last line `exit 0`. Nothing changed after it but this
   report.

Verify: exit 0

Six faults put into `connected.ts` one at a time (the object's window taken again on the repeat, refresh token and app secret not
cleaned, `within` too long, no comparison of the connector, a repeat for a request without a token, a wait where none belongs)
each turned at least one test red. The file was restored and compared.

## How some cases are tested

- Two of the gate's answers are not the server's own: the nine codes that are bugs, and the codes during a refresh, come from
  a stand-in that throws `EgressError`. The others come from the real gate and real sockets.
- The timeout case checks that the policy says 15,000 ms and then lets the gate wait 1,000.
- "Another process" is a token stored, or a refresh lease held, by the test while the server holds back its `401`.

## Deviations

- **Every swapped form sends nothing and raises one alarm, but 867 of the 5,454 answer with a `TypeError`**, not
  `wrong_account`: a header written twice and method overrides end in `checkRequest`, which Q41.418 says is thrown. To hold the
  brief's "one alarm" too, every `TypeError` of line 4 notes the alarm. So a plain mistake in a wire (a wrong placeholder) also
  counts as `wrong_account` for staff; the thrown text tells them apart.
- `retryAfterMs` of `platform_stopped` is 60,000: the brief gives it a time but no number. The same for a `paced` without its own.
- The DECISIONS lines stand at the end of the existing section "Final build, track TADH", not at the end of the file, where track
  TADF's section now stands.
- A row that contradicts itself (connected without a connection, managed with one, a connection of another connector) is
  `wrong_account` with an alarm. The managed half is TADHS15's text; it is the same comparison.
- The refusal of a Page's token (the orchestrator's note) is stricter than its text: any list of Pages at Meta (`accounts`,
  `owned_pages`, `promote_pages`) is refused too, in the path or in `fields`, because Meta adds the token there unasked. That is
  from memory; no vendor page was read. The words of a search are not looked at.
- Existing code (rule 14): `refreshConnection`, `readOAuthStatus`, the secret box, the gate, TADHS12's and TADHS13's modules. No
  search on npm: the rest is specific to this contract. No screen was left out.

## For later steps

- **TADS:** pause first, then switch the key off; a feature that is off blocks safety calls too. `registerPlatformStop` gets the
  seal only. A key switched off counts after at most 30 seconds. A `not_sent` can follow a `401`: the platform refused that try.
- **TADHS14b:** use `closedFor(tenantId, platform, 'connected')`, then `sendConnected` with `paceKey: 'connection:<id>'`. The fake
  replaces `sendConnected` alone. `sendConnected` answers `wrong_account` for a connection of another connector and raises no
  alarm by itself; `sendWire` does. `support.ts` has `startPlatforms`, `adsTenant`, `signIn`, `inputFor`.
- **TADHS15:** a managed row without a connection answers `not_available` in `sendForRow`, after all checks: put the managed
  credential there. `tryOnce` takes any token, but the repeat in `sendConnected` is written for a connection. `sendWireAsPage` must
  read the Page's token by itself: `sendWire` refuses that request.

## Skipped

None: the step has no live check.
