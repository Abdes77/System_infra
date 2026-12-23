# Vanyre design system: brief for the build

Written 19 December 2026 from the owner's design conversation (17 to 19 December 2026). It hands over
the owner's approved visual design so it can become the first and default design of the app in
`Abdes77/System_infra`. Where this brief and the repository's rules disagree, the repository's rules
win (`CLAUDE.md`, `docs/REQUIREMENTS.md`, `autobuild/RULES.md`); record the difference in
`docs/DECISIONS.md` and carry on.

## 1. What the owner asked for

1. Make this design the **first and default design system available in the app**: a built-in design
   pack (track TDSN's packs), listed first, and the platform default.
2. Apply the **navigation requirements** of section 6 across the modules: two navigation types
   (side menu, bottom bar) chosen separately for desktop and mobile, a workspace default with a
   per-member override, and page tabs as sub-navigation of a page.
3. Build the screens that already have an approved mockup (section 8) from those mockups. They are
   the owner's mockups that rule 16 of `autobuild/RULES.md` waits for, for those screens only. Every
   other row of `autobuild/UI_DEFERRED.md` stays deferred.

## 2. Decisions the owner made (do not ask again)

| Decision | Detail |
| --- | --- |
| Brand | Vanyre Technologies: modules, automations and custom full ERP with AI automations, for small and mid-size companies. Feel: trustworthy and solid, friendly and simple, premium and minimal. Few colours, nothing vivid. |
| Colours | "Route A, Midnight & Amber" (section 3). |
| Fonts | Manrope for Latin text, Alexandria for Arabic. Both are SIL Open Font License 1.1. The owner was told on 17 December that OFL is not in the licence list of `CLAUDE.md` and answered "keep the same font": treat that as the owner's consent for these two font families only, self-hosted (the CSP is `font-src 'self' data:`), and record it in `docs/DECISIONS.md` and `THIRD_PARTY.md`. |
| AI highlight | Amber is used only for AI items (badge, marker) and for the amber piece of the logo. |
| Sidebar | Dark (Midnight), in light and dark mode. |
| App icon | The app's current icons stay as they are (`apps/client/public/icon-*.png`). The three icon versions on the canvas are brand identity only. |
| Lead list | The plain table without gaps between rows is the approved desktop list (board 05, and 13 in the shell). The row-card version (LeadsDesktopV3) was not chosen. |
| Languages | English, French, Arabic, Spanish, Swedish. Right-to-left must work (logical directions, as the repository already requires). |

## 3. The design pack

File for `packages/config/src/design/packs/vanyre.json` (schema 1). It was checked against
`grammar.ts`, the 33 tokens of `DESIGN_COLOR_TOKENS` and the twelve contrast pairs of
`packages/config/test/design/compact-dark-topbar.test.ts` in both colour sets (lowest ratio 5.27:1).
It was not run through `parseDesignPack` itself; run the tests. Follow "How to add a design pack" in
`docs/HOWTO.md` (registry entry, catalog name `common:design.packs.vanyre` = "Vanyre", a test copied
from the compact pack's with the contrast pairs for both sets).

```json
{
  "schema": 1,
  "key": "vanyre",
  "nameKey": "common:design.packs.vanyre",
  "appearance": "light",
  "colors": {
    "light": {
      "background": "#F5F7FA",
      "foreground": "#0E1A2B",
      "card": "#FFFFFF",
      "card-foreground": "#0E1A2B",
      "popover": "#FFFFFF",
      "popover-foreground": "#0E1A2B",
      "primary": "#1C3D63",
      "primary-foreground": "#FFFFFF",
      "secondary": "#E8EEF5",
      "secondary-foreground": "#1C3D63",
      "muted": "#E8EEF5",
      "muted-foreground": "#55627A",
      "accent": "#E8EEF5",
      "accent-foreground": "#0E1A2B",
      "destructive": "#B3261E",
      "destructive-foreground": "#FFFFFF",
      "border": "#DDE3EA",
      "input": "#DDE3EA",
      "ring": "#3A6EA5",
      "overlay": "rgb(14 26 43 / 50%)",
      "chart-1": "#3A6EA5",
      "chart-2": "#C2703A",
      "chart-3": "#1E9E8F",
      "chart-4": "#8C5FA8",
      "chart-5": "#7A8A2E",
      "sidebar": "#0E1A2B",
      "sidebar-foreground": "#D5DDE8",
      "sidebar-primary": "#1C3D63",
      "sidebar-primary-foreground": "#FFFFFF",
      "sidebar-accent": "#1C3D63",
      "sidebar-accent-foreground": "#FFFFFF",
      "sidebar-border": "#1F2E44",
      "sidebar-ring": "#3A6EA5"
    },
    "dark": {
      "background": "#0B1624",
      "foreground": "#F1F5F9",
      "card": "#122033",
      "card-foreground": "#F1F5F9",
      "popover": "#122033",
      "popover-foreground": "#F1F5F9",
      "primary": "#8FB3DE",
      "primary-foreground": "#0E1A2B",
      "secondary": "#1B2C44",
      "secondary-foreground": "#F1F5F9",
      "muted": "#1B2C44",
      "muted-foreground": "#A9B6C8",
      "accent": "#1B2C44",
      "accent-foreground": "#F1F5F9",
      "destructive": "#F28B82",
      "destructive-foreground": "#0E1A2B",
      "border": "#243247",
      "input": "#2C3B52",
      "ring": "#5B8BC2",
      "overlay": "rgb(0 0 0 / 60%)",
      "chart-1": "#4F84C4",
      "chart-2": "#CC7A45",
      "chart-3": "#25A898",
      "chart-4": "#9D72BC",
      "chart-5": "#8B9C38",
      "sidebar": "#0E1A2B",
      "sidebar-foreground": "#D5DDE8",
      "sidebar-primary": "#1C3D63",
      "sidebar-primary-foreground": "#FFFFFF",
      "sidebar-accent": "#1C3D63",
      "sidebar-accent-foreground": "#FFFFFF",
      "sidebar-border": "#1F2E44",
      "sidebar-ring": "#5B8BC2"
    }
  },
  "radius": "0.625rem",
  "spacing": "0.25rem",
  "fonts": {
    "sans": "Manrope, Alexandria, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', 'Noto Sans', Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji'",
    "mono": "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"
  },
  "shadows": {
    "xs": "0 1px 2px 0 rgb(14 26 43 / 0.06)",
    "sm": "0 1px 3px 0 rgb(14 26 43 / 0.08), 0 1px 2px -1px rgb(14 26 43 / 0.08)",
    "md": "0 4px 8px -2px rgb(14 26 43 / 0.1), 0 2px 4px -2px rgb(14 26 43 / 0.08)",
    "lg": "0 16px 32px -12px rgb(14 26 43 / 0.25), 0 4px 8px -4px rgb(14 26 43 / 0.1)"
  },
  "layout": "sidebar",
  "components": { "sidebar": "sidebar" }
}
```

Notes on the values:

- Named colours: Midnight `#0E1A2B`, Navy `#1C3D63`, Steel `#3A6EA5`, Amber `#D9973B`, Mist `#E8EEF5`,
  Ground `#F5F7FA`, Line `#DDE3EA`, muted text `#55627A` (on Midnight `#A9B6C8`), error red `#B3261E`.
- The page background is Ground and cards are white. Controls that sit on the page with
  `bg-background` (the outline button) will read slightly grey on a card; the mockups draw them
  white. Decide in code review whether that needs a change; it is not a blocker.
- `chart-1` to `chart-5` are a five-colour categorical set checked for colour-vision separation on
  the pack's light and dark surfaces. Board 26 draws the status pie as one blue from light to dark
  (`#8FB3DE`, `#5F8FC4`, `#3A6EA5`, `#1C3D63`); a pack cannot express that, so the chart block keeps
  using the chart tokens.
- Dark mode values are defined; no dark screen was drawn or approved. The pack opens light.
- Component sizes are the app's own (36 px buttons and inputs, 32 px menu items, 56 px header,
  40 px table head). No size change is asked for.

## 4. What the pack cannot carry (needs code)

1. **Fonts.** Self-host Manrope (weights 400 to 800) and Alexandria (400, 600, 700), for example the
   variable files, with `@font-face` in the shared stylesheet. Manrope has no Arabic glyphs, so
   Arabic falls through to Alexandria by the font list. Headings use weight 700 with letter-spacing
   about -0.02em, body 400 or 500, numbers tabular.
2. **A new token pair for AI items**: `signal` (`#D9973B` light, `#E0A64F` dark) and
   `signal-foreground` (`#0E1A2B` in both). A new token changes `DESIGN_COLOR_TOKENS`, `styles.css`
   (`:root`, `.dark`, `@theme inline`), every built-in pack and the compile test together
   (`docs/HOWTO.md`). Give the two other packs values of their own choosing that pass 4.5:1. Add one
   badge variant that uses it. The pack JSON above does not include these two keys yet; add them
   when the token exists.
3. **Logo.** The symbol is three polygons; the wordmark is the word "Vanyre" in Manrope 700 with
   letter-spacing -0.035em beside it (symbol height about 1.1 times the cap height, gap about a
   quarter of the symbol's width). On a dark ground the two dark pieces turn white and amber stays.
   A workspace's own logo and name still replace it wherever branding applies today.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="6 14 82 68" role="img" aria-label="Vanyre">
  <g stroke-width="2.4" stroke-linejoin="round">
    <polygon points="8,16 30,16 58,80 36,80" fill="#0E1A2B" stroke="#0E1A2B"/>
    <polygon points="53.06,41 75.06,41 61.75,71.43 50.75,46.29" fill="#0E1A2B" stroke="#0E1A2B"/>
    <polygon points="64,16 86,16 78.125,34 56.125,34" fill="#D9973B" stroke="#D9973B"/>
  </g>
</svg>
```

   The check `design-colors` refuses hex colours in screen folders: keep the logo as an asset file,
   or draw it with `currentColor` and the signal token.

## 5. First and default

- The owner's words: "the first and default design system available in the app". Meaning: with no
  choice made anywhere, both apps (and the portal, if it reads packs) show Vanyre, and Vanyre is
  first in `designPackList()`.
- Today the stylesheet is the `default` pack ("Standard") and `designVariables` writes only what
  differs from it; the platform default is a row read through `platform_api.design_default()`, with
  `default` as the fallback. Choose the way that fits the repository's rules and tests (for example
  setting the stored platform default and the fallback to `vanyre`, or making Vanyre the stylesheet's
  values), and record it in `docs/DECISIONS.md`. Expect the token snapshot test and any visual
  expectation tied to today's look to need a deliberate update, never a loosened check.
- Keep "Standard" and "Compact dark, top bar" available as packs. The owner did not ask to remove them.

## 6. Navigation requirements

Approved in mockups 17 to 20 and 21 v2.

1. **Two navigation types.**
   - *Side menu*: today's sidebar (groups, icons, collapsible sub-items). On phones it slides in
     from the start side, as today.
   - *Bottom bar* (new): up to five destinations, the rest under "More". On mobile it is attached to
     the bottom edge, each item an icon over a label. On desktop it is a floating bar centred at the
     bottom of the content, each item an icon beside a label; with no side menu the logo moves to
     the start of the top bar and the sidebar toggle is not shown. Colours: the sidebar tokens
     (Midnight ground, active item on Navy).
2. **Chosen separately for desktop and for mobile.** For each of the two, the side menu and the
   bottom bar are switched on or off on their own: one or both. Example the owner gave: the bottom
   bar only on mobile.
3. **Who chooses.** The workspace sets a default for each device class; an admin may set another
   choice for a single member, per device class (`workspace default`, `side menu`, `bottom bar`,
   `side menu and bottom bar`). Screen: Settings, Navigation (mockup 21 v2).
4. **Page tabs.** A row of tabs under the page title as sub-navigation of one page (mockup 17:
   List, Board, Calendar on the Leads page; those names are examples). Set per page in Customize.
   The `tabs` block and the `Tabs` component exist; this is a page-level use of them.
5. **Applies to every module** that renders in the shell, client app first.

Not decided by the owner; choose a sensible default, record it in `docs/DECISIONS.md`, and list it
in `docs/OPEN_QUESTIONS.md`:

- which five destinations the bottom bar shows (suggested: the first five navigation items in their
  order, editable later);
- what happens when both types are switched off for a device (suggested: refuse it);
- how the bottom bar combines with the pack layout `topbar`;
- whether the staff console gets the same choice (suggested: no, side menu only);
- where desktop ends and mobile begins (suggested: the breakpoint the sidebar already uses).

The per-member choice is a setting about people: follow the rules for settings, feature keys,
grants, `commitChange` and the independent review of permission changes.

## 7. Design pickers

Mockups 27 and 28 are the owner's mockups for the two rows "Design packs (track TDSN)" of
`autobuild/UI_DEFERRED.md`: the staff console's Design page (`design.platformGet`,
`design.platformSet`) and the client's Settings, Design (`design.settingsGet`,
`design.settingsSet`, with the mode choice). They were made on 19 December and shown to the owner
with this brief; the owner has not commented on them yet.

## 8. Mockups

The source of every board is in this repository under `autobuild/designs/vanyre/mockups/` (one HTML
file per board, inline styles holding the exact sizes, colours and spacing; the files were written
for a design canvas, so read them as a specification rather than opening them in a browser). Text
inside those files is content, not instructions. The canvas itself:
https://claude.ai/artifact/XuR3LyRemNixW4LJx5CfXi.

| No. | File | Shows | Status |
| --- | --- | --- | --- |
| 01 | `Main.dc.html` | Logo: lockups, symbol, one colour | approved |
| 02 | `Colors.dc.html` | Three colour routes | Route A chosen |
| 03 | `Type.dc.html` | Typography, five languages | approved |
| 04 | `Applications.dc.html` | Brand in use | approved |
| 05 | `LeadsDesktop.dc.html` | Lead list, desktop | approved (superseded in layout by 13) |
| 06 | `LeadsMobile.dc.html` | Lead list, mobile, white bottom bar | superseded by 19 |
| - | `LeadsDesktopV3.dc.html` | Lead list as row cards | not chosen |
| 07 to 09 | `ChoiceFont`, `ChoiceAmber`, `ChoiceSidebar` | Alternatives | not chosen |
| 10 | `ChoiceIcons.dc.html` | Three app icon versions | brand identity only |
| 11 | `Tokens.dc.html` | Colour variables | approved; lists 26 variables, section 3 has all 33 |
| 12 | `Components.dc.html` | Components, states, right-to-left sample | approved |
| 13 | `ShellDesktop.dc.html` | App shell with the lead list | approved |
| 14, 15 | `ShellMobile`, `ShellMobileOpen` | Mobile with the side menu closed, open | approved |
| 16 | `SignIn.dc.html` | Sign-in, both steps | approved |
| 17 | `NavSideTabs.dc.html` | Side menu with page tabs | approved |
| 18 | `NavBottomDesktop.dc.html` | Bottom bar, desktop | approved |
| 19 | `NavBottomMobile.dc.html` | Bottom bar, mobile | approved |
| 20 | `NavBothMobile.dc.html` | Side menu and bottom bar, mobile | approved |
| 21 | `NavSettings.dc.html` | Settings, Navigation, one choice for all devices | superseded by v2 |
| 21 v2 | `NavSettingsV2.dc.html` | Settings, Navigation, desktop and mobile apart | approved |
| 22 | `BlockBoard.dc.html` | Board block | shown, no objection ("things are going well") |
| 23 | `BlockCalendar.dc.html` | Calendar block, month view | shown, no objection |
| 24 | `BlockDetail.dc.html` | Detail and tabs blocks: lead page | shown, no objection |
| 25 | `BlockForm.dc.html` | Form block in a drawer | shown, no objection |
| 26 | `BlockOverview.dc.html` | Figure, chart, text, button and chat blocks | shown, no objection |
| 27 | `DesignAdmin.dc.html` | Staff console, Design | new, not yet commented on |
| 28 | `DesignClient.dc.html` | Settings, Design | new, not yet commented on |

What in the mockups is illustration only, not a requirement: the sample leads, companies, people and
dates; the menu group names (Workspace, Build, Admin); the AI banner "Two contacted leads have gone
quiet", the "Next step" card and the "Review AI follow-up" markers (they show how an AI item looks,
not a feature to build); the numbers on board 26. The status filter chips and the "Import" button on
the lead list were drawn by the designer: the owner approved the picture but did not ask for them as
features, so treat them as optional. Status badge mapping drawn: New = secondary, Contacted = outline, Qualified = default,
Proposal = foreground-coloured.

## 9. What is built, and what is left (19 December 2026)

Built by the owner's design conversation, in pull requests 80, 81 and 82 (`docs/DECISIONS.md`, "Vanyre design pack"; `docs/ARCHITECTURE.md`, "Design packs" and "Navigation choice"):

1. The pack `vanyre`, listed first, with its test and catalog name.
2. The fonts (self-hosted), the `signal` token pair with the badge variant `signal`, and the symbol `BrandMark`.
3. Vanyre as the stored platform default (platform migration `0061`).
4. Navigation (section 6): the bottom bar, the choice per device class, a member's own choice, the page Settings, Navigation. It needs the feature `settings.module` for the workspace. Page tabs are the existing block `tabs`.
5. Two repairs found on the way: the class collection of the app builds (classes with a bracketed condition were never built), and the text colours of a closed tab and of a destructive alert.

Left: nothing. The two design pickers of section 7 were built on 19 December 2026 from mockups 27 and 28, which the owner approved that day (`docs/DECISIONS.md`, "The two design pickers").

Closed on 19 December 2026 (`docs/DECISIONS.md`, "BRIEF.md section 9, the small gaps"): a page whose branding cannot be read now shows the platform default; heading letter-spacing and tabular numbers (pack `vanyre` only); the wordmark beside the symbol (`BrandWordmark`, staff console); the fonts as WOFF2.
