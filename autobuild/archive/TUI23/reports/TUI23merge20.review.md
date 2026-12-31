# Review of the merge of bundle 20 (ddb2d5db39) into TUI23, commit b2447a68a9

No fault of behaviour was found. One reason in a check's list was untrue and is corrected.

## Found and repaired

1. **Low, `tools/checks/blocks-first-allow.json`, `client /settings/portal`.** The reason said "Its values stay code". Three
   places say otherwise: the line of the table `portal_settings` in the same file ("it gets operations", TBLK12),
   `docs/design/part-60.md` (sections 4.6 and 11), and the track's own decision of TUI23S20 ("TBLK12 may show it as a bound
   module"). The reason now says that the values wait for operations or a bound module. No line was added and no number
   changed. `docs/DECISIONS.md` has one new line at its end that corrects the merge's own line. There is no test: it is text.

No frozen contract file was changed.

## For others, not repaired

- **Low, for TBLK12.** `blocks-first` reads `apps/client` and `apps/admin` only, as `docs/HOWTO.md` says. The screens drawn by
  code in `apps/portal` (sign-in, notices, profile, `/l`) are therefore in no line and not in the figure. Their reasons stand
  in `docs/DECISIONS.md` (TUI23S20). Whether the check should read that app is a change of the check, so it was left.
- **Low.** `docs/BUILD_REPORT.md`, "Final build, track TUI23", points to `autobuild/kpi.json` for K1, K2 and K6. That file now
  holds the bundle's readings, on purpose. The track's own are the rows `TUI23S21` of `docs/KPI_LOG.md`.

## Looked at without a finding

**1. TUI23's behaviour**
- `FormDrawer`: `cancelLabel`, `leave`, `focusElsewhere` and the class names of the question's head are all in the shared
  drawer, and the wrapper hands every prop on. `return-focus.ts` has `elsewhere` and the test for an opener that is gone.
- The domain page, both surfaces: each refusal gives the sentence it gave in HEAD^1, `notSetUp`, `goneOrNotSetUp` and
  `TENANT_READ_ONLY` included. The one difference is an answer with several issues whose first has no text: it now gets the
  sentence of a later issue instead of the general one. That is what TBLK1 wanted for all these pages.
- `members.tsx`: `portal_role`, the filter of portal roles and the sentence on links are there.
- The seven files whose imports moved: only imports changed. `issuesOf`, `conflictReason`, `SELECT_CLASS` and `usePhone` are
  the same code as before the move.

**2. TBLK1's part**
- For every file both sides changed, the lines each side added and removed were compared with what the merge holds. They
  differ only in `domain.tsx`, `members.tsx`, `FormDrawer.tsx`, `kpi.json` and the merge's line in `DECISIONS.md`, all read.
  `domain.tsx` lost TBLK1's edit there, which stands in `domain-page.tsx`.
- The six conflicted documents: both sides whole, no conflict mark left, headings and tables right where they meet.

**3. The three lines and the ceiling**
- They are what `docs/HOWTO.md` allows: `TBLK12` with `added`, and the ceiling one higher for each. The other two reasons are
  true. The track has no other address in `apps/client` or `apps/admin`, no new block type and no settings table.
- The local `origin/main` has no list yet, so the rule "only down" is not tried by the check here. In a scratch copy with
  ddb2d5db39 as main it passes with 72, and refuses 73.

**4. Merged without a conflict**
- `en.json`, `ar-XB.json`, both `suites.json` and `package.json`: a three-way comparison by key finds nothing lost or changed.
- `.dependency-cruiser.cjs`, `vitest.config.ts`, `hooks.ts`, `index.ts` and `RuntimeDataProvider.tsx`: the two sides add
  different things. The portal's client has no `call`, so it offers no `modules`, as the design asks (D14).
- `.github/workflows`, `tools/dev` and the server's portal files were changed by TUI23 only; `ci.yml` equals its copy.

## Run

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, after the correction | exit 0 each |
| `pnpm test`, the shared parts, settings pages, members, navigation | 12 files, 548 passed |
| `pnpm test`, `apps/portal`, runtime, blocks, builder, i18n and tools files that touch either side | 61 files, 1,428 passed |
| `pnpm test`, `packages/server/test/portal` and `shell`, portal roles, the portal's and the crm seed | 39 files, 730 passed |
| `pnpm bundle:report --app portal` | 195.02 kB (at most 250); with the page runtime 320.72 kB (at most 330) |
| `pnpm bundle:report` | 342.26 kB (at most 350) |

## Not run

The browser suites (`test:portal`, `test:e2e`, `test:a11y`), the whole `pnpm verify`, and the tests of the bundle's inbox,
archive and restore work, which this track does not touch. No command was refused.
