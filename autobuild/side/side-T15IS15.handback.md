**Moved onto 9874eea6a, the pushed T15IS08, without a change of content. <!--V-->Not run there yet; the results below are of the tree before.**

# T15IS15 on f0f58effb, after T15IS13 (25 December 2026)

Applies plainly after T15IS13; its content is the same.

Results on this tree: typecheck, lint 0; the upgrade tests and `packages/config/test/templates` 36 of 36. <!--15b-->`check` not run yet.

---

# T15IS15 hand-back (side agent)

Patch `t15i-side-T15IS15.patch`, on top of T15IS13: one new file, `packages/server-admin/test/invoicing-upgrade.test.ts`. Lines for `docs/DECISIONS.md`: `side-T15IS15.lines`. No product code changed.

Upgrade order:
1. Staff look at `upgrades.plan`. `ok: true` and no issues: go on.
2. `duplicate_key` or `reserved_key` (a stored bare key such as `product`, `country`, `vat_number`): nothing is applied. The key in the tenant's own document is renamed to `x_...`; values hang on the field's id, so none is lost. Plan again.
3. `upgrades.apply`. Nothing is visible yet: `invoicing.core` is off.
4. A tenant with its own `x_country` or `x_vat_number` keeps both beside the new, empty fields. If the admin wants the values there, they move them (export and import, or by hand). Nothing copies them.
5. In a tenant on storage 1, an object it changed as a whole (the company, a role) is kept as it is: the template's new rules for it do not come in, and an admin adds them.
6. Turn on `invoicing.core`, `money.entities` and `money.packs`; make the company, apply its pack.
7. An admin assigns the role `finance`. Before that only an admin can post.

## Rollback

- Before any invoice: the tenant is as it was before.
- After a posted and paid invoice: no loss. Types and procedures go out of sight, every row stays, and the next upgrade shows document, number and payment again.

## Limits of the test

- "The version before" is the template without this track's objects, by the test's own list, as the brief asks; not read from git.
- Point 5 comes from the plan's rule for storage 1 and from the brief of T15IS01a; the storage-1 case here tests the key clash.

## Results (through the lock, port 5434)

- The file alone: 10 of 10, and again 10 of 10 straight after.
- `crm-upgrade.test.ts` with `packages/config/test/templates`: 26 of 26.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0, on the tree with T15IS13 and T15IS15.
- Verify: not run here.
