# TUI01, part A: the design every step builds on

The contracts between the steps, the rules they share and how to run things. Requirements: `autobuild/SPEC.md`,
section A. Where a mock-up differs from the spec, the spec wins. No migration, no online step, no new feature key
and no change to a frozen contract file is planned; a step that cannot do without one reports it under "Deviations"
with the clause (`docs/HOWTO.md`, "How to change a frozen contract").

## 1. What stands in main and is kept

- `AppShell` (`packages/ui/src/layout/app-shell.tsx`): side menu, bottom bar (at most five, the rest under "More"),
  chosen apart for desktop and phone; `RuntimeShell` and `toNavItems` (`packages/runtime/src/nav/`).
- The workspace default and the choice an admin sets for one member (`shell.navigation.*`, `me.navigation`,
  `/settings/navigation`). That is what "the member's own choice" means in BRIEF.md 6.3; it is complete.
- Page tabs are the block `tabs`. The company's own menu is the `nav_item`s of its app, filtered by the server
  (`config.resolved`). `me.get` is polled, and `device.open` answers the same `buildMe`.
- `registry` stays one exported constant of `apps/client/src/views/shell.tsx`, created once: the staff workspace (TUI19) adds a block to it.
  No step of part A changes `apps/client/src/main.tsx`.

## 2. The registry (server, built by S01)

`packages/server/src/shell/registry.ts`: `registerShellEntries(...entries)` and `shellEntries()`. **There is no list of
modules and no index file.** A module calls `registerShellEntries` in its own handler file
(`packages/server/src/procedures/<module>.ts`), which `procedures/index.ts` imports already, so the entries are there once
the API is loaded: static imports only, nothing generated, no file two modules edit. (`packages/server` has no `sideEffects`
mark and the hosted function is bundled with `ignoreAnnotations`, so the calls stay in the bundle.) Two entries with one key
are refused when the module loads.

```ts
export type ShellRight =
  | GrantKey | readonly GrantKey[]                                  // a list means any of them
  | { type: string; action: 'read' | 'create' | 'update' | 'delete' }  // a record type by key, from ctx.policy
  | 'billingUser';                                                  // runtime.billingUserId, not a support session
export interface ShellEntry {
  key: string;
  place: 'menu' | 'user' | 'settings';
  labelKey: string;                              // a catalog key, 'connectors:menu'
  opens: { route: string } | { page: string };   // page: the key of a page of the company's app (place 'menu')
  feature: FeatureKey | readonly FeatureKey[];   // a list means any one of them is enough (S03)
  right?: ShellRight;                            // absent: every member
  order: number;                                 // equal numbers: by key
  icon?: NavIconName;                            // section 4
  group?: 'main' | 'admin';                      // place 'menu' only; default 'main'
  number?: { textKey: string; count(ctx: TenantContext, known: KnownCounts): number | Promise<number> };
  soldApart?: { aboutKey: string };              // locked while the workspace lacks `feature` (S02)
}
export interface KnownCounts { inboxUnread?: number; approvalsOpen?: number }  // what buildMe read anyway
```

An entry with `opens.page` is drawn by the company's own `nav_item`; the registry adds only its number and its lock.
**A list of features** (built by S03). The module is on when one of them is in `ctx.features`. It lacks the module, and can be locked, only
when none is. The rules of the lock then read "one of them" wherever they say "the feature": a public plan offers it when it contains one
of them; the plan in force has it when it contains one of them, so nothing is sold twice; the reason is `trial` when the trial leaves out one
that the plan in force contains. A key the trial leaves out but the plan does not contain is no reason. A module
sold apart with a list needs a text (`aboutKey`) that is true with any one of them. An empty list is refused when it is registered.

A record-type right whose type is not in the company's app: an open entry is not answered; a locked one is answered to
holders of `customize` only.

## 3. The answer (`me.shell`, optional and additive in `meSchema`)

```ts
shell?: {
  user: Entry[]; settings: Entry[]; menu: Entry[];    // in order; menu: entries with a route, and locked ones
  numbers: { key: string; pageId?: string; count: number /* 1..100 */; textKey: string }[];
  ask: boolean;                                       // the Ask button is there
}
Entry = { key; labelKey; to: string; icon?; group?: 'main' | 'admin'; locked?: 'plan' | 'trial'; pageId? }
```

- Built by `shellOf(ctx, known, entries = shellEntries())` in `packages/server/src/shell/answer.ts`, called by `buildMe`.
  Absent while the workspace is locked for non-payment.
- An entry is answered only when its feature is in `ctx.features` and its right is held by `ctx.grants` (published, never a
  preview's) or `ctx.policy`. The billing user sees every lock, because he can buy; for others the right comes first: who could
  not use a module does not see it locked.
- The entry with the route `/settings` is dropped while `settings` is empty.
- A locked entry has `to: '/module/<key>'`, never a number, and nothing that names or counts records. `pageId` is there only
  on a locked entry whose module opens a page of this company's app that the member's roles include.
- A count that fails is left out and logged; it never keeps `me.get` from answering. 0 is left out.
- The client draws this and `config.navigation` and computes no right. Every page and procedure checks again.
- `me` without `shell` (an older copy on the device) means "not known yet", never "no right".

## 4. The menu on the client (S03)

`menuOf(navigation, shell, { lang, t, activePageId, pathname, own? }): NavGroup[]` in `packages/runtime/src/nav/menu.ts`
is the only place where the menu is put together:

1. group `main`, no label: the company's own items in their order, then module entries by `order`, open ones before locked ones;
2. group `admin`, label "Administration": entries with `group: 'admin'` (Settings).
3. **A locked entry with `pageId`** takes the place of every company item with that page, nested ones too: the company's label,
   the lock, the address `/module/<key>`. It is then not added a second time.
4. **One "Settings", not two.** A top-level company item whose label equals an admin entry's label, in the current language or in
   English, becomes one branch with it in the admin group: first "All settings" (the entry), then the company's children (its own page
   first when it has one). This holds for every workspace, whatever template version it is on, and names no template key.
