# TADL2S03: review

Reviewed `031091d4a..672754280` against the brief, Q41.1586, Q41.1598 and the vendor's pages. No wrong behaviour was
found; two claims in fixtures and one note were corrected.

## Found and changed

1. **Low, honest evidence.** `test/fixtures/imageState/build.json` said `confirmed: true` for the encoded URN in the path.
   The page's sample of a single image writes it plain (`/rest/images/urn:li:image:…`); only its batch get and its update
   encode it. The fixture is now `confirmed: false` and says so, and the note of `imageState` in `src/notes.ts` names it, so
   that the live check looks at it. The request itself stays as the brief settles it.
2. **Low, honest evidence.** `test/fixtures/pageNames/answer.json` is called the page's sample, but had another
   `vanityName` for 90966477. Corrected to the page's text (`devtestcocompany`). The wire does not read this member.

Neither changes behaviour, so there is no new test.

Changed after the full run: `packages/ads-wire-linkedin/src/notes.ts` (text of one note), `packages/ads-wire-linkedin/test/fixtures/imageState/build.json`, `packages/ads-wire-linkedin/test/fixtures/pageNames/answer.json`

## Whose right it is: tries to get `granted` without having it

None gave `granted`. Traced in the code, and covered by the builder's tests unless marked "read only":
- another member's `APPROVED` row, alone, before and after ours with another state; ids that begin or end as ours or
  differ only in case: `none`, or the state of our own row
- `roleAssignee` missing, null, a list, a bare id, encoded in whole or in one letter, with a line break or blank, an
  organization, `urn:li:member`, too long; on the asked Page, on another Page: `unreadable`
- such a row on a brand page: `unreadable`
- an `accountId` in the context that is no member id: `unreadable`
- another member's row with more rows behind it: `truncated`, not `none`; our own `REJECTED` row there: `none`
- our row of the role for another Page, or of another role for this Page: not counted (read only)

Thirteen deliberate faults were put into the source one at a time and taken out again (the filter on the member, the judging
of every row, "truncated" asked of all rows, the refusal of encoded text, the form of the person, the brand page's member,
three checks of `pageNames`, two of `imageState`, the header of `deleteDraft`, the body of `tieConversion`). The
step's own test files caught all thirteen.

## The rest that was checked

- `listIdentities` answers as before: `readRoles` only gives more along; its fixtures are untouched.
- `deleteDraft` names one object of the account of the context, and `accountOf` reads that account. `accountOf` is null for
  the other three. That their ids belong to the tenant is for the door and the binding (S09 to S12), as the builder says.
- `src/wire.ts`, `src/adapter.ts`, `src/account-of.ts` and `packages/server` are unchanged. No frozen contract file
  changed. No file was copied and no dependency added, so `THIRD_PARTY.md` needs no row.
- The additions to `account-of.test.ts`, `parse-never-throws.test.ts` and `injection.test.ts` add the new names. The
  exception in `injection.test.ts` holds only for texts that are well-formed image ids; no test was weakened.

Pages opened: on 23 December 2026, version `li-lms-2026-11`, under `https://learn.microsoft.com/en-us/linkedin/marketing/`:
- `integrations/ads/account-structure/create-and-manage-creatives`: `DELETE` with `X-RestLi-Method: DELETE`; 204. As ours.
- `…/create-and-manage-campaigns` and `…/create-and-manage-campaign-groups`: `DELETE` of a `DRAFT`, without that header; 204. As ours.
- `integrations/ads-reporting/conversion-tracking`: `PUT` with both URNs encoded in the key and plain in the body; 204. As ours.
- `community-management/shares/images-api`: the four words of `status`, optional in the schema; the URN is plain in the single sample (point 1).
- `community-management/organizations/organization-lookup-api`: `organizationsLookup?ids=List(…)` with bare ids, `results` by id; no limit named. As ours.
- `community-management/organizations/organization-access-control-by-role`: every sample names `urn:li:person:…`; it does not say that the finder gives only the caller's rows, so the member rule is needed.

## Commands, after the changes

- `pnpm test packages/ads-wire-linkedin`: 31 files, 2009 tests passed; `KAD14 28 of 28`, `KAD14 extras 7 of 7`
- `tadl2-checks.mjs` `free`, `scope`, `extras` (seven names), `fixtures TADL2S03`, `report`, `verified`, `clean`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run: contract section 1 leaves it to the builder and to the next step's full run.
