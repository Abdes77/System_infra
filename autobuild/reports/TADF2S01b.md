STATUS: DONE

Below `packages/server/test/advertising/platforms/meta/`: `cases/attacks.json` (275 cases), `cases/errors.json` (161 rows) and `fields.json` (36 operations), the readers `cases/attacks.ts` and `cases/errors.ts`, and three test files (1,095 tests).

## Done when

- **`attacks.test.ts`** (619 tests). 19 of the 36 have the three `account_in_*` cases; the other 17 stand in `NO_ACCOUNT` with the reason, and the test compares that list with what the wire's `accountOf` says of every build fixture. Each id a request names (Q41.1552, 1) is swapped for one of B and, in another case, kept from the door. The four Page operations have both wrong tokens. Each kind of attack appears, ids are unique, and each `nothing_stored` ends with `Not stored: <what>.`
- **`errors.test.ts`** (347 tests). The numbers are read from the text of `src/errors.ts`. `class` and `code` of each row are compared with what the `parse` of that row's own operation makes of such an answer; the four refusals of our own have no answer of Meta, so there only `invalid` and the operation are checked. `person` is compared with the table of Q41.1553, 4 and `leaves` with the class, both written a second time in the test.
- **`fields.test.ts`** (129 tests). Every build fixture of the 31, every kind and level; the five extras against Q41.1544; no credential, no list of accounts, businesses or users; braces only where the brief allows them.
- Planted faults, each found and then taken out: a new number, a new pair and a changed range in `src/errors.ts`; a field too many in `src/accounts.ts`; a wrong class in `errors.json`; a kind of attack missing in `attacks.json`.
- `node autobuild/steps/tadf2-checks.mjs tests` with the three files (full paths): `ok`, 1,095 passed.
- `free`, `untouched`, `types`, `scope TADF2S01b`: `ok` each; `fullrun TADF2S01b`: `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run before the full verify on the same files.
- The full `pnpm verify` ran once, to its end: `verify: ok in 1588.8 s`, `TADF2-EXIT 0`. No code changed after it.

Verify: exit 0

Rule 14: nothing generic in this step. The readers use `zod`, which `packages/server` already has.

Not confirmed: no page of Meta was read. The subcodes `10/2018001`, `200/1870034` and `299/1870034` only show the form; the brief names two of them in short. `1487506` stands in the wire's table, but our research gives it no meaning; its row says so.

Provides: from `cases/attacks.ts`: `TENANTS`, `BUSINESS`, `ATTACKS`, `type Attack`, `interface AttackCase`, `readAttackCases(json: unknown): AttackCase[]`, `attackCases(): AttackCase[]`. From `cases/errors.ts`: `LEAVES`, `type Leaves`, `interface Person`, `interface ErrorCase`, `readErrorCases(json: unknown): ErrorCase[]`, `errorCases(): ErrorCase[]`. In all three files the manager's operations are called `manager.<name>`.

Not clear in the spec:

1. **`leaves`** has no fixed words in the spec. It is one of 22 words, each explained in `LEAVES`, so that S15 can compare it.
2. **A refused upload** is `our_mistake`, because it belongs to the create of an ad; a lost one is made again.
3. **`6200` and `6202`** (the account has a dataset already): Q41.1510 reads a conflict on a create back by its marker, but a dataset has none. By Q41.1509 it goes to staff.
4. **`415`** on `createAccount` (a second factor for our own user) is `manager_access` like `3980`; the spec names only 3980.
5. **`23007`**: Meta's page names it for making an account. The rows show the core's rule (raising changes are held) on `setBudget` and `setStatus`; what TADM does with it has no row.
6. **An answer about another account**, where the answer has no member for it: the cases put `act_1002` where the object's id belongs, or leave out the proof of success.
7. **Figures of a campaign of B inside A's account** have no case: TADS keeps such a figure and reads the structure again (Q41.1171), which contradicts "nothing is stored". S13 should settle it.
8. **A lead of B in `sendResults`** (`platformLeadId`) has no case: Q41.1552, 1 lets that request name the dataset alone, so neither the door nor `objectIds` would see it. Only TADC can hold it.
9. **`setAccountCap`** has cases under one manager only: in a connected account it is refused (`not_ours`).

For S13: I gave the wire the wrong answers of 15 of the 16 operations with `account_in_answer` that it has today (not `findAccounts`), and four of the lists. It refuses 12 of the 15 itself. It hands these on, so the core must catch them: another account in `getAccount`, `readFigures` and `createAccount`; an ad set of another campaign in `listObjects`; a lead of another form in `listLeads`. By reading its code the same holds for another account in `findAccounts`, another object in `getObject`, a form of B in `listLeadForms` and a shared dataset in `listConversions`.

Deviations: code and tests have 873 lines, about 100 more than the track's guide of 770; the readers and the tables of the spec take the room. To settle the states and what the door and the core can see, I also read parts of TADS, TADM, TADI and TADH on their branches; nothing was copied. `docs/DECISIONS.md` has three new lines under `## Final build, track TADF2`.

Skipped: none.