5. `own?: { order: string[]; hidden: string[] }` is `PersonalOrder` of part 47 for the container `root` (ids of company items, keys of
   entries); deeper containers are arranged by part 47 before `menuOf` sees them. Its placing rule: take from `order` what
   is there, in that order; an item that is not in `order` goes behind its nearest predecessor of the company's order that is placed, or first;
   then leave out `hidden`. It can only arrange or hide what the answer holds. Nothing passes it yet.

Icons: the names (lucide's, kebab case, as `nav_item.icon` stores them) are `NAV_ICON_NAMES` and `NavIconName` in
`packages/config/src/nav-icons.ts`, so server and screens share one type. The pictures are `NAV_ICONS: Record<NavIconName, …>`
in `packages/ui/src/layout/nav-icons.ts` (`lucide-react` belongs to `@erp/ui` only), each imported by name. `@erp/ui` may not import `@erp/config`,
so `navIcon(name)` of `@erp/runtime` applies the type and is what everybody asks. All 81 names have their picture (8.8 kB of the first load together); none is taken away. An unknown name has no icon. The icon of a company item (`nav_item.icon`) and of an entry are drawn the same way.

**Reachable on a phone.** In the bottom bar and in "More" a phone shows the entries inside a group as a list under the group's name,
every level open, never as a menu flying out at the side. Nothing of the menu is out of reach there.

**Labels from any namespace.** A label key may name a catalog namespace the app does not load at its start (`money:entities.menu`).
`useShellTexts(shell)` in `packages/runtime/src/nav/texts.ts` answers `{ t, ready(entry) }`: it loads the namespaces the answer names that
are missing, and an entry is drawn once its text is there, never as a bare key. The catalog is one file per language that holds every
namespace; `@erp/i18n` keeps the file it read, so this costs no request more, and nothing is added to the first load. All places that draw
entries (menu, user menu, Settings, module page) use this hook.

`NavItem` of `@erp/ui` gains `badge?: { count: number; text: string }` and `locked?: { text: string }`.

## 5. Where a user lands (S06)

`landingPageOf(config, { own?, locked? })` in `packages/runtime/src/nav/landing.ts`, only among the pages that open
(`openablePages`) and are not locked (`locked`: the `pageId`s of locked entries): the member's own page (`own`; nothing passes it),
`config.homePageId` (the role's app), the page with the key `today`, the first page of the menu, none. `configuration.md` 5.9 and
the resolver stay as they are.

## 6. The head of a page and its buttons (S05)

`PageHeader` of `@erp/ui`: the title, and at the end of the title row the page's buttons. `PageView` draws it for every
page of the company's app; a page with an address of its own may use it too. A block or page fills the buttons without knowing the shell:

- `MainAction`, the one main button: on a desktop at the end of the title row, on a phone in the bar above the bottom bar.
- `PageAction`, a further button ("Download PDF"): in the title row before the main one, on a phone in the row under the title.

Where there is no `PageHeader` (a drawer, a window, the builder's preview) both stay where they are written.

The head of a record page (the record's label as title, breadcrumb, status) is part B; it goes into the same `PageHeader`.

## 7. Working rules for every step

- `pg_ctlcluster 16 main start` first; tests need the database.
- **The narrow command first, the full one after.** While you work, run only the tests of your files.
- Commands that do not depend on each other and share no database, port or server run **at the same time in one tool call**: for
  example `pnpm typecheck`, `pnpm lint` and the tests of `packages/ui` or `apps/client`. At most three such at once (4 cores, 15 GB).
  Never two database test runs at once, never two of `test:e2e`, `test:a11y`, `test:pwa`, `test:perf`, `test:pictures`, `bundle:report`,
  `kpi:*`, `dev:stack` at once, and nothing beside a full `pnpm verify`.
- One full `pnpm verify` at the end, in the background. When it ended with exit code 0, write the line `Verify: exit 0`, alone, into
  your report. **A reviewer who changed a file does the same** and writes the line into the review report; one who changed nothing
  begins his report with `No changes needed.` The gate reads both.
- Browser time: part A may add about 60 s in all to the browser suite (it takes about 2,100 s of its 2,400 s). Extend a flow that
  exists before you add a test, prove states by component tests, and write into the report the seconds of each spec you changed, before
  and after.
- Text goes into `packages/i18n/locales/en.json` in the namespace of its subject, then `pnpm i18n:test-language`. Logical directions
  only. Colours from tokens. New exports carry a doc comment like their neighbours.
- A test that asserts the old behaviour is changed to assert the new one just as strictly, in the same place. Never removed or
  loosened. Keep test titles unless they state the old behaviour; list each changed title in the report as `file`, `from`, `to`.
- Each choice you make that this file or the brief leaves open is one line at the end of `docs/DECISIONS.md`, beginning with the step id.
