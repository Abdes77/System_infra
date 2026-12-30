# Vanyre design facts (from autobuild/designs/vanyre mockups + the code, read 23 Dec 2026)

## 0. Colour map (mockup hex -> token utility)
#F5F7FA background (also table head fill) | #FFFFFF card | #0E1A2B foreground; as a dark fill: sidebar / bg-foreground
#1C3D63 primary (= sidebar-accent) | #E8EEF5 secondary / muted / accent | #55627A muted-foreground
#DDE3EA border / input | #3A6EA5 ring, chart-1 | #B3261E destructive | #D9973B signal (text on it: signal-foreground #0E1A2B)
#D5DDE8 sidebar-foreground | rgba(14,26,43,.5) overlay
No token: #99A2AF (menu group label, idle bottom-bar item), #A9B6C8 (outline badge ring, unchecked radio/checkbox/switch off),
#33506F (button hover; code uses primary/90), #66738A (calendar outside days), #5B6B82 (thumbnail lines).
`signal` and `signal-foreground` are in packs/vanyre.json and styles.css (BRIEF section 3's JSON list does not show them).
Radii in code (--radius .625rem): sm 6, md 8, lg 10, xl 14 px. Mockups: controls 8, cards 12 (boards 13/21/26/27/28), 14 (board 12, mobile rows), pills 999.
Font Manrope (Arabic Alexandria). Mobile breakpoint in code: <768 px (useIsMobile).

## 1. Common shell (13, 21v2, 26, 27, 28)
- Sidebar 256 px, sidebar fill; brand row 56 px, padding 0 16, 21px/700, tracking -.035em; group label 32 px 12px/600 (#99A2AF);
  item 32 px, padding 0 8, radius 8, gap 8, 14px/500; active: sidebar-accent fill, white, 600. Admin (27) adds "Staff" pill (primary) in brand row.
- Header 56 px, card fill, border-b, padding 0 16, gap 12: 32x32 sidebar toggle, 1x16 separator, 32 px outline language button,
  search (32 px, max 320), account (32 px avatar secondary/primary 12px/700 + name 14/600) pushed to end.
- Main: padding 32; vertical gap 20 (13, 26) or 24 (21, 27, 28).
- Title: h1 26px/700, tracking -.02em, line 32; description 14px muted 2 px below. Actions on the same row at the end
  (wrap, gap 16, centred; buttons gap 8).
- Buttons drawn: 36 px, padding 0 14 (16 on board 12), radius 8, 14px/600, icon gap 8. Primary = primary fill; secondary action = card + 1px border.
  Small: 32 px, padding 0 12.

## 2. List page (13 ShellDesktop)
Top to bottom: title row ["Import" outline, "New <thing>" primary] ; (board 25: view tabs) ; filter row (space-between, gap 12):
status chips left (32 px, pill, padding 0 14, 14/600; on = foreground fill + card text; off = card + border), right (basis 380):
36 px "Filter" outline + 36 px search ; AI banner (sidebar-dark box, radius 12, padding 12x16, signal "AI" pill, 14px white, outline button) ;
table box ; footer row (space-between): "8 items" 13px muted | "Load more" 32 px outline.
- Table box: card, 1px border, radius 12, overflow-x auto; table min-width 900.
- Head: 40 px, padding 0 12, 12px/700, tracking .06em, UPPERCASE, muted-foreground, background fill, border-b.
- Cells: padding 8x12, 14px, middle, border-b (none on last row). First column is a row header: name 14/700 over second line 13px muted.
  Secondary values muted; person = 24 px round avatar (10px/700) + name, gap 8; "next step" 600.

## 3. Tabs, segmented control
- Line tabs (25, NavBottomMobile): 36 px, padding 0 12, 14/600, gap 4, strip border-b; selected: foreground text + 2px primary underline; else muted. Phone: 44 px, 0 14, 15px.
- Segmented (28 "Mode"; 12 Tabs): box muted fill 36 px, padding 4 (3 on 12), radius 8 (10); button 28 px, 13/600, radius 6, selected card + xs shadow, else muted.

## 4. Form in a drawer (25 BlockForm)
Overlay over the whole page; panel at inline end, width min(480px,100%), full height, card, big shadow.
- Head: padding 20x24, border-b: h2 18/700 + 13px muted "Fields marked * are required." ; 36x36 close button at end.
- Body: padding 24, column gap 16. Field: column gap 6; label 14/600; required " *" destructive; control 36 px, padding 0 12, radius 8,
  border input, card fill, 14px. Pairs in 2 equal columns gap 16. Select = same box with chevron. Textarea padding 8x12, 3 rows. "Optional" as placeholder.
- Error: border destructive + 3px destructive/20 ring, message 13px destructive below.
- Foot: padding 16x24, border-t, buttons at end gap 8: Cancel (outline), Save (primary).

## 5. Settings pages
### 28 DesignClient (customer)
Title + description, no action. Section (gap 12): h2 16/700; radiogroup of cards, flex-wrap gap 16, basis 220: card radius 12, padding 14, gap 12;
96 px thumbnail (radius 10); radio 18 px + name 15/700 + detail 13px muted (line 1.45). Selected: 2px primary border, radio 5px primary ring;
else 1px border + 1px margin. Section "Mode": h2 16/700 + 13px muted help + segmented (section 3). No Save button (applies at once).
### 21v2 NavSettingsV2
Content max-width 1000. Title row with "Save" (primary 36 px) at end. Section "Workspace default" (gap 16): h2 16/700 + 13px muted;
sub-heads 13/700 uppercase tracking .06em muted ("ON DESKTOP", "ON MOBILE"), each a wrap row (gap 16, basis 320) of choice cards:
horizontal, padding 14, gap 14, radius 12, 132x84 thumbnail + text; selected 2px primary (both may be on).
Section "Per member" (gap 12): h2 + 13px muted; table box as section 2: MEMBER 34% (28 px avatar 11px/700 + name 700 + email 13 muted),
ROLE 14% (secondary badge), ON DESKTOP 26%, ON MOBILE 26% (select 36 px, max-width 210). No footer.

## 6. Figures (26 BlockOverview)
Title row + one primary button. Figure cards: wrap, gap 16, basis 180; card, border, radius 12, padding 16x18, gap 6:
label 13 muted / value 30/700, tracking -.02em, line 1, tabular-nums / note 12 muted.
Chart cards: wrap gap 16, basis 300, padding 18, gap 14; h2 15/700 + 12px muted. Bar rows: grid 104px + bar (16 px high), 13px, axis line at start.
Legend: 10px swatch radius 3, 13px label, value 600. Chat card same shell, signal "AI" pill; bubbles max 70%, 14px (mine primary, reply secondary), input 36 + "Ask".

## 7. Staff console Design (27 DesignAdmin)
Title + description, no action. Cards wrap gap 20, basis 300: radius 12, padding 16, gap 14; 120 px thumbnail; row h2 16/700 + badge
"Platform default" (default variant); row five 20 px swatches (radius 6) | two secondary badges (mode, layout); footer button at end:
outline "Set as platform default"; on the current default: disabled (opacity .5) "Platform default", card 2px primary border.
There is no plan-page board; the plan pages in code follow board 13's table.

## 8. Components (12): states and variants
- Buttons: heights 24 xs, 32 sm, 36 default, 40 lg; hover #33506F; focus 3px ring/50; disabled opacity .5; destructive fill; ghost.
- Badges 12/600, padding 2x8, pill: default (primary), secondary, outline (card + 1px #A9B6C8), destructive, signal ("AI").
  Status map: New=secondary, Contacted=outline, Qualified=default, Proposal=foreground fill (no such variant).
- Input states: focus border ring + 3px ring/50; invalid destructive + message 13px; disabled opacity .5.
- Checkbox 16 px radius 4; switch 32x18 (off #A9B6C8). Card sample: radius 14, padding 24, sm shadow, title 16/700.
- Alert: border, radius 10, padding 12x14, title 14/600, text muted; error: destructive border and text. Toast: dark fill, radius 10, 14/600.
- Menu 208 wide, items 32 px radius 6, highlighted secondary. Tooltip dark, 12/600. Dialog radius 12, padding 24, title 18/700, buttons at end (Cancel, destructive).

## 9. Phone (LeadsMobile 06, superseded by NavBottomMobile 19 for the bar; 390 px wide)
- 19: header 56 px, card, border-b: brand 19/700, 44x44 search + account buttons. Then padding 16: h1 26/700 + "New lead" 44 px (radius 10, 15/600);
  line tabs 44 px; search 44 px, 16px text; chips 44 px in a horizontal scroll row (no scrollbar), no "Filter" button.
- List becomes row cards (gap 10, side padding 16): card, border, radius 14, padding 14x16, gap 6: name 16/700 + status badge at end;
  "Company · interest" 13 muted; "Next: ..." 13/600. No table, no "Load more" drawn.
- Bottom bar: sidebar fill, padding 6 6 14; up to 5 items, 56 px, icon in 52x28 pill (primary when active), label 11.5px (700 white / 500 #99A2AF); last "More".
- 06 (old): h1 28/700, 44x44 icon-only primary "+" (radius 12), search 48 px; badges 4x10 700; white bottom bar (superseded).
- Settings/drawer boards draw no phone version; they rely on flex-wrap (cards stack) and drawer width min(480,100%).

## 10. packages/ui/src exports (index.ts)
Alert (default|destructive), AlertTitle, AlertDescription
Avatar (size sm 24|default 32|lg 40), AvatarImage, AvatarFallback, AvatarBadge, AvatarGroup, AvatarGroupCount
Badge (default|secondary|destructive|outline|ghost|link|signal) — px-2 py-0.5 text-xs font-medium
Breadcrumb, -List, -Item, -Link, -Page, -Separator, -Ellipsis
Button (variant default|destructive|outline|secondary|ghost|link; size default h-9|xs|sm h-8|lg h-10|icon|icon-xs|icon-sm|icon-lg) — font-medium, rounded-md
Calendar, CalendarDayButton
Card (rounded-xl border py-6 gap-6 shadow-sm), CardHeader, CardTitle, CardDescription, CardAction, CardContent (px-6), CardFooter
Checkbox | Collapsible, -Trigger, -Content | Command (+Dialog, Input, List, Empty, Group, Item, Separator, Shortcut)
Dialog (+Trigger, Portal, Close, Overlay, Content, Header, Footer(end on sm+), Title text-lg semibold, Description)
DropdownMenu (+Trigger, Content, Item default|destructive, CheckboxItem, RadioGroup/Item, Label, Separator, Shortcut, Sub*)
Form, FormField, FormItem (grid gap-2), FormLabel, FormControl, FormDescription, FormMessage (text-sm destructive), useFormField
Input (h-9 rounded-md border-input px-3, aria-invalid styles) | Label (text-sm font-medium) | Popover (+Trigger, Content, Anchor, Header, Title, Description)
ScrollArea, ScrollBar | Select (+Trigger size sm|default, Value, Content, Item, Group, Label, Separator, scroll buttons)
Separator | Sheet (+Content side start|end|top|bottom, default sm:max-w-sm, Header p-4, Footer mt-auto column p-4 (not a row), Title, Description, Trigger, Close)
Sidebar* (Sidebar variant sidebar|floating|inset; Provider, Header, Content, Footer, Group*, Menu*, Rail, Trigger, Inset, ...)
Skeleton | Toaster, toast (sonner) | Switch (sm|default)
Table (scrolls; text-sm), TableHeader, TableBody, TableFooter, TableRow (border-b, hover), TableHead (h-10 px-2 font-medium foreground), TableCell (p-2 nowrap), TableCaption
Tabs, TabsList (default muted box|line), TabsTrigger, TabsContent | Textarea | Tooltip, -Trigger, -Content, -Provider | useIsMobile
AppShell (+NavItem/NavGroup types, NAVIGATION_MODES side|bottom|both, BOTTOM_NAV_MAX 5) | AuthLayout | BrandMark, BrandWordmark
DesignPreview (colors, layout sidebar|topbar; h-24), DesignSwatches | inAppHref | ThemeProvider, useTheme, useDesign | cn

## 11. Where the patterns are built (class names to copy)
Customer design page: apps/client/src/views/settings/design.tsx
  page `section.flex.flex-col.gap-6`; title `div.flex.flex-col.gap-0.5` > h1 `m-0 text-2xl font-bold` + p `m-0 text-sm text-muted-foreground`;
  section h2 `m-0 text-base font-bold` in `section.flex.flex-col.gap-3`; choice card `flex flex-[1_1_220px] flex-col gap-3 rounded-xl bg-card p-3.5`
  + `border-2 border-primary` | `m-px border border-border`; native radio `size-4 accent-primary`; name `text-[15px] font-bold`, detail `text-[13px] text-muted-foreground`;
  segmented `fieldset.flex.h-9.gap-0.5.rounded-lg.bg-muted.p-1` > button `h-7 rounded-md px-3.5 text-[13px] font-semibold` (on `bg-card shadow-xs`);
  status `p[role=status] min-h-5 text-sm text-muted-foreground`; load error `<Alert variant="destructive">`.
Customer navigation page: apps/client/src/views/settings/navigation.tsx
  page `section.flex.max-w-4xl.flex-col.gap-6`; h1 `text-xl font-semibold` (differs from design page); intro `text-sm text-muted-foreground`;
  device cards `grid gap-4 md:grid-cols-2` of Card/CardHeader/CardTitle/CardDescription/CardContent `flex flex-col gap-4`;
  row `flex items-start justify-between gap-4` (Label + `text-sm text-muted-foreground`, Switch) — uses Switches, not the board's picture cards, no Save button;
  members h2 `text-base font-semibold`; ui Table (Member/Desktop/Mobile/remove), native `<select>` with local const SELECT
  (`h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs ...`); add-member row `flex max-w-md items-end gap-2`.
Admin design page: apps/admin/src/routes/design/page.tsx
  `div.flex.flex-col.gap-6[data-slot=design-page]`; same h1/intro as customer design; cards `div.flex.flex-wrap.items-stretch.gap-5` >
  `article.flex.flex-[1_1_300px].flex-col.gap-3.5.rounded-xl.bg-card.p-4` (+ border as above); DesignPreview `h-30`; DesignSwatches; Badge / Badge secondary;
  footer `div.mt-auto.flex.justify-end` > Button outline; errors `p[role=alert] m-0 text-sm text-destructive`.
Admin plan pages: apps/admin/src/routes/plans/page.tsx
  list: `div.flex.flex-col.gap-6`, title `gap-1` + h1 `m-0 text-2xl font-bold`; bare ui Table (no card box) with `text-end` numbers,
  name link `font-medium text-primary hover:underline`, status Badge secondary|outline, empty row `text-center text-muted-foreground`.
  detail: back link `text-sm text-muted-foreground`; Table Feature | On plan (`w-24 text-end` Switch), cell `whitespace-normal`, label `font-medium` + help `block text-sm text-muted-foreground`.
Tenant plan tab (limits): apps/admin/src/views/tenants/plan.tsx
  `div.flex.flex-col.gap-8`; section `flex flex-col gap-3`; h2 `m-0 text-lg font-semibold`; Table (limit | default | plan | override | effective | actions);
  inline form `flex flex-wrap items-end gap-3`, field `flex flex-col gap-2` (Label + Input), submit Button outline.
Tenant usage: apps/admin/src/views/tenants/usage.tsx (own bar chart `data-slot="usage-chart"` + table).
Product pages (blocks): packages/runtime/src/render/PageView.tsx h1 `text-xl font-semibold`, article `flex flex-col gap-4`.
  List packages/blocks/src/blocks/list (ui Table, "load more" Button outline sm); Form .../form (`flex flex-col gap-4|6`, label `text-sm font-medium`,
  error `text-destructive text-xs`); Figure .../figure (value `font-semibold text-3xl`, no card of its own); Chart, Detail, Tabs (line style, `border-b-2 aria-selected:border-primary`).
Drawer: packages/runtime/src/render/DrawerHost.tsx Sheet side end `w-full overflow-y-auto sm:max-w-xl` (576 px vs board 480),
  SheetHeader + SheetTitle, body `flex flex-col gap-4 px-4 pb-4`; no SheetFooter, no header border, no description line.
Shell: packages/ui/src/layout/app-shell.tsx header `h-14 border-b px-4 gap-2`, main `flex-1 p-4` (16 px vs board 32); bottom nav stacked `text-xs`, `bg-sidebar-accent` when active.

## 12. No existing component (nothing found in packages/ui)
- Meter / progress bar (used against limit): none; no "progress"/"meter" component anywhere.
- Page header (title + description + actions): none; every page writes its own, sizes differ (text-xl semibold vs text-2xl bold; board 26px/700).
- Card-framed table with uppercase muted head and count/"Load more" footer: ui Table is unframed, head is foreground font-medium.
- Selectable choice card (radio card): written inline in the two design pages. Segmented control: inline in design.tsx (TabsList default is similar).
- Filter chips (pills): none. AI banner: none (only Badge signal). Stat/figure card: none (Card + Figure block content).
- Drawer footer row with border-t and end-aligned buttons; bordered drawer head: none ready-made.
- Person cell (avatar + name), phone row card for lists: no shared component found in packages/ui.
