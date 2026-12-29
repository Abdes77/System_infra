# TADL2S03 · [free] The wire: drafts, picture, tie, names, member

- **[free]** As TADL2S02: only our own package.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1586 Q41.1598`

## Outcome

The wire can delete a draft, say whether a picture is ready, tie a LinkedIn campaign to a conversion rule and give the
names of Pages; and `identityState` counts only the rights of the member it asks for.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/ads-wire-linkedin/src: `extras.ts`, `run.ts` (the pattern), `request.ts`, `images.ts`, `identities.ts`,
  `manager.ts`, `ids.ts`, `restli.ts`, `objects.ts` (`objectPath`), `notes.ts`
- packages/ads-wire-linkedin/test: `run.test.ts`, `operations.ts`, `images.test.ts`, `manager.test.ts`;
  `fixtures/manager.identityState/`, `fixtures/manager.requestIdentity/`
- the vendor pages of B1 for creatives, conversion tracking, images and organization lookup

## Owns

- packages/ads-wire-linkedin/src/drafts.ts, src/tie.ts; additions to `images.ts`, `identities.ts`, `request.ts`,
  `extras.ts`, `notes.ts`; the member rule in `manager.ts` and `identities.ts`
- packages/ads-wire-linkedin/test/drafts.test.ts, test/tie.test.ts, additions to `images.test.ts`, `manager.test.ts`,
  `operations.ts`; test/fixtures/{deleteDraft,imageState,tieConversion,pageNames}/, new files in
  fixtures/manager.identityState/

## Do not change

- `src/wire.ts`, `src/adapter.ts`, `account-of.ts`; what S02 built, but for the four names in `extras.ts`;
  `packages/server/**`
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

This step may run beside TADL2S01, each in its own working tree (contract, note to the session): they own different
files and do not depend on each other. Shared are only lines added at the end of docs/DECISIONS.md. The full `pnpm
verify` runs go one after the other.

## Interfaces and what is settled

- **Fixtures first**, with page and date read; each note in `LINKEDIN_NOTES` has `confirmed: false`.
- `request.ts`: `method` learns `'DELETE'`, `restliMethod` learns `'DELETE'`. Nothing else changes.
- `deleteDraft: WireOperation<{ kind: 'campaign' | 'ad_group' | 'ad'; id: string }, { id: string }>`: `DELETE` at
  `objectPath`, no body, the header `X-RestLi-Method: DELETE` for an ad only; 204 gives the id. Another kind:
  `TypeError`.
- `imageState: WireOperation<{ imageId: string }, { id: string; state: 'waiting' | 'ready' | 'failed' }>`: `GET
  /rest/images/<urn>` (`value(urn('image', id))`); `AVAILABLE` ready, `PROCESSING_FAILED` failed, every other word
  waiting; no text in `status`, or another id: `unreadable`.
- `tieConversion: WireOperation<{ adGroupId: string; conversionId: string }, { id: string }>`: `PUT` at
  `campaignConversions/` and `record([['campaign', …], ['conversion', …]])` with `urn('sponsoredCampaign', …)` and
  `urn('llaPartnerConversion', …)`; body `{ campaign, conversion }` with the same two texts; 204 gives the id of the
  LinkedIn campaign.
- `pageNames: WireOperation<{ ids: string[] }, { id: string; name: string }[]>`: 1 to 50 different ids, else
  `TypeError`; `GET organizationsLookup?ids=List(…)` with bare ids. The value has only what the answer has, in the order
  asked; a name that is no filled text is left out; an id that was not asked for: `unreadable`. The form of the answer
  is the page's; write in the note what it does not say.
- `accountOf` is null for the last three; a test shows it.
- **`identityState`**: each row with the wanted role is judged by the text of `roleAssignee`. Equal to `urn('person',
  ctx.accountId)`: ours. Another text of the form `^urn:li:person:[A-Za-z0-9_-]{1,64}$`: another member, the row is
  skipped. Anything else (missing, encoded, no person): the whole answer is `unreadable` (settled here: for every row of
  the role, not only of the Page asked). "Truncated" is asked of **our** rows: only another member's row on a page with
  more behind it is `truncated`, not `none`. **Three fixtures come first**: another member's `APPROVED` row (`none`), a
  row without `roleAssignee`, a row whose `roleAssignee` is an organization (both `error-*`). `readRoles` gives the raw
  member along; `listIdentities` answers exactly as before (its fixtures are not touched). The note of
  `manager.identityState` says the new rule and stays `confirmed: false`.

## Done when

- `KAD14 28 of 28` and `KAD14 extras 7 of 7` are printed; the surface test names the seven
- a test each: the header of an ad and none of a group; the URN of an image with `_` and `-`; path and body of a tie
  hold the same two ids; 0, 51 and doubled ids refused; an unknown word of a picture is `waiting`
- the three cases of the member, and one more: our own row and another's with different states
- the fixtures of `listIdentities` and the 28 pass unchanged
- `pnpm test packages/ads-wire-linkedin` passes; `src/wire.ts` is unchanged (`scope`)
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `Pages opened:`) and the three `--only` phases pass; last,
  builder only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- The door's entries (S09). Who sends what (S10 to S12).

## Review

By an agent that did not see the work, Opus, high. Whose right is it: try to get `granted` for a member who has none.
Compare the four requests with the vendor pages and list them under `Pages opened:`.
