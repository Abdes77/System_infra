STATUS: DONE

# TUP3S01 Placing: own pages behind the role's menu

Built: `packages/runtime/src/personal/pages.ts` (`OwnPageEntry`, `ownPageHref`, `ownPageIdOf`, `withOwnPages`), one export line in `packages/runtime/src/index.ts`, the prop `ownPages` of `RuntimeShell`. Nobody passes the prop yet (TUP3S05 does). Tests: 17 `own pages` cases in `packages/runtime/test/personal/pages.test.ts`, 4 in `packages/runtime/test/nav/shell.test.tsx`.

## Done when

Named tests: `pnpm test packages/runtime/test/personal/pages.test.ts packages/runtime/test/nav/menu.test.ts packages/runtime/test/nav/shell.test.tsx` -> `Test Files 3 passed (3)`, `Tests 45 passed (45)`; 21 cases start with `own pages`.

Typecheck: `node tools/verify.mjs --only typecheck` -> exit 0, `63 successful, 63 total`, `verify: ok in 131.0 s`.
Lint: `node tools/verify.mjs --only lint` -> exit 0, `verify: ok in 35.9 s` (the warnings and infos it prints do not fail it).
Check: `node tools/verify.mjs --only check` -> exit 0, `check ok: ...`, `selftest ok: 292 fixtures of 49 checks`, `verify: ok in 160.3 s`.

Planted faults, each turned a named test red and was taken back: pages in front of the modules (11 failed), sort by title (4), a new array for no pages (2), `active` by `startsWith` (2), `openInApp` without the own addresses (1).

Diff of the shell, `git diff packages/runtime/src/nav/RuntimeShell.tsx`:

```diff
diff --git a/packages/runtime/src/nav/RuntimeShell.tsx b/packages/runtime/src/nav/RuntimeShell.tsx
index 641d80f569..2bc5619c49 100644
--- a/packages/runtime/src/nav/RuntimeShell.tsx
+++ b/packages/runtime/src/nav/RuntimeShell.tsx
@@ -8,6 +8,7 @@ import { useTranslation } from '@erp/i18n';
 import { AppShell, type AppShellProps, inAppHref } from '@erp/ui';
 import { useQueryClient } from '@tanstack/react-query';
 import type { MouseEvent, SyntheticEvent } from 'react';
+import { type OwnPageEntry, ownPageIdOf, withOwnPages } from '../personal/pages.ts';
 import { useRuntime } from '../render/context.tsx';
 import { pageIdOf } from '../render/location.ts';
 import { menuOf } from './menu.ts';
@@ -19,6 +20,8 @@ export type RuntimeShellProps = Omit<AppShellProps, 'nav' | 'onNavigate' | 'wait
   shell?: MeShell;
   /** The label of the sidebar group of the navigation (already translated). */
   navLabel?: string;
+  /** The user's own pages, put behind the menu (`withOwnPages`). */
+  ownPages?: readonly OwnPageEntry[];
 };
 
 const isPagePath = (path: string) => path.startsWith('/p/');
@@ -37,7 +40,7 @@ function pageLinkOf(event: SyntheticEvent<HTMLElement>): string | null {
   return href?.startsWith('/p/') ? href : null;
 }
 
-export function RuntimeShell({ shell, navLabel, lang, ...props }: RuntimeShellProps) {
+export function RuntimeShell({ shell, navLabel, ownPages, lang, ...props }: RuntimeShellProps) {
   const rt = useRuntime('RuntimeShell');
   const queryClient = useQueryClient();
   const { i18n } = useTranslation();
@@ -45,7 +48,9 @@ export function RuntimeShell({ shell, navLabel, lang, ...props }: RuntimeShellPr
   const { t, ready } = useShellTexts(shell);
   // The menu's own handler: a page or an entry of the menu opens in the app; any other path the
   // browser loads, as the plain link would have.
+  const isOwn = (path: string) => ownPages?.some(({ id }) => id === ownPageIdOf(path));
   const openInApp = (path: string) => {
+    if (isOwn(path)) return rt.navigate(path);
     if (isPagePath(path) || shell?.menu.some(({ to }) => to === path)) rt.navigate(path);
     else window.location.assign(path);
   };
@@ -76,7 +81,7 @@ export function RuntimeShell({ shell, navLabel, lang, ...props }: RuntimeShellPr
       <AppShell
         {...props}
         lang={language}
-        nav={nav}
+        nav={withOwnPages(nav, ownPages, pathname)}
         waitingLabel={t('shell:navigation.waiting')}
         onNavigate={openInApp}
       />
```

Rule 14: nothing searched outside the repository, this is product-specific menu glue; reused `NavGroup`/`NavItem` of `@erp/ui` and the pattern of `pageIdOf`; `applyPersonalNav` and any earlier own-page placing were looked for in `packages/*/src` and are not there; no package added, no code copied.
Verify: shared run of TUP3S02, not run yet

Deviations: none from the interfaces. `applyPersonalNav` is not in this branch, so nothing is joined here; TUP1, landing second, joins the two. One line added to `docs/DECISIONS.md` (a page whose id is the key of an entry inside a branch is left out too).

Skipped: none.
