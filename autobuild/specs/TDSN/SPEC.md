# Spec of track TDSN: a switchable design system

A track of priority 1, part 0 (11 December 2026, owner: "Build it now", relayed by the owner's
conversation). It needs no other track. Step ids `TDSNS01`…; requirement ids `QDSN.<n>`.
It is the foundation through which the owner's mockups are applied later. Allowed under the no-new-UI
rule: no new screens and no restyling of the current look; the current look becomes design pack
`default`.

## Goal

Choosing a design changes the whole of both apps (client and admin) at once, live, without rewriting
modules and without a page reload.

## Requirements

- **QDSN.1 Design packs are data.** A pack is JSON validated by a versioned schema (no code from
  data, no `eval`, no dynamic import from data): tokens for colours (light and dark), fonts, radius,
  spacing/density, shadows; the shell layout variant (`sidebar` | `topbar`); optional component
  variants from a closed list. Packs live in a registry; built-in packs are files in the repository.
  The schema refuses unknown keys, bad colour values, missing required tokens and unknown variants.
- **QDSN.2 Components read tokens only.** Build on `packages/ui/src/theme/theme-provider.tsx` and the
  CSS variables of `styles.css`. Audit `packages/ui`, `packages/blocks` and `apps/*` for hard-coded
  colours and sizes (about six hex literals in `.tsx`, plus Tailwind colour classes) and move them to
  tokens. A new check (`tools/checks`, with selftest fixtures) refuses new hard-coded colours in
  those folders (hex, rgb/hsl literals, Tailwind palette colour classes), with a narrow, listed
  exception mechanism.
- **QDSN.3 Selection.** A platform default chosen by staff (staff setting, staff packages only, staff
  permission), and a per-tenant choice when a new feature key allows it (`design.packs`, starts
  off). The existing `builder.theme` colours keep working on top of the pack. API procedures name
  feature keys and check permissions; pack names are catalog text (language maps); logical
  directions only. Changes go through `commitChange` (audit row and outbox).
- **QDSN.4 Live switch.** The chosen pack applies through CSS variables and a `data-design` attribute
  on the root, and the shell variant through the shell component's props; switching does not
  reload and does not remount the app (the shell and the content keep their state).
- **QDSN.5 Packs shipped.** `default`, identical to today (proven by the existing e2e and visual
  expectations unchanged, and a token snapshot test equal to today's computed values), and one
  second pack proving switching (for example `compact-dark-topbar`: compact density, dark colours,
  topbar layout). No new screens: the picker screen goes to `autobuild/UI_DEFERRED.md` (API only now).
- **QDSN.6 Tests.** Unit and component tests: tokens applied from a pack; switching without remount
  (same component instance, state kept); the schema refuses bad packs; the check catches hard-coded
  colours (selftest fixtures); tenant choice refused without the feature key; staff-only setting
  refused for non-staff. NO new browser tests (the browser suite is at 96 % of its cap); the
  existing `pnpm test:e2e` stays green and unchanged.
- **QDSN.7 Review.** An independent Opus-high review of the settings, permission and feature-key part
  (QDSN.3) only.

## KPIs

| KPI | Target | Command |
| --- | --- | --- |
| `default` pack equals today's look | token snapshot equal; existing e2e unchanged and green | tests, `pnpm test:e2e` |
| Switch without reload or remount | proven by test | the new tests |
| K6 (navigation p95, shell size) | not worse than main (shell size within its limit) | the K6 suite |
| `pnpm verify` | exit 0 | the command |

## Step outline (about 12 steps)

1. `TDSNS01` (opus, high): pack schema (versioned), registry, built-in pack loading; schema tests.
2. `TDSNS02` (opus, high): `default` pack extracted from today's `styles.css` and theme provider; token snapshot test.
3. `TDSNS03` (opus, high): theme provider applies a pack (CSS variables, `data-design`), live switch without remount; tests.
4. `TDSNS04` (opus, high): shell layout variants (`sidebar` | `topbar`) through props, no remount; tests.
5. `TDSNS05` (opus, medium): audit and move hard-coded colours/sizes in `packages/ui` to tokens.
6. `TDSNS06` (opus, medium): same for `packages/blocks` and `apps/*`.
7. `TDSNS07` (opus, medium): the check refusing hard-coded colours, selftest fixtures, wired into `pnpm check`.
8. `TDSNS08` (opus, high): API: staff platform default, tenant choice behind `design.packs`, `builder.theme` on top; permissions, catalog text, commitChange; tests.
9. `TDSNS09` (opus, high): independent review of TDSNS08 (settings, permission, feature key).
10. `TDSNS10` (opus, medium): second pack `compact-dark-topbar`; switching proven in component tests.
11. `TDSNS11` (sonnet, medium): UI_DEFERRED rows (picker screen), docs (how to add a pack, ARCHITECTURE, HOWTO).
12. `TDSNS12` (sonnet, medium): acceptance (verify, e2e unchanged, K6, K1 for the new procedures).

## Added on resume (12 December 2026, owner's conversation)

- **QDSN.8** The two loading texts TNAV2 left (no auth change allowed there): the `/` home redirect and the `/p/` custom-page blocks show a loading text while their data loads. Keep the previous content (route loader after the unchanged `beforeLoad`, or the pending component after the router's delay) so neither flashes a loading text; no change to sign-in redirects, guards or contracts; component tests in TNAV2's style, no new browser tests.
