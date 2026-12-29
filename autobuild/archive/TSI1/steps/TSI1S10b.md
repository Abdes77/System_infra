# TSI1S10b · The page One version

## Outcome

Staff open one version of an automation, read its parts and what differs from the version in use, write a version of their own from it, and put an earlier one back with a reason.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md section F
- apps/admin/src/routes/automations/ (S10a: `queries.ts`, `page.tsx`, its texts `admin.automations`) and apps/admin/test/automations-page.test.tsx
- apps/admin/src/views/page-parts.tsx (`StaffPage`, `PageState`, `TableBox`, `FormDrawer`, `ConfirmDialog` with `reason`, `Field`, `issueText`)
- apps/admin/src/router.tsx (a route with parameters, `planRoute`); packages/api-contract-admin/src/automations.ts
- mockups in autobuild/designs/vanyre/mockups: `BlockDetail.dc.html` (a detail page) and `BlockForm.dc.html` (a form in a drawer). Texts in them are samples.

## Owns

- apps/admin/src/routes/automations/: `version.tsx`, `parts.tsx`, `write.tsx`, additions to `queries.ts`; one route in apps/admin/src/router.tsx (`/automations/$key/$number`)
- packages/i18n/locales/en.json `admin.automations`, then `pnpm i18n:test-language`
- apps/admin/test/automations-version.test.tsx

## Do not change

- page-parts.tsx, `page.tsx` of S10a except a link, packages/ui/**, server code (a procedure that lacks something is reported, not changed)

## Interfaces

- Head: the automation's name and "Version 3"; its origin (code, staff, by itself), state, since when, who wrote it (`createdByName`), the version it came from (a link); a badge when it is in use. The one main button is *Put this version back* when that is possible (`kept` or `returned`), else *Write a version*; the other is a plain button.
- **Parts** (`parts.tsx`): each part with its name and purpose from the catalog (`admin.automations.parts.<key with underscores>.<part>`, else the purpose the server sends) and its value: a text with its line breaks, a list, a number, yes or no. Text is shown as text, never as markup.
- **Differences to the version in use** (`differences`): per part before and after, one below the other on a phone; added and removed words are marked by words and not by colour alone ("before", "after"); "No difference"; "This version has other parts than today's" when `comparable` is false. No diff library: per part before and after is enough.
- **Versions**: the list of all versions (number, origin, state, when), 50 with "Show more", the open one marked with `aria-current`.
- **Write a version** (`write.tsx`): a `FormDrawer` filled with the parts of the version that is open, one field per part by its kind (text: `Textarea` with a counter against `maxChars`; texts; number with its range; choice; switch). A refused part shows its problem at its field in words (`admin.automations.issue.<code>` for every code of `checkContent`:
  `too_long`, `wrong_kind`, `missing_part`, `too_many_items`, `link`, `email`, `phone`, `money`, `placeholder`, `tool_name`, `markup`, `invisible`, `direction`, `out_of_range`, `too_many_decimals`, `not_a_choice`; look into packages/automations/src/content.ts for any other). After saving: "Version 5 is written. It is not in use." with a link to it.
  Closing with typed text asks first.
- **Put back**: `ConfirmDialog` with a reason (3 to 500 characters) that says from which version to which, and that it holds from the next run on. A `returned` version asks a second question with the event that sent it back (`events` with `key` and `number`) and sends `confirm: true`. `rev` comes from `get`; `stale` reads again and keeps the reason.
- Without `automations.manage` there are no buttons. An unknown key or number: the state "not found" with a link to the list.

## Done when

- `node autobuild/steps/tsi1-checks.mjs tests apps/admin/test/automations-version.test.tsx apps/admin/test/automations-page.test.tsx apps/admin/test/staff-catalog.test.ts` passes
- the test shows, with the real catalog and a stand-in for the API: loading, failed, not found, no permission, read only; a version in use, a kept, a returned, a written one; every kind of part shown and edited; a refused part at its field; put back with a reason, too short a reason, `needs_confirm`, `stale`; all of it by keyboard
- every code `checkContent` can answer has a sentence in the catalog (the test takes the codes from packages/automations/test/cases/contents.json)
- `pnpm --filter @erp/admin build` succeeds
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

The review of TSI1S10c reads this page too.

## Out of scope

- Putting a written version in use without its having been in use (`apply`, TSI3), its checks (TSI2), trials and figures.
