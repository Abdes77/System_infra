# Review of TIMPVHS01

Two small problems, both in the fixtures that later steps may not edit. Both fixed, each with an assertion in `account-today.test.ts`. No product code, no existing test and no frozen contract file changed.

## Found and changed

1. **Minor. `vendor.codeFor` gave a code for an authorize URL on any host.** A start that sent the person to a foreign host would still have finished with `ok`, so a test of O02, O04 or O10 that forgets to look at the URL itself would have passed over the attack. It now throws unless the URL is `https` on one of the vendor's own hosts, without another port. Test: in fixture 1, a good URL, a foreign host, a port and `http`.
2. **Minor. `settingsFrom` handed out `constructor` as `hostile`.** `HOSTILE_NAMES` marks it `only: 'choices'`, because it is a good name before a fixed ending, but the generated settings lost that mark. A test with the `label` form that expects every `hostile` name to be refused would have failed on correct code. It now comes as `random`, and the type says what each kind means. The sequence of a seed is the same. Test: in fixture 7.

## Checked, nothing to change

- **Cases:** all 67 ids, each in the step the brief gives it; the texts compared with the brief and design section 6.
- **The pin:** 13 connectors, read from the keys of the JSON; no `import_*` in `connections.types`, all of them in the staff list. Read, not tried again: the builder's hand-made changes to the JSON.
- **The stop before the claim:** a pre-commit check runs after `authorize` and before `validate` and `apply` (`packages/db/src/write-path.ts`), so nothing is locked while it waits. The deviation from "a wrapper of `TenantDb`" is right.
- **What later cases need of the fixtures**, tried on today's code in a temporary test, since removed:
  - a client in the body, and the form revoke on `connections.remove`
  - an update that moves the connection during the stop, in the code flow and for client credentials without an OAuth row
  - the same during a held answer of the finish
  - a connection removed and made again under its id with another connector
  - `changeRow` with every hostile name: the database itself refuses two, the one with U+0000 and the one of 300 characters
- **The report's claims:** `oauthClient` is asked in nine places in eight files; `storeTokens` without a host fits the brief of S03 (optional in its type).

## For the later steps

- Two gaps are real on today's code, as the brief of S03 expects: a connection moved while the finish waits for its token answer ends in `ok` (O05), and one made again under its id with another connector lets the finish call the second vendor (O12).
- The fake vendor answers its token and revoke paths on every one of its hosts, the API hosts too. A test of a wrong host must look at `seen` or `asked`, not only at the outcome.
- `seen` searches every request for every token each time it is read. For the 5,000 generated settings use `asked`.

## Commands run after the last change

- `pnpm test packages/server/test/connectors`: 21 files, 720 tests passed
- `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`: exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The gate's two git checks against `b069e2035` and its search for skipped tests: nothing found
- No full `pnpm verify`: the brief excludes it for this step, for the reviewer too.
