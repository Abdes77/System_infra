STATUS: DONE

Verify: exit 0 in 2123 s

(The full `pnpm verify`, in the background to its end. An earlier run stopped after 273 s at `pnpm check`: `logical-css` read the word "right-to-left" in a test title of mine as a class name. I reworded the title, nothing else, and ran the whole verify again.)

## Done when

- **`FormDrawer`**: `pnpm test packages/i18n packages/ui/test apps/client/test/settings-parts.test.tsx apps/client/test/countries.test.ts` gives `Test Files 13 passed (13)`, `Tests 98 passed (98)`. `settings-parts.test.tsx` runs Cancel, the cross, Escape and a click outside, each while clean, dirty and saving, with the focus back at the opener (and back in the drawer after "Keep editing"); submitting once by Enter and by the button, never while saving; the reason beside Save and tied to it.
  happy-dom does not turn Enter in a field into a submit, so that test presses the form's submit button as a browser would. The real key was tried in Chromium (below).
- **`PageFrame`**: same file: loading, error with "Try again", empty; "Try again" keeps the focus while loading and works again after a second failure.
- **`Progress`**: `packages/ui/test/progress.test.tsx`: role, value, range, text, no value, right-to-left, a value out of range, a total of 0.
- **Countries**: `countries.test.ts`: 249 unique codes, every one with a name in `en` and `ar`, in collation order. Also compared once with the regions ICU names: the only ones not in the list are no ISO 3166-1 codes in force (`EU`, `XK`, `AC`, `SU` and the like).
- **`Measures:`** is the end of this report.
- **Plan's checks**: the test command above passes; `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0; the three menu texts are in `en` and `ar-XB`; seven `- TUI06S01a:` lines are in `docs/DECISIONS.md`.
- **Tried by hand in Chromium** (a scratch page outside the repository, pack `vanyre`; not a committed test): 1280 and 390 px, both directions. The drawer is 480 px and 390 px wide, no sideways scrolling, the footer stays in view, the bar fills from the start; Enter in a field submits once, not at all while blocked; after "Leave without saving" the focus is on the opener. No page uses the parts yet, so there is no browser or `test:a11y` run of them: the first is TUI06S02's.

## What later steps get

- `apps/client/src/views/settings/parts/`: `FormDrawer`, `PageFrame`, `PageStateView` (the same states for one list of a page that has several), `countries.ts`, `problem.ts`, and `return-focus.ts`: spread `useReturnFocus()` on every `SheetContent` or `DialogContent` opened by state, else the focus is lost at closing.
- `PageFrame` takes `state`: `{kind:'ready'}`, `{kind:'loading'}`, `{kind:'error', onRetry, text?}`, `{kind:'empty', text, action?}`.
- `timeZoneOptions(lang, stored?)`: pass the stored zone. The browser lists `Asia/Calcutta` only, and a stored `Asia/Kolkata` would otherwise be missing from the select. For a currency add the stored code to `codes`.
- If the button that opened a drawer is gone when it closes (the button of an empty state after the first entry), the drawer cannot give the focus back to it: the page has to place it.

Deviations:
- `connections.tsx` is outside "Owns": `issuesOf` and `Issue` moved from it to `parts/problem.ts` and are exported from it again. Importing them from the page would have tied every settings page to its chunk.
- `parts/return-focus.ts` and the export `PageStateView` are not named in the brief; the first is needed for the focus rule, the second for pages with several lists.
- `Intl.DisplayNames` has no names for time zones; they come from `Intl.DateTimeFormat` ("Europe/Stockholm (Central European Time)").
- `datasources` is registered but empty: the brief lists no first text for it.
- The page's side padding is 16 px (the shell's `p-4`), 32 px on the board; the shell belongs to TUI01, so it was left.

Existing code searched (rule 14): the installed `radix-ui` has a progress primitive, used for role and values; `Sheet`, `Dialog`, `Alert`, `Skeleton`, `Button` of `@erp/ui`; `issuesOf` of the connections page. The repository has no unsaved-changes question, country list or focus helper to reuse. No package added, no file copied.

Skipped: none.

Measures:

Board px first, then what gives it. Colours are token names (`bg-card`, `border-border`, ...). 4 px = 1 spacing step. "Gives it" = use the part as it is; "add" = the class to pass. The boards' weight 600 on buttons, badges and labels is 500 (`font-medium`) in `@erp/ui`: leave it.

