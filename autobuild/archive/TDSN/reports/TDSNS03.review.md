# TDSNS03 review

No changes needed.

What was checked:

- **Correctness.** `packages/ui/src/theme/theme-provider.tsx`: the design effect sets `data-design`. In dark mode it adds the class `dark` and `style.colorScheme = 'dark'`. It writes `{ ...design.variables, ...themeVariables(colors) }`, so the branding wins. Its cleanup removes exactly what it set: the variables, `color-scheme` (only when dark), the class (only when this effect added it) and the attribute. Switches traced: dark to dark, dark to light, branding removed while a pack keeps `--primary`, and StrictMode double effects. Each one leaves the root right. `dir`/`lang` are split into their own effect and still behave as before. The memo uses scalar fields plus the identity of `variables`, so an equal design gives the same context value. The tree under the provider has the same shape for every design, so nothing remounts.
- **Shape.** `packages/ui/src/theme/design.ts` matches `AppliedDesign`, `DesignMode`, `DesignLayout` and `DesignSidebarVariant` of `packages/config/src/design/types.ts` exactly. `DEFAULT_APPLIED_DESIGN` is the brief's value. It is exported from `packages/ui/src/index.ts`, and `@erp/config` is not imported.
- **Security.** Variable names and values come from `appliedDesign()` (`packages/config/src/design/apply.ts`). That function produces only `--*` names, and their values are checked by the pack schema. No code is run, and no tenant boundary is touched.
- **Tests.** `packages/ui/test/theme-design.test.tsx` covers every "Done when" item with real assertions:
  - no design: `data-design="default"` and only the branding in the inline style;
  - the pack's variables are set; dark mode adds the class and `colorScheme`;
  - the branding wins over the pack;
  - A to B to default clears A's and B's variables, the class and `colorScheme`;
  - the counter keeps the same node and the value 3 after each switch;
  - unmount clears everything.
  Nothing is mocked away. `packages/ui/test/app-shell.test.tsx` is unchanged.
- **Brief compliance.** `themeVariables`, `contrastOf` and `directionOf` are unchanged. The step changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) and no browser-suite file. There is no new UI, and nothing was copied, so no `THIRD_PARTY.md` row is needed. The `docs/DECISIONS.md` line was added at the end.
- **Commands.**
  - `pnpm test packages/ui/test`: 3 files, 14 tests passed.
  - `pnpm verify`: exit 0, 720 test files passed, 14 skipped; `verify: ok`.
  - Browser checks: not re-run in this review. The builder's report says they passed (17 passed), and this step changes nothing that the browser specs read from the inline style.
