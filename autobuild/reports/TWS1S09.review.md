# TWS1S09: review

No code and no test was changed. One line of `docs/ARCHITECTURE.md` was corrected; nothing outside `autobuild/` and `docs/`, so the full verify of the build (S09-build3) still covers the code.

## Found

1. **LATER, changed.** `docs/ARCHITECTURE.md` section 10, row of `sites`: "a yes, a withdrawal, a `pause` or a `resume` ... a site takes 30 of each an hour" read as if `pause` and `resume` had a limit. Only yeses and withdrawals have one. It now says "30 yeses and, counted apart, 30 withdrawals an hour".

No MUST was found. Left as they are, all small:

2. **LATER, not changed.** `previewLink`, `feedback`, `rename` and a `pause` and `resume` in turn write rows with no limit but the general one for requests. The brief limits only yes and withdrawal. While a company is `shut` only `pause` and `withdraw` write at all: a paused site cannot be resumed then, and withdrawals have their 30.
3. **LATER, not changed.** Thirty yeses for a test use up the hour of the yes to going online too (one count for both purposes, as the brief says). A person who tests much waits for the hour to pass.
4. The builder's open points 5, 9 and 11 (the look before the limit, `sites.edit` without `sites.core`, feedback in a support session) are stated truly in the report. Point 5 must be done before TWS12 sets a real check.

## The repairs nobody had seen

- **The 30 of an hour from the rows.** The count stands after the lock on the site's row in the same transaction, right before the insert. The database's trigger refuses any isolation level but read committed, so a caller that waited sees the row of the one before. The trigger sets `at` by the clock of the database, never earlier than the rows before it.
- **The answer after the commit.** Addresses are read before each change. `create` answers with the address it claimed. What stays is one read of the site from the tenant's database after the commit; the report says so.
- **`sites/serve.ts`.** The only change is the word `export` and its comment: what visitors see is decided as before. `addressesOf` gives it the features before the bill (`held`), as the gate does. Its order (verified first, then asked for first, then by name) is that of `site_host`.
- **`sites/images.ts`.** One new read, by tenant, site and hash. A picture the site has is answered before the quota and before any write. One that another call added meanwhile rolls the change back, and its files are dropped.
- **`previewLink`.** The person is asked for first, then the version, the address, and only then the link is made.

## Tried by running (a file of my own, removed again)

- Twelve yeses at once for the 30th place through the API, five rounds: each time one got it, 11 were `rate_limited`, one audit row was written, and a yes to going online was refused and moved no pointer.
- Two sites of one company, and a second company with a site of the very same id, all at once at 29: each site gave exactly one place. The other company's version under the shared id: 404.
- 160 yeses and withdrawals of one version, 16 at a time: 30 of each written, 15 refused, as many audit rows and events as decisions.
- The same yes a thousand times, 20 at a time: 1,000 answers 200, one row, nothing else written.
- `approve`, `back`, `resume` and `previewLink`, each by 16 callers: nobody 401; viewer, sales, limited 403; support staff, with and without the preview header, 403; both previews, also as the role of an admin and of a viewer, 403; the admin of another company 401 here and 404 there; an API key 401 and 404; a user of the portal 404 and 401. A job in the context of a session at `approve`: `FORBIDDEN`. Nothing was written; the admin could do it afterwards.
- `siteImages.add`, six at once with writes of the store failing: 3 answered 200, 3 answered 500. Then again there, on a second site and in a second company: three pictures. Every file in the store was named by a row and every row had its file. A change that fails at its end left no file and no row, and the next try worked. Site or file of the other company: 404.
- A company that is `shut`: `get`, `withdraw` and `pause` answered; `list`, `versions`, `resume`, `approve`, `previewLink`, `feedback` and `records.list` were `TENANT_LOCKED`.

Not run: `back`, `resume` and `previewLink` by a job or a step of a workflow. Read: only `procedures/sites.ts` calls them, and it needs a session.

## The changed existing tests

`store.test.ts`, `yes.test.ts`, `shown-pictures.test.ts` and `email.test.ts` test as much as before; read against the old version.

- `store.test.ts`: the lower counts follow from what now writes nothing. That "back" survives the same version again is in `yes.test.ts`, through a pause.
- `yes.test.ts`: a yes for a test comes first, so the withdrawal in the look writes a row again, and the case counts the three decisions. The clock of the process is no longer moved because it no longer counts.
- `shown-pictures.test.ts`: says both the old order and the new one after a withdrawal.
- `email.test.ts`: still an exact list, with the feature of the two new names.

Three faults put into the code at once and taken out again: no person asked for in `back`; the count without the site; a withdrawal written without a yes. 27 of 106 tests in four files went red, among them "support staff in a session ...", "counts what is written and nothing else ..." and "a withdrawal without a yes ...". `git diff -- packages apps tools` is empty.

## Commands, each exit 0 on the final tree

- `pnpm test` of `procedures/sites`, `site-domains`, `email`, `test/sites`, `test/billing-stage`, `packages/api-contract/test`: 56 files, 1065 tests.
- `pnpm test packages/server/test/isolation/procedures packages/server/test/isolation/sites.test.ts`, alone: 4 files, 1392 tests.
- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: 33 files, 1532 tests. `node tools/checks/assistant-actions.mjs`: 364 procedures.
- `pnpm kpi:k2 --gate`, alone: 26275 of 26275.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

No full verify was run, as ordered.

## Only read

The contract, the rows of the assistant, `names.ts`, `preview.ts`, `world.ts`, migrations 4500 and 4504, `runtime.ts`, `allowance.ts`, `context.ts`. The four files in `contracts/` were not read; `pnpm check` accepts them.

The step changed no frozen contract file, no file of the frozen paths, and copied nothing, so `THIRD_PARTY.md` needs no row.
