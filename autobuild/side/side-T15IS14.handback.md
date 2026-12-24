# T15IS14, moved onto a95aa5541 (24 December 2026)

`t15i-side-T15IS14.patch` applies plainly to a95aa5541 (T15IS05c in). It writes the roles over the read rules T15IS01b gave `admin`, so nothing is taken back first. `side-T15IS14.lines` is unchanged.

- **The test of the exact rights:** T15IS01b's "are read by the admin and written by no role" is out of `crm-template.test.ts`. In its place, `invoice roles` pins the whole: the four roles there are; for each role on each of the four types the exact rules, conditions and actions, and the exact hidden fields (`viewer`: every money field, the others: none); then `allows` for seven actions on a draft and a posted invoice, and real writes through the record store for the four roles and a member without one.
- `autobuild/FABLE_OWED.md` has the row now, without the words that name a model.

Results on that tree, through the lock: typecheck, lint and check exit 0; `crm-template`, `crm-template-reach`, `packages/config`, `packages/permissions/test/matrix` and `server-admin/test/crm-upgrade.test.ts` together 14,283 of 14,283; `pnpm seed:templates` and `pnpm seed` exit 0. Not run: `kpi:k2 --gate`, the full verify.

What follows is the hand-back of the older base; where the two differ, the above counts.

---

# T15IS14: the roles on invoices, and who may post and pay

Built on my T15IS01b; local commit `57e0928c8` in `t15i-side-02a`, never pushed.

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

| Check | Result |
| --- | --- |
| `pnpm typecheck`, `lint`, `check` | exit 0 each, before the last changes to tests; lint again afterwards: exit 0 |
| `pnpm seed:templates`, twice | published, then unchanged |
| `crm-template`, `crm-template-reach`, `packages/config`, `permissions/test/matrix`, `audit.test.ts` | 14,220 passed, 2 failed: two wrong expectations of my new tests (an unread record is "not found", permissions.md 4.3; an absent `export` is there as `read`). Corrected |
| `crm-template` and `config/test/integration` after that, twice | 33 passed, both times |
| `procedures`, `inbox`, `packages/builder`, `tools/seed` | 2242 passed |
| `print`, `workflows`, `billing`, `signup`, `schedule`, `limits`, `record-jobs`, `permissions`, `packs`, `invoicing`, `ai`, `knowledge` | 1889 passed, 2 failed: `builder-grants.test.ts`, because my base lacks your repair of it in T15IS01a. With it: passes |
| `packages/server-admin` | 1280 passed, 1 file failed: `crm-upgrade.test.ts`, over 200 operations in one call. Repaired in the T15IS01b patch; passes |
| `isolation`, `isolation-jobs` | 2917 passed |
| the other folders of `packages/server/test` (not `request-path`, `ai-eval`, `custom-domains-safety`, `handoff`, `tenant-domain`) | 3560 passed, 1 failed: `finance/hardening.test.ts`, the open point of merge 2b |

`crm-template.test.ts` proves, for the four roles and a member without one: the exact rules; `allows` for read, create, update, delete, `post`, `pay` and an unknown key on each of the four types, on a draft and a posted invoice; real writes on both, with the posted invoice unchanged; no money for a viewer in `get`, `list` and `totals`; `finance` on every other type refused; `covers([admin], finance)` ok, and `sales` and `viewer` may not hand out `finance`.

Not run: full `pnpm verify`, `kpi:k2 --gate` (for the main checkout, as the brief says), K1, K4, K6, browser suites. Read only: the browser suites that name roles pin no list of all roles.
