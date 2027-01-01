# TOF1S08a · The staff page makes any offer

Depends on: TOF1S06b, TOF1S07b. Requirement Q42.114 (the page).

## Outcome

On `/trials` staff make and change any offer without a developer: with an end or without, with all kinds of record or some, with what follows, a title and a text. They keep a draft, publish it, see the earlier versions, offer one of them again and copy the link of the offer. Before a save they read what it means for companies that are on the offer today.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs the tests of the packages this step touches and of those that use them. Your own runs are `pnpm test apps/admin/ packages/i18n/` and `pnpm test:e2e e2e/admin/plans-offers.spec.ts`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- `docs/design/part-42.md` 3.4, 4.3, 4.5, 5; `docs/design/part-42-review.md` note 3; the closing blocks of S06b, S07a, S07b
- `apps/admin/src/routes/trials/{page,offer-form}.tsx`, `queries.ts` (whole); `apps/admin/src/views/page-parts.tsx`; `apps/admin/src/routes/plans/{plan-form.tsx,limit-names.ts}`
- `packages/api-contract-admin/src/contract.ts` (`trials`); `packages/i18n/locales/en.json` (`admin.trialsPage`)
- `apps/admin/test/{trials,trials-link}.test.tsx`; `e2e/admin/plans-offers.spec.ts`; `e2e/README.md`

## Owns

- `apps/admin/src/routes/trials/**`; `packages/i18n/locales/en.json` (`admin.trialsPage.*`), then `pnpm i18n:test-language`
- `apps/admin/test/trials-versions.test.tsx` (new); in `trials.test.tsx` and `trials-link.test.tsx` only what the new page changes
- `e2e/admin/plans-offers.spec.ts` (at most 10 s more)

## Do not change

- Server packages and contracts; `/plans`; other pages of the admin app; shared parts beyond a setting they lack.

## Interfaces

Made of what is there: `StaffPage`, `TableBox`, `FormDrawer`, `Field`, `ChoiceRow`, `Badge`, `ConfirmDialog`, `Checkbox`, `Input`. No new block, no new page.

- **The list** has one row an offer (its `family`): the offered version, else the newest. A draft carries the badge "Draft". The state of today (active, used up, out of time, ended) stays; the filter of the status gets "Draft". `storeOffer` in `queries.ts` keeps offers by id today: a save now answers another id, so the kept list goes by family.
- **The form**, in this order: for whom, code or address, plan; length ("Ends after … days" or "No end"); card (not with "No end"); what it gives (features off, limits, kinds of record); what follows; title and text; how often, until when.
  - "No end" also shows "Workspaces per person", 1 at first.
  - **Kinds of record:** "All" or a list of keys, typed one by one, each with "Remove". They are keys of record types, which a company's template brings; the help text says where staff find them. With a list, one sentence: a plan with an inbox or bookings also stores messages and appointments, and those kinds must be in the list for them to go on.
  - **What follows:** "Read-only, then closed", or one of the other published offers by its title or code. With "No end" nothing follows and the field is not there.
  - **Title and text** in the languages the app has, as other language maps of the staff pages are edited; empty is allowed.
- **Fixed once published:** for whom, code, address and plan can be read, not typed; the help says that another code or plan is another offer.
- **Before a save that makes a version** the drawer says: "Companies on this offer keep what they have. New visitors get this version." A change of only until when, how often or status does not say it.
- **Draft and publish:** "Save as draft" and "Publish" for a draft; publishing asks once. A published offer has "Save".
- **Earlier versions:** a section in the drawer: when it was made and what differs from the next, "Offer this version again" with a question. Read-only for `support`.
- **The link** as today (`signupLink`), only for an offer that a visitor can get by it.
- **Refusals by path:** `immutable`, `no_export` ("The plan has no export, so an offer without an end cannot be made for it"), `stale`, `plan_offer_exists`, `code_taken`, and `not_yet` at the length: "Offers without an end cannot be saved yet." S09a removes the last one with its text.
- An answer without `days` means no end; an answer without the new fields (an older server) is an offer with one version.
- What staff type is never lost by a refusal, as today.
- Report line: `NOT FROM BLOCKS: /trials: it exists as a hand-coded staff page over all companies; this step adds fields and a section, no page.`

## Done when

- `trials-versions.test.tsx`: one row for three versions; a save that makes a version, in the list and in the drawer; the sentence before it, and none for a change of dates; earlier versions, "Offer this version again", `support` reading only
- the form: each combination of end, card and kinds that can be chosen is sent as the contract wants it; what cannot be combined cannot be chosen; every refusal above stands at its field
- draft: made, changed, published, and not offered a link before
- a save answered under another id leaves one row, also when an older list arrives after it, and also after `stale`
- 360 px without sideways scrolling, both directions, keyboard only; `accessProblems` finds nothing in the list, the drawer and the questions
- `e2e/admin/plans-offers.spec.ts` also changes the offer it makes and sees one row with the new version; it takes at most 10 s more than before; the report has `Browser time: <seconds> s more`
- texts are in the catalogue, plain, with no word of a database; `pnpm check` passes
- every short command of this step in `autobuild/plan.json` exits 0; the report `autobuild/reports/TOF1S08a.md` holds `Whole run: owed until TOF1S08b`, `NOT FROM BLOCKS: `, `Browser time: `, `Deploy:` and `## Closing block`

## Out of scope

- The second start offer and the walk of a visitor (S08b), an offer without an end in a browser (S10), figures and running trials (TOF3).
