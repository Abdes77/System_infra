STATUS: DONE

`packages/server/src/share/store.ts` and `packages/server/src/share/addresses.ts`: create, read, list, take back and note an
opening of a shared screen. No procedure, no job, no migration, no new dependency.

Verify: exit 0 in 1860 s

`Test Files 1578 passed | 26 skipped (1604)`, `Tests 62340 passed | 48 skipped (62388)`. This step adds no skipped test.
Nothing under `packages/` changed after this run began.

## Done when

- **`pnpm test packages/server/test/share/store.test.ts`**: `Tests 45 passed (45)`. By block, with the number asked for:
  `creating a share` 9 (8), `a repeated command` 9 (7), `the daily limit` 5 (4), `reading a share` 9 (7), `taking back` 5 (5),
  `opens` 4 (4), `what is written down` 4 (3). The state is read back from the tables as the migrator.
  - `a repeated command` covers: the log row removed (same request answers the first share; another person, kind and way are
    `key_reused`; no database error), twice in a row, 10 at once, another person's, another kind, after a failed first one.
  - `the daily limit` covers: the 51st, 60 at once from 45, the 50th repeated, the next UTC day, another person.
  - Two trials against the code, both put back: without the advisory lock "leaves exactly 50 when 60 are sent at once"
    fails; without `for update` "called ten times at once has one time and one audit row" fails.
- **`pnpm test packages/server/test/share/addresses.test.ts`**: `Tests 11 passed (11)` in `describe('addresses')` (9 asked).
- **`pnpm verify`**: exit 0, the line above. Before it `node tools/verify.mjs --only typecheck`, `--only lint` and
  `--only check`: exit 0 each (typecheck on its second run; the first found one type error in `store.ts`, repaired).

No K command stands under "Done when", so none was run.

Rule 14: no search; the store, the limit and the audit facts are specific to this product. No code copied.

Reuse: `claimCommand` and `completeCommand`, `plausibleAddress`, `addressHash`, `encodeCursor` and `decodeCursor` of the
message log, `isMember`, `jobEvent`, the advisory-lock and replay pattern of `procedures/print.ts`; in the tests `inTenant`,
`seedTenant` and `unique`.

UI deferred: none; nobody sees anything of this step.

Deviations:

- `createShare` refuses more than the brief names, each a neutral `VALIDATION`: bad addresses (it runs `shareAddresses`
  itself), a copy without an address (`emails`, `required`), a title or note above its limit (`too_long`), a screen above the
  column's size (`screen`, `too_large`). TAS5S10 lists its refusals in `SCREENS_SHARE_REFUSALS`; `too_large` belongs there
  if `checkScreen` does not already keep a screen below 65,536 bytes.
- PostgreSQL's refusal of a row quotes the row in its `detail`. `createShare` passes on only the code and the constraint's name.
- A command the log knows whose share row is gone is `key_reused`; the brief does not name this case.
- `noteOpen` notes nothing for a share that does not exist, and always writes `viewerId` as the actor.
- A cancelled recipient gets `at`, the moment it was taken back.
- `test/share/support.ts` seeds a plain tenant with members, not `crmWorkspace`: the store needs no configuration or roles.
- The choices are lines in `docs/DECISIONS.md` under `## Final build, track TAS5`.
- PostgreSQL is left running for the gate, as it was found; no other process of this step is running.

Skipped: none.