- Page head: title 26/32 px, 700; help 14 px `muted-foreground`, 2 px under it; main button at the end, 36 px high, wraps under the title on a phone; 16 px between the two; 24 px to the content; page at most 1000 px with 32 px padding, so 936 px of content. `PageFrame` gives all of it but the padding (shell: 16 px).
- Section of a page: heading `h2` 16 px 700, help 13 px `muted-foreground` 2 px under it, 12 px to its table, 24 px between sections: `text-base font-bold`, `text-[13px] text-muted-foreground`, `gap-0.5`, `gap-3`, `gap-6`. No part gives it.
- Drawer, width: `min(480px, 100%)`, full height, end side, surface `card`, overlay `overlay`. `FormDrawer` gives it (`SheetContent` alone is 3/4 wide, at most 384 px, on `background`).
- Drawer, padding: 24 px at the sides everywhere; body 24 px all round, 16 px between fields, scrolls. `FormDrawer` gives it.
- Drawer, head: padding 20/24 px, border `border` below; title 18 px 700; description 13 px `muted-foreground`, 2 px under it; cross 36 x 36 px, 24 px from the end, 16 px from the top. `FormDrawer` gives it.
- Drawer, footer: padding 16/24 px, border `border` above; Cancel (`outline`) then Save (`default`) at the end, 36 px high, 8 px apart; reason 13 px `muted-foreground` at the start; refusal above it in an `Alert` `destructive`. `FormDrawer` gives it. Board button padding 14 px, `Button` gives 16 px: leave it.
- Drawer, field: label 14 px, 6 px to the control, control 36 px high, padding 12 px, radius 8 px, border `input`; error 13 px `destructive` under it, 6 px; two short fields side by side 16 px apart. `Label` and `Input` (`h-9 px-3 rounded-md`) give label and control, `aria-invalid` the red border; add `flex flex-col gap-1.5` around, `text-[13px] text-destructive` on the error, `grid grid-cols-2 gap-4` for a pair. A native select: the class `SELECT_CLASS` of `connections.tsx` (not exported yet).
- Table, frame: `card`, 1 px `border`, radius 12 px, scrolls sideways: a `div` with `overflow-hidden rounded-xl border bg-card` (14 px, the nearest step above) around `Table`, which gives the scrolling.
- Table, head: 40 px high, padding 0/12 px, 12 px 700, spaced 0.06em, capitals, `muted-foreground` on `background`, 1 px `border` below. `TableHead` gives height and border (8 px padding, 14 px 500, `foreground`): add `bg-background px-3 text-xs font-bold tracking-[0.06em] text-muted-foreground uppercase rtl:tracking-normal` (spacing breaks joined Arabic letters).
- Table, row: 1 px `border` below, none after the last; no fixed height: 8 px above and below the content. `TableRow` and `TableBody` give it.
- Table, cell: padding 8/12 px, 14 px, middle; first cell a row heading (`th scope="row"`), name 14 px 700, second line 13 px `muted-foreground` 1 px under it; side information `muted-foreground`; control in a cell 36 px high, at most 210 px wide. `TableCell` gives 8 px and 14 px: add `px-3`.
- Phone card (a table row below the phone width): `card`, 1 px `border`, radius 14 px, padding 14/16 px, 6 px between lines, 10 px between cards; title 16 px 700 with the badge at the end of its line; second line 13 px `muted-foreground`; third line 13 px 600. No part gives it as it is: `flex flex-col gap-1.5 rounded-xl border bg-card px-4 py-3.5`, list `gap-2.5`.
- Dialog: radius 12 px, padding 24 px, 16 px between its parts, title 18 px, text 14 px `muted-foreground` 6 px under it, buttons 36 px high at the end, 8 px apart, Cancel first. `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter` give it (radius 10 px, 8 px under the title, at most 512 px wide): add `bg-card`; a removal's button is `destructive`; spread `useReturnFocus()`.
- Badge: 12 px, padding 2/8 px, fully round. `Badge` gives it. `secondary` (`secondary`, `secondary-foreground`) for a plain state such as "Default", `outline` for a quiet one such as "Archived", `default` (`primary`) for the one that counts, `destructive` for a failure; never `signal`.
- Toolbar: one line that wraps, 12 px between its two groups, 8 px within a group. Filter chips at the start: 32 px high, padding 0/14 px, fully round, 14 px 600, chosen one `foreground` with `background` text, others `card` with 1 px `border`; 44 px high on a phone, in a line that scrolls sideways. At the end buttons and search, 36 px high, together at most 380 px, search with padding 12 px. `Button variant="outline"` and `Input` give the end group; no part gives the chips. Gap to the table: not measured from the board; use the page's 24 px.
- Loading, error, empty: `Skeleton` (`accent`), three bars 40 px high, 12 px apart; error `Alert` `destructive`, 12 px to "Try again" (`outline`); empty: `card`, 1 px `border`, radius 14 px, padding 24 px, sentence 14 px `muted-foreground`, 16 px to its button. The boards read here draw only the skeleton's colour and lines of 14 px; the rest is chosen from the tokens. `PageStateView` gives it.
- Progress bar (not on the boards; chosen from the tokens): 8 px high, fully round, track `muted`, fill `primary` from the start, text 14 px `muted-foreground` 8 px under it; without a value a third of the bar pulses, still with reduced motion. `Progress` of `@erp/ui` gives it.
