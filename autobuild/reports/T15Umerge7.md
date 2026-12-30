STATUS: DONE

# T15U: merge of main 5656e4d24a (bundle 13: T20D, TUI18, TPO10, TUI08's first load, keeper repairs 19)

Parents `2cc895072e` (T15U with T15US07) and `5656e4d24a` (main). Base `b7b7de539b`. Both sides changed 34 files by the plain list and
4 more by rename; 7 had a conflict. **No database was used on purpose:** no migration and no server test ran (see "Still to run").
One thing read it all the same: `tools/kpi/test/k1.test.ts`, run once with the file set, lists the tables of the local test database through `psql` (one read, nothing written).

## Conflicts and resolution

| File | Resolution |
| --- | --- |
| autobuild/FINDINGS.md, docs/KPI_LOG.md | both: main's lines, then this branch's; new line T15U-F3 |
| docs/DECISIONS.md | by script: main whole, then the sections T15I and T15U; the merge line and three `- T15U merge 7` lines at the end |
| api-contract contract.test.ts | main's title (with `portal.links`) and our two keys after it; `portal.links` stands in all three key lists at main's place |
| db tenant-tables.test.ts | counted from the merged manifest: 68 `restore`, 76 `keep` (71 beside the five counted elsewhere), 8 `guard`, 9 `transient`, 2 `counter`, 163 in all |
| tools/contract-frozen.json | written by `pnpm contract:record`; only `permissions.md` is new |
| tools/test/count-baseline.json | joined by file and by test against the base, then the entries of the 148 files that ran here and need no database, written with `count.mjs --write`. The two titles with counts of `tenant-tables.test.ts` are renamed by hand |

`kpi.json` and `suites.json` are main's. `pnpm-lock.yaml` and `openapi/v1.json` are right as joined: `pnpm install --offline` and `pnpm api:openapi` changed nothing.

**Contract.** `docs/contracts/permissions.md` joined without a conflict. Word by word: it is main's file (§5.9 "Public links" and its references) with §6.1 and §6.2 of ours (three importers, "twelve", their sentences), nothing else.
Its hash `04e986f2…` has the merge line of `ec89630e…` and `60e3fab8…`. The line of `ec89630e…` was a merge line of `41d8bd72…`, which a merge line of main (T20D) also names; a hash can be a parent once, so ours is a change record now, reviewed in `T15Umerge5.review.md`.

## What broke without a conflict

1. **Ours was written into main's archive.** Main moved TUI08's `autobuild/{plan,state}.json`, `SPEC.md`, `PLAN_REVIEW.md` to `autobuild/archive/TUI08/`. Git took this for a move of our files: the four were gone from `autobuild/`, and the archive held a mixture. Found by comparing every file one side alone changed with that side. The four are ours again (`git checkout HEAD`), the archive is main's.
2. The merge line above, which only `frozen.mjs` said.

Looked for by script and not found: lines a side added that the result lacks (only the retitled tests and the old hashes), lines a side took out that came back, keys twice in any changed JSON file (the catalogs too), a table or an extra of `client-role.extras.json` twice (163; 304), a migration number of ours in main (main brings only `2001_portal_links.sql`; 290 files).
Main's new checks ask nothing new of T15U's or T15I's code.

## Public links beside invoices

By reading (`packages/config/src/server/portal-link.ts`, `link-config.ts`, `packages/server/src/portal/link.ts`, permissions.md §5.9), not by a test:

- **A type:** a link reaches `invoice`, `invoice_line` or `invoice_tax` only through a portal role of the tenant that reads it, and only when its creator covers that role and may export the type. No template has a portal role. Of the linked type it reads the one record; lines, tax rows and credit notes only where the role's rule ties them to it.
  It writes nothing, so it posts, credits and pays nothing. `invoicing_payments`, `invoicing_tax_waits` and `tax_provider_accounts` are no record types: no link and no portal session reads them.
