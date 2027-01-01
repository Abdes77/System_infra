# Review of TUP1S02 · Laying together

The code is right; nothing in `packages/config/src` was changed. Four test cases had gaps, which are closed. No protected path and no frozen contract file was changed.

## Found

1. **Low, a missing check (repaired).** A placed own page or own column stands behind a new thing of the admin that has no predecessor (rule 2, and a `- TUP1S02:` line of `docs/DECISIONS.md`). Only `detail` was tested for the order of the two. With own ones put before the new one everywhere, all 41 cases stayed green. Added to `own 2` (menu) and `own 4` (columns).
2. **Low, a missing check (repaired).** When an own page has the id of an item of the role's menu, the item must be drawn, not the empty own page. The code does so, but no case held it. Added to `own 3`.
3. **Low, a missing check (repaired).** One of the three lookups with `Object.hasOwn`, that of `settings.typeId` in `listIn`, could be planted away unseen. Settings from JSON never inherit a `typeId`, so no user could meet it. Added to `own 5`.

All additions are in `packages/config/test/personal-apply.test.ts`; no existing expectation was changed.

## The questions of the brief

- **An id that was in neither input:** none found, by any layout. An id of `order` counts only when it is in the container's own list or in `own`. Own ids stand only at the top of the menu, in `columns`, and in `fields` of a `detail`, and fields only for the block's record type.
- **A block that fails its schema:** none in 12,000 generated pages, each `list`, `detail`, `form`, `board` and `tabs` of the result parsed with its real schema. This holds while own field ids are valid ids. `apply.ts` does not check that; the builder recorded it in `docs/DECISIONS.md`.
- **A child of another container, or an id in two places:** without effect in a container it is not a member of; named twice in one, it stands once, at its first place. The exception is an own page whose id is that of an item inside a group: it would stand at the top as well. `own` comes from the server with ids of `newId()`, so a layout cannot cause this.

## For the next steps

- The proof of the whole run of TUP1S01 (`autobuild/reports/TUP1S01.verify.md`) was not there during this review. GitHub's run 52803354860 on a9739b81a6 was still queued, so nothing red was known and nothing was repaired for it. The gate `whole TUP1S01 TUP1S02` still needs that proof from the track session.
- TUP1S03 should take note of the builder's `DECISIONS` line on `place`: moving a field of the app away from in front of an own field can carry the own field into the last section.
- `THIRD_PARTY.md`: the step copied no file, so no row is owed.

## Evidence

Ran: `tup1-checks.mjs cases` before and after the additions (41 cases passed; nav=8, page=8, own=9, sections=8, hostile=6); after them `tup1-checks.mjs surface TUP1S02` (ok), `node tools/verify.mjs --only typecheck` (ok, 85.5 s), `--only lint` (ok, 25.2 s), `--only check` (ok, 148.2 s). Also a scratch test, since deleted: 12,000 generated pages and 20,000 menus against a second, naive writing of the rules, with frozen inputs, all equal. `pnpm verify` was not run, as the brief says.
Planted: 33 faults, each alone, the test file run and the source restored, in the table below; the seven of the brief are among them. 29 went red at once, 3 only after the added checks, and 1 changes no result (it only removes a shortcut).
Callers: `applyPersonalNav` and `applyPersonalPage` are exported by `packages/config/src/index.ts` and called by the test file alone; `placesOf` is called by the test file alone; the other functions of `places.ts` by `apply.ts` and `placesOf`; `laidOut` and `shownOf` inside `apply.ts`. No product code calls any of them yet. The `placesOf` of `packages/ads-text` and `packages/ads-wire-google` are other functions of the same name.
Read: whole: `apply.ts`, `places.ts`, `layout.ts`, `lists.ts`, `own.ts` and `limits.ts` of `packages/config/src/personal/`, `packages/config/src/format/refs.ts`, `packages/config/test/personal-apply.test.ts`, `packages/config/test/personal-support.ts`, `packages/runtime/src/nav/toNav.ts` (an item without page and children draws nothing, as the comment says), the block `tabs`. In part: the settings of `list`, `detail` and `form`, `packages/config/src/format/document.ts`, `packages/config/src/contract.ts`, sections 5 and 9 of `docs/design/part-47.md`.

| Fault | Cases that went red |
| --- | --- |
| a new id at the end (brief) | nav 4 to 7, page 7, own 6, sections 2, 5, hostile 1, 3, 5 |
| rule 2 over all sections at once (brief) | sections 2 |
| an unplaced own field in `columns` (brief) | own 4, 9 |
| the same, with the shortcut for `columns` gone too | own 4, 9 |
| only that shortcut gone | none: the result is the same |
| the record type of an own field not compared (brief) | own 5, places 2 |
| the last tab left out (brief) | hostile 4, 5 |
| a copy for an empty layout: menu (brief) | nav 1 |
| a copy for an empty layout: page (brief) | page 1 |
| no `Object.hasOwn`: the layout (brief) | hostile 3 |
| no `Object.hasOwn`: `PERSONAL_LISTS` (brief) | hostile 3 |
| no `Object.hasOwn`: `settings.typeId` (brief) | none at first; own 5 after the added check |
| own ones before a new thing of the admin, everywhere | none at first; own 2, 4 after the added checks |
| an own page drawn in place of the item with its id | none at first; own 3 after the added check |
| own ones that do not fit cut from the front | own 8 |
| an id that is gone ends the section of an own field | sections 5 |
| hidden ones counted against `max` | own 8 |
| hidden ones counted against `groupMax` | own 8 |
| a visible tab with a feature is enough | hostile 5 |
| the one that stays taken by the admin's order | sections 4, hostile 4, 5 |
| own fields only with a layout | own 6, 8 |
| own pages in every group | own 1, 2, 3, 9 |
| own fields in a `form` | own 7, places 2 |
| outer blocks laid before inner ones | page 3, 5 to 8 and 17 others |
| outer items laid before inner ones | nav 7, hostile 6 |
| an emptied group with a page left out | nav 8 |
| the hidden mark of an own one ignored | own 9 |
| an id of the app that is among the own ones, twice | own 3 |
| "nothing changed" judged by the length alone | nav 2, 4 to 7, page 3, 8, own 4, sections 1, 2, 8, hostile 3 |
| slots rebuilt by assignment | hostile 3 |
| only the changed slots kept | page 3, hostile 3 |
| a leading own field behind the new ones | sections 6 |
| unplaced own ones first | own 1, 2, 3, 6, 8, 9 |
