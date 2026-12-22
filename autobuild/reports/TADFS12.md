STATUS: DONE

# TADFS12: Manager account; the entry complete

In `packages/ads-wire-meta`: `src/manager.ts` (`createAccount`, `findAccounts`, `requestIdentity`, `identityState`), `src/notes.ts`
(`WIRE_NOTES`), `src/registry.ts` (no `Partial` any more, `wire: AdsWire` without a cast), `src/index.ts` (the entry),
`PAGE_TOKEN_OPERATIONS` in `src/constants.ts`. `src/accounts.ts` now exports what `listAccounts` and `findAccounts` share.
`test/conformance/open.json` is empty. Tests: `test/manager.test.ts`, `test/entry.test.ts`.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s12` -> `tadf-checks cases s12: ok`
- `node autobuild/steps/tadf-checks.mjs open s12` -> `tadf-checks open s12: ok`
- `node autobuild/steps/tadf-checks.mjs fixtures all` -> `tadf-checks fixtures all: ok`
- `node autobuild/steps/tadf-checks.mjs kad14` -> `tadf-checks kad14 : ok` (31 of 31, 100 %)
- `node autobuild/steps/tadf-checks.mjs package` -> `tadf-checks package : ok`
- The full verify, run once on the finished code: 1,430 test files and 52,502 tests passed, 26 files and 46 tests skipped, none of them
  in this package; `verify: ok in 1478.9 s`, `TADF-EXIT 0`

Verify: exit 0

- Also run: all tests of the package (28 files, 1,761 passed), `tadf-checks.mjs drift TADFS12` and `scope TADFS12` -> `ok`.

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none

Fixture corrections: none

Shared ground changed: none

Deviations: none from the brief. Choices it leaves open, each in `docs/DECISIONS.md`:
- `identityState` wants the `id` of our business in the answer. Both lists may be absent, so without it `{}` would read as `none`.
- The id of a Page with a 0 in front throws in `requestIdentity` and `identityState`: it could never be found, and would be `none` for ever.
- A blank `billingId` throws; other text asks for our credit line.
- What TADS, TADF2 and TADI do with 100/33 stood in no document. The notes say: TADS keeps what it knew, TADF2 checks the rights with
  `getAccount`, TADI tries again and reads the form with `listLeads`.
- A note is `confirmed` only when every fixture of its operation is: findByMarker, listIdentities, videoState, listConversions and
  findAccounts. The other 26 are false.

For the reviewer and TADF2:
- **`identityState` reads the first 100 Pages of each list, as its fixture has it, and the contract has no cursor for it.** Once our business has more than 100
  client Pages, a Page outside the first 100 is `list_truncated` for good: never `granted`, never `none`. The note sends TADF2 to
  `listIdentities`, which can be read page by page. That finds a granted Page only; whether a new one was asked for, the server must
  remember itself.
- That Meta names the Page of a waiting request (`page.id`) without being asked for that field stands on no page. If it does not, every
  waiting request is `unknown`. This is safe, but TADF2 then never sees `pending`.

Skipped: none in this step. The unproven points need the live check that TADFS16 writes down; the brief names no line for
`docs/HUMAN_TODO.md`.

Plan changes needed:
- TADFS13: none.
- TADFS15: none.
- TADFS16, "what the binding must do" also gets: hand `parse` of `sendResults` the same input and `ctx.now` as `build`; hand over click ids
  ready as `fb.1.<milliseconds>.<fbclid>`; with more than 100 client Pages look in `listIdentities`; remember each `requestIdentity` and
  never repeat it on `none` alone.
- TADFS16, the points of `TADF-1` also get: whether the answer of `identityState` holds the `id` of the business, and whether a waiting
  request names its `page` without being asked for it.
- TADFS16, "each operation with `confirmed: false`": these are 26 of 31, to be read from `WIRE_NOTES`.
- TADFS16, "what the binding must do" also gets (review): after `createAccount`, and once `identityState` says `granted`, the user of our
  token may still need a task at the account or Page. Meta's guides give it with `POST /act_<id>/assigned_users` and
  `POST /<page>/assigned_users`; no wire operation does it. TADF2 settles how, by hand or with the admin system user.
- TADFS16, the points of `TADF-1` also get (review): which user of our business needs such a task, and whether 3944 is what
  `requestIdentity` answers for a Page we have.