- **A field:** `posted_by` is of type `user` and hidden from every link. Nothing of 1540 names a member.
- **Open, T15U-F3 (low):** a portal role that reads invoices without hiding fields shows `tax_state`, `tax_calculation_ref`, `tax_account_ref` and `tax_transaction_ref`. This was so for portal sessions before; a link gives it to whoever has the address. They are references, no keys. Not changed here: a merge changes no access rule. The review should judge it.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install --offline` | 0 | lock file unchanged |
| `pnpm typecheck`, `pnpm lint` | 0 | 60 tasks; 11,907 files, no error |
| `pnpm check` | 0 | selftest 277 fixtures of 48 checks |
| `node tools/checks/frozen.mjs` | 0 | 54 files. `--reviewed` can find the two merge lines only once this commit exists |
| vitest without the global set-up, database addresses pointing at a closed port: 157 files (changed files outside the server, and `config`, `api-contract`, `i18n`) | 1 | 148 files passed. Of 9 files 11 tests or set-ups failed; 8 files for the missing database, and `tools/kpi/test/k1.test.ts` because the test database has no `portal_links` yet |
| the same for `tools/test`, `tools/checks` | 1 | red: `sample`, `ads-manager-sign-in` (database), and once `public-api.test.ts` over its 5 s under load; alone 10 of 10 |

## Still to run (database)

1. `pnpm db:migrate`, `--target test`, `--target split` (one file, `2001`); `pnpm check:migrations`.
2. The nine files that failed here: `packages/config/test/{limits,tag-rules,tag-expansion-cache,typed-tables}.test.ts`, `packages/db/test/tenant-tables.test.ts`, `packages/permissions/test/matrix/{portal,part-15-invoicing}.test.ts`, `packages/records/test/documents/registry.test.ts`, `tools/kpi/test/k1.test.ts`; and `tools/test/{sample,ads-manager-sign-in}.test.ts`.
3. packages/db; packages/config (`server/portal-*`, `integration`, `templates`); packages/records/test/documents.
4. packages/server/test: `invoicing`, `portal`, `procedures/portal-links*`, `isolation`, `billing-stage`, `billing`, `assistant`, `jobs`, `automations`, `finance`, `export`, `shell`, `inbox/widget`; packages/server-admin/test: `invoicing-upgrade`, `restore`, `lifecycle`, `export-delete`; tools/seed.
5. `count.mjs --write` for those files, then join: main's ten new server and db test files have no entry in the baseline, and `isolation/cross-cutting.test.ts` names ranges of procedures that moved.
6. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, K4, the browser suites (floors are main's now: 260 and 61).

## Where the next steps meet this merge

Tried with `git merge-tree --merge-base=2cc895072e` against the heads of `s08` (`a34d1aa601`) and `s09` (`a10541867e`). Nothing taken in, nothing run.

- **T15US08:** its code goes in without a conflict. Three files conflict:
  - `docs/DECISIONS.md`: both ends.
  - `autobuild/kpi.json`: main's.
  - `tools/contract-frozen.json`: run `pnpm contract:record`. `permissions.md` itself joins cleanly, but to `1b3a000620b75154ac1b9374f478f521e3626a71c9360e3be3c0b210c7013a25`, not to the step's `72c88e6a…`. Taken in as a patch, the step's CONTRACT line must carry the new hash (clause and review stay). Taken in as a git merge, its line stays and the merge line that the command prints comes after it.
  - `automations/exceptions.json` and `accounts.test.ts`: main did not touch them.
- **T15US09:** only `docs/DECISIONS.md`, also on top of T15US08. The catalogs join cleanly; run `invoicing.test.tsx` once more.
- **Both:** taken in as git merges, with the older base `737785676`, they conflict in `post.ts`, `calculate.ts`, `rows.ts` and more, because T15US07 is one commit here. Take the difference to `2cc895072e`.
- **Third step:** only these two heads were named; `s10` and `s11` were not looked at.

## Briefs that no longer match

- **T15US12:** add T15U-F3: one K1 case with a portal role that reads invoices and a public link to an invoice of A (its own lines and tax rows, no other invoice, nothing of B, no member) and the verdict on the four fields. K1 has 4,849 cases on main now, which weighs on its 240 s.
- **T15US13:** the attacks on names and texts of the provider (HTML in a jurisdiction name) now also have a reader without a sign-in, the link; add a row to the threat model beside main's rows on public links.
- **T15US14:** nothing. A link to the posted invoice may be part of the walk, but needs a portal role made by the test.
- **T15US15:** the browser floor is 260, not 237 (`test:a11y`: 61, was 59). `count-baseline.json` still needs the server files written anew (the names T15US07 changed among them). `2001` is main's, not this track's: `Deploy:` keeps 1540 to 1544.
- **T15US16:** the documents have main's sections on public links; one sentence belongs beside the invoice fields: what a portal role for invoices should hide (T15U-F3), unless T15US12 settles it in code.

Deviations: none.
Skipped: everything under "Still to run", by order (two builders use the database).
