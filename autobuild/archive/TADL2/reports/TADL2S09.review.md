# TADL2S09: review

Four problems found and settled: one serious (every real upload would have been refused), two small, one that belongs to the caller and is written down for it. No way was found for these entries to reach an object of another tenant.

`T` is `packages/server/src/advertising/transport`, `TT` its tests, `PT` is `packages/server/test/advertising/platforms/linkedin`, `W` is `packages/ads-wire-linkedin`.

## The four findings of `TADL2S09.fable.md`

1. **Holds, and is worse than written: serious (function; it failed closed). Repaired in the door and the wire.** LinkedIn's page (Images API, read 24 December 2026) shows only `/dms-uploads/<id>/uploaded-image/0`. Its answers to `initializeUpload`, recorded in public repositories (a Postman export and a recorded test, both October 2026, with `ca=vector_ads`), have `/dms-uploads/sp/v2/<id>/uploaded-image/<file>-/0`, each time with the same id in the image's URN. The door read `sp` there, so every real upload would have ended in `wrong_account` with an alarm; `objects: ['sp']` would have let any picture out; and the wire answered `{ id: 'sp' }`.
   Now one rule, the same text in `T/accounts.ts` and `W/src/images.ts` (`PICTURE`): the id behind `/dms-uploads/`, `sp/`, `sp/v2/`, `sp/sync/` or `sp/sync/v2/`, beginning with a capital and a digit; then what it is; at times a file name that ends in `-`; a number. Everything else is `unreadable`, a second id behind the first included, which passed before. I ran the rule over the addresses GitHub's code search shows: each picture address given in full passes with its own id. Refused are those of videos in parts, addresses that were shortened, and one with a region before the id (`cup-ap-southeast-1`), in a document where address and URN name different pictures.
   Tests, red first: 32 cases (`more-TADL2S09-56` to `87`), nine fixtures (`confirmed: false`), and in `PT/door.test.ts` that door, wire and speaker read the same picture in every form, that door and wire agree on every address of the cases, and that no word of an address lets it out.
2. **Holds, small. Repaired.** For a connected row a `DELETE` passed with a query or a body. `isLinkedinDraft` (`T/accounts.ts`) now asks for neither and serves both looks. Tests, red first: `more-TADL2S09-88` to `92`.
3. **Holds, not repairable in the door.** The ids of `objects` are bare and `SendInput` is frozen for this step, so the door cannot see that the two ids of a tie are swapped. As ordered, `docs/DECISIONS.md` (track TADL2, "for `TADL2S05`") says what `owned` must do: look each id up by its kind (campaign of the row, rule of the row, picture of the row), and that `TADL2S05` checks the merged `owned` for it. It corrects the builder's line that `owned` cannot tell. A test holds that the door lets the swapped tie pass, and a comment stands at `isLinkedinTie`.
4. **Holds, small. Repaired.** An upload with our manager's credential skipped the rule about unknown headers. `staysInAccount` now asks it there as well. Test, red first: "carries our credential with the two headers of the wire and no other".

## What else I looked at

- My own attacks on the tie, the picture and the `DELETE` (encodings, case, a member twice, a second URN in one segment, a list, one more segment, other ids in the body) are all among the builder's cases or covered by one; nothing further found.
- The builder's changes to existing tests weaken nothing. One exception it had made is gone: the swapped form "repeated" is asked of the upload again (`TT/requests.ts`, `TT/requests.test.ts`), because a second id is refused now.
- Existing tests I changed, because the rule is narrower: `TT/accounts.test.ts` (discovery is asked for an upload address of the right form; still `not_listed`), `TT/reach.test.ts` (a `DELETE` with a body is refused one look earlier, and by the second as well), `W/test/images.test.ts` (ids and addresses in LinkedIn's form instead of `a_-1`; five more that name no picture), `PT/hear.test.ts` (the four new fixtures). The speaker (`PT/speaker/hear.ts`) reads the new forms.
- Changed outside "Owns": `W/src/images.ts`, `W/src/notes.ts` (one sentence), as the task allowed. The paths not to be changed are untouched.
- No copied file, no secret, no frozen contract file.

## Left open

- The four forms behind `sp/` are not confirmed by LinkedIn's page. One live answer of `initializeUpload` settles it. A form nobody has seen is refused with an alarm and never let out.
- The builder's report says 72 `build*` fixtures; there are 76 now, all four new ones pass for a managed row. Its list of 13 refused ones is unchanged.

## Checks

- `pnpm test packages/server/test/advertising/transport`: 18 files, 1267 tests passed. `pnpm test packages/server/test/advertising/platforms/linkedin packages/ads-wire-linkedin`: 38 files, 3526 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `tadl2-checks.mjs` `needs tadh`, `cases TADL2S09`, `scope`, `fixtures TADL2S09`, `verified TADL2S09`: ok.
- Types in tests, with a config below `.tmp/` (removed): only the three errors the builder names, in files this step does not touch.
- The full `pnpm verify` was not run: contract section 1 forbids it to a reviewer.

Changed after the full run: `T/accounts.ts`, `T/reach.ts`, `W/src/images.ts`, `W/src/notes.ts`, `W/test/images.test.ts`, nine new files in `W/test/fixtures/{uploadImage,startImageUpload}/`, `PT/door.test.ts`, `PT/hear.test.ts`, `PT/speaker/hear.ts`, `PT/cases/more-TADL2S09.json`, `TT/accounts.test.ts`, `TT/reach.test.ts`, `TT/requests.ts`, `TT/requests.test.ts`, `docs/DECISIONS.md`. The next step's full run covers them.
