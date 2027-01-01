STATUS: DONE

`hostFor('neon')` makes a database as a Neon project of its own, finds it again after a stop, and deletes it. It is proven against the stand-in and against Neon-shaped answers with an injected `fetch`. Nothing was created at the real Neon.
Please review first: `create` and `byName` in `packages/db/src/hosts/neon.ts`, which decide whether a `POST` may be made.

## Done when

**1. `pnpm verify` exits 0.**
Verify: exit 0 in 1683 s
(`.tmp/ts6bs05-verify.log`: `Test Files 1811 passed | 28 skipped (1839)`, `Tests 72624 passed | 51 skipped (72675)`, `NEON_API_KEY` unset.)
This was the second full run on the same code. The first ended with exit 1 after 1789 s, with 2 failed tests in `packages/server-admin/test/fleet/alert-rules.test.ts`; see "A test race found on the way".

**2. `node autobuild/steps/ts6b-checks.mjs tests …` (the nine files of the brief)**
`ts6b tests: ok, 109 test(s) of 9 file(s) passed, none skipped`

**3. `NEON_API_KEY=x pnpm exec vitest run packages/db/test/live/neon.live.test.ts`**
`Test Files 1 skipped (1)`, `Tests 1 skipped (1)`. The only test is skipped, and the file calls Neon nowhere else, so no request is made.

**4. `git grep -n "HOST_NOT_BUILT" -- packages tools`** finds nothing (also with `--untracked`).

**5. docs/DECISIONS.md** has six lines `- TS6BS05: …`: adoption by name, the names in `provider_ref`, `-1` for shared, the 30 days of history, `verify-full`, and the OpenAPI file of `@neondatabase/api-client` 2.7.3 (downloaded to a scratch folder and read; not a dependency, nothing copied).

## The reviewer's question: two projects for one id, or a project nobody knows?

- **Two runs at once with one id can make two.** Both see a complete list without the project and both send a `POST`. The adapter has no lock; `createDatabase` (TS6BS10) must hold its lock around `create`. A later run without a stored reference then answers `mismatch`; one with a stored reference does not see the second project.
- **A `POST` without an answer** can leave a project at Neon that is not stored. The next `create` adopts it by name and `remove` with an empty reference deletes it. That relies on Neon's list showing a new project by then, which was not tested against Neon.
- Otherwise a `POST` follows only a complete list without the name, and is never repeated.

## Deviations

- **A stored project whose name is not `erp-<id>` is `mismatch` in `create` too**, not only in `remove`, as the host `local` does.
- **`neonPages` got an optional last parameter `onCut`**, called when a list ends with more to read. An empty page that repeats the cursor just used is the normal end, not a cut: the stand-in ends every list that way, and otherwise no project could be adopted. Three tests were added where the brief asks for one.
- **More than one read-write endpoint is `mismatch`**, so an adopted project never gets the endpoint of a branch somebody added.
- **The owner URL always has its port**, as the host `postgres` does, because without one the driver takes `PGPORT`.
- **A call without any answer is not repeated**, on a read either: the brief names 423 and 5xx only. Running the command again goes on.

## A test race found on the way

`writeSchedule` clears `computed_at` of every month that is not applied, whatever its year. `credits/month.test.ts`, `races.test.ts` and `permissions.test.ts` cause that in the shared `erp_test`, while `fleet/alert-rules.test.ts` plants a computed month there and expects it to stay.
- **Evidence:** a month planted by hand in `erp_test` lost its `computed_at` after each of the three files. In the failed run `month.test.ts` ended 0.1 s before the tests of `alert-rules.test.ts` began. I did not reproduce that exact failure: alone the file passes, and so it did in six runs beside the credits files.
- **A second race of the same kind:** in two of those six runs `credits/permissions.test.ts` read a schedule another file had just written, and failed.
- **Not changed:** neither file belongs to this step, and nothing in this step touches credits. Until it is repaired, a full verify can fail here now and then.

## For the later steps

- `provider_ref` is `{ projectId, branchId, endpointId, database: 'erp', role: 'erp_owner' }`. Against the stand-in the owner URL names another database and role than these two; use the URL.
- A reference without `projectId` counts as empty, so `{ removing: 'true' }` alone is looked up by name.
- TS6BS16, `docs/HUMAN_TODO.md`: Neon's API asks a personal key for an `org_id`, which the adapter does not send, so `NEON_API_KEY` must be a key of the organization.

Rule 14: the client of TS6BS03 is used; no other search. Rule 16: no screen left out.

Skipped: the live check, `pnpm test:live neon` with `NEON_API_KEY` set. It creates and deletes a real project, and the brief forbids running it here. Its `docs/HUMAN_TODO.md` entry belongs to TS6BS16, so none was added.
