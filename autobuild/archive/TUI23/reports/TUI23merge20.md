STATUS: DONE

The code conflicts are settled and everything asked for passes, except one check. `node tools/verify.mjs --only check`
exits 1, and `blocks-first` is the only check that fails:

```
blocks-first check failed:
  tools/checks/blocks-first-allow.json: the ceiling of route is 69, but 72 lines of that kind name a track: set it to 72
```

**Why it cannot be met.** The task allows new lines with `"track": "TBLK12"` and `"added": "TUI23"`, and forbids raising a
ceiling. The check wants the ceiling to equal the number of lines that name a track, so the two exclude each other here.
`docs/HOWTO.md` ("Hand-coded screens", first row of the table) says to raise the ceiling by one for each such line, and
`onlyDown` in the check allows that rise for exactly these lines. The ceiling was left at 69. Giving the three pages
`"stays": true` would turn the check green, but it would be untrue: `docs/DECISIONS.md` says TBLK12 converts them.

**What is needed.** Whoever may decide it sets `ceiling.route` from 69 to 72 in `tools/checks/blocks-first-allow.json`, and
runs `node tools/verify.mjs --only check` again. The other checks passed with the tree as it is.

## Per file

- `apps/client/src/views/settings/parts/FormDrawer.tsx`: TBLK1's thin wrapper, unchanged. It hands all props on, so TUI23's
  new ones reach the shared drawer.
- `packages/ui/src/components/page-parts/form-drawer.tsx`: TBLK1's drawer with TUI23's `cancelLabel`, `leave` and
  `focusElsewhere`, and the class names `px-6 sm:ps-0` and `leading-snug` in the head of the question. The new texts are
  optional props that fall back to `texts`, as `saveLabel` does.
- `packages/ui/src/components/page-parts/return-focus.ts`: git had merged it. It is TUI23's version, letter for letter, with
  `elsewhere`; TBLK1 had only moved the file.
- `apps/client/src/views/settings/parts/PageFrame.tsx` and `page-parts/controls.ts`: TBLK1's. TUI23 had changed neither.
- `apps/client/src/views/settings/domain.tsx`: TUI23's version.
- `apps/client/src/views/settings/domain-page.tsx`: TUI23's page with TBLK1's `problemOf` and the exported `DOMAIN_PROBLEMS`.
  `problemKey` puts a surface's own text for `NOT_FOUND` (`notSetUp`, `goneOrNotSetUp`) in place of the general one. The
  sentence for `TENANT_READ_ONLY` is as it was.
- `apps/client/src/views/settings/members.tsx`: TBLK1's `MEMBER_PROBLEMS` and `memberProblem`, with the line
  `'VALIDATION:portal_role': 'portalRole'`. TUI23's other changes (the filter of portal roles, the sentence on links) were
  merged by git and stand.
- `apps/client/src/views/settings/parts/problem.ts`: gone; the merge had removed it already, so no `git rm` was needed.
- `portal-links.tsx`, `portal-links/LinkDrawer.tsx`, `portal-links/texts.ts`, `portal/People.tsx`, `portal/PersonDrawer.tsx`,
  `portal/Values.tsx`, `portal/texts.ts`: only the imports changed, to `@erp/ui/page-parts` and `@erp/ui/problem`.
- `apps/client/test/settings-problems.test.ts`: `DOMAIN_PROBLEMS` is imported from `domain-page`, and there is a case for
  `portal_role`, which the test asks of every line of a map.
- `packages/ui/test/page-parts.test.tsx`: three new cases, for `cancelLabel`, `leave` and `focusElsewhere`.
- `docs/DECISIONS.md`: one line at the end.

## Lines added to a list of a check

`tools/checks/blocks-first-allow.json`, kind `route`, each with `"track": "TBLK12"` and `"added": "TUI23"`:

- `client /settings/portal`
- `client /settings/portal/domain`
- `client /settings/portal/links`

No ceiling was changed. `module-catalogue` asked for nothing.

## What was run

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck` | exit 0, 65 of 65 tasks; run again after the last source edit |
| `node tools/verify.mjs --only lint` | exit 0; it prints 61 warnings and 44 infos |
| `node tools/verify.mjs --only check` | **exit 1**, `check failed: blocks-first`, the message above |
| `pnpm test apps/client/test packages/ui apps/portal/test packages/builder/test/roles-editor` | exit 0, 176 files, 4871 tests, no second run needed |
| `pnpm bundle:report` | `shellKb` 342.27; bundle 20 had 342.57, the limit is 350 |
| `pnpm bundle:report --app portal` | exit 0; first load 195.02 kB (at most 250), with the page runtime 320.72 kB (at most 330) |

Not run, as the task says: the browser suites and the whole verify.

## To look at twice

1. The ceiling, above.
2. `/settings/portal` is one address with two parts. `docs/DECISIONS.md` lets TBLK12 convert the list of people, while the
   values stay code. A line can say only one of the two; it names TBLK12, and its reason says that the values stay.
3. `problemOf` takes the first issue that has a line in the map. TUI23's page looked at the first issue only. An answer with
   several issues can now give a more exact sentence than "The change was not saved".
4. The two class names in the question now apply to every user of the shared drawer. TUI23 had them for all settings pages
   already.
5. The check compares with main at the merge base of `HEAD` and `origin/main`. The local `origin/main` is `ebb138158a`, which
   has no list yet, so the rule "only down" was not tried here. Run the check again once the merge is committed and
   `origin/main` is fetched.

Track session, afterwards: `ceiling.route` set from 69 to 72, as `docs/HOWTO.md` ("Hand-coded screens") says for the three lines with `added`; the builder had been told to raise no ceiling and had stopped there. With it `check` exits 0.
