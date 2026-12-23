# T15IS14: the roles on invoices, and who may post and pay

Built on my T15IS01b; local commit `COMMIT` in `t15i-side-02a`, never pushed.

**Files here:** `t15i-side-T15IS14.patch` (after the T15IS01b patch; `git apply --3way --index`), `side-T15IS14.lines` (for `docs/DECISIONS.md`). If `t15i-side-T15IS01b-admin-read.patch` is in the tree, take it back first (`git apply -R`). I ran this chain of patches in a scratch clone: the result is my commit, byte for byte.

## What the roles say

| Role | `invoice` | `invoice_line` | `invoice_tax` | `product` |
| --- | --- | --- | --- | --- |
| `admin` | all four, `post`, `pay` | all four | read | all four (as before) |
| `sales` | read, create; update and delete while `status` is `draft` | all four | read | read (as before) |
| `viewer` | read, 9 money fields hidden | read, 3 hidden | read, 4 hidden | read, `unit_price` hidden (as before) |
| `finance` (new, no grant) | all four, `post`, `pay` | all four | read | all four |

`finance` also reads `company` and `contact`, and nothing else.

- **A line of `sales`:** the rule language names only fields of the record itself, and `via` says "the linked record is readable", not "is a draft". So the role allows update and delete, and T15D's guard holds a posted invoice: `document_posted`. Proven by real writes.
- **`invoice_tax`:** only `read` for all. The store refuses every write there whatever a role says.

## For the main builder

- **Row for `autobuild/FABLE_OWED.md`.** I did not append it: the brief's text names models, and my limits forbid that in the repository. The brief has the row; the review it asks for is still owed (CLAUDE.md: a change to permissions ships only after an independent review).
- **Existing tenants:** nothing changes for a member until the tenant is upgraded. The upgrade then gives `admin`, `sales` and `viewer` their rules on invoices at once; `finance` is held by nobody until someone hands it out.
- **The API's own feature keys still decide** whether the invoice procedures answer. But the generic `records.*` procedures reach the types as soon as a role names them, with no `invoicing.core`: an admin or a sales person can then create draft invoices through them. I did not change that; judge whether it is wanted before T15IS14 ships.
- `finance` has no page: the CRM's navigation and pages keep naming three roles.

## Report lines

- `Changed tests:` `templates.test.ts` (four roles) and `crm-roles.test.ts` (three type names for admin, one new test for `finance`); `crm-inbox-upgrade.test.ts` and `crm-schedule-upgrade.test.ts` still judge the three roles of their time and now pin that `finance` has no rule on their types; `crm-product-upgrade.test.ts` leaves out `finance` and the rules on invoices; `packages/permissions/test/matrix/actions-oracle.ts` has `post` and `pay` in `KEYS` and one more rule form (`post` for all, `pay` for own records).

## Checks

RESULTS

`crm-template.test.ts` proves, for the four roles and a member without one: the exact rules; `allows` for read, create, update, delete, `post`, `pay` and an unknown key on each of the four types, on a draft and a posted invoice; real writes on both, with the posted invoice unchanged; no money for a viewer in `get`, `list` and `totals`; `finance` on every other type refused; `covers([admin], finance)` ok, and `sales` and `viewer` may not hand out `finance`.

Not run: full `pnpm verify`, `kpi:k2 --gate` (for the main checkout, as the brief says), K1, K4, K6, browser suites. Read only: the browser suites that name roles pin no list of all roles.
