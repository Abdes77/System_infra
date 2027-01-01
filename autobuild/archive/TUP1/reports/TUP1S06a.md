STATUS: DONE

# TUP1S06a: the admin's reset of a member's arrangement

`personal.admin.reset({ userId })` is in the contract and on the server, behind the grant `manageMembers`. It answers `{ ok: true }` always. For a member it writes and sends the same whether or not they had arranged anything; for an id that is no member's it writes nothing.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/admin-reset.test.ts 'admin reset=9'`: exit 0, `tup1 cases: 9 cases of packages/server/test/personal/admin-reset.test.ts passed; admin reset=9`.
- The `pnpm test` command as autobuild/plan.json has it: `Test Files 26 passed (26)`, `Tests 1941 passed (1941)`. After it I changed only comments in makers.ts and the sentence `sameAnswer` in rows/TUP1.ts, and ran matrix, layout, makers and admin-reset again: `Tests 82 passed (82)`.
- `node tools/verify.mjs --only typecheck`: exit 0, `verify: ok in 57.4 s`. `--only lint`: exit 0, `verify: ok in 18.5 s`. `--only check`: exit 0, `verify: ok in 103.5 s`. All three on the final code.
- `node autobuild/steps/tup1-checks.mjs surface TUP1S06a`: exit 0, `tup1 surface: 22 path(s) changed by TUP1S06a, none it must not touch; no test loosened, no new environment read`; `lines TUP1S06a ..` exit 0, `3 line(s) in the report`. Both ran on this report before this line was filled in.
- Beside these: packages/server/test/personal/attacks.test.ts, `Tests 12 passed (12)`. As the brief says, `pnpm verify` was not run whole.

Rule 14: reused `tenantMember`, `resetUser`, `dropLayouts`, `personalCaller` and `commitChange`; nothing here is generic, so no package was searched, none was added and no file was copied. The audit row and event are written out in admin.ts and not shared with `ownChange` of layout-change.ts: that function is not exported, its file is protected in this step, and it names another action.

Interfaces kept: contract, feature, grant, answer, first line of the handler, action, object, detail, event and feed are as the brief names them; `dropLayouts` and layouts.ts are unchanged; makers.ts changed in its head comment only; `resetUser` has the one importer procedures/personal/admin.ts, in `MAKER_IMPORTERS`, in the head table and in docs/ARCHITECTURE.md.

What an admin can learn: answer: nothing, `{ ok: true }` for every UUID; status: nothing, 200 for every UUID (400 for a text that is no UUID, 403 without the grant, whoever is named); audit row: that the id is a member's, for only then there is one, and never whether something was arranged, for the detail is `{}` both ways; event: the same row both ways, holding the member's id alone; feed: nothing, for the row has the member as its user and the filter of the feed (packages/server/src/feed/filter.ts) gives it to them alone, and it is the same both ways; statements: the same texts both ways, compared whole in `admin reset 1`, for a member who never had anything, one with three layouts and one whose layouts are gone. Not measured: time. Deleting up to 200 rows takes the database a little longer than deleting none, and a reset waits while a change of that member holds their row.

## Faults planted, each restored

I ran admin-reset.test.ts against each, and the check for the second importer.

| Fault | Red |
| --- | --- |
| `NOT_FOUND` for an id that is no member | `admin reset 2`, `3`, `4` |
| the audit row only when something was deleted | `admin reset 1` |
| `dropLayouts` that sends no delete for nothing | `admin reset 1` |
| the grant left out | `admin reset 5` |
| the reset run for the admin | `admin reset 1`, `3`, `5` to `9` |
| the number deleted in the detail | `admin reset 1`, `9` |
| the member not looked up | `admin reset 2`, `3`, `4` |
| the number in a log line | `admin reset 9` |
| `resetUser` imported in procedures/personal/layout.ts | `node tools/checks/personal-tables.mjs`, exit 1 |

Deviations:

- A text that is no UUID is refused by the input schema with 400, so "`{ ok: true }`, always" holds for UUIDs. In docs/DECISIONS.md.
- The handler looks the member up with `who.tenantId`, the tenant `personalCaller` answered, which is `ctx.tenant.id`; so `who` has a use.
- card.ts is untouched: the card names the member by name and address, so `IDS_SHOWN` needs no entry. An id that is no member's has no card, so the assistant cannot send it.
- The assistant's row is `repeat: 'once'`: a second call would take away what the member arranged after the first. In docs/DECISIONS.md.
- `admin reset 1` compares the statements of the change in their order and all statements of the request without it, because two readings of the settings run at once and came in either order in the first run, which was red for that reason alone.
- `personal_fields` and `personal_pages` do not exist yet, so `admin reset 6` holds the marks `has_fields` and `has_pages` and every row of any other `personal_*` table; those tables are covered once they are there.

Also changed: packages/server/test/personal/layout.test.ts: its case `caller 2` asked that no exception of a matrix row holds for the owner's own answer, which cannot be for a row whose answer is the same to everybody; it now leaves out rows with both `sameAnswer` and `differs` and asserts that `personal.admin.reset` is the only one. The rows it judged before are judged as before.

Skipped: none; no live check belongs to this step.
