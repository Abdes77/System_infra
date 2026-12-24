STATUS: DONE

The page `/settings/voice`: `apps/client/src/views/settings/voice.tsx`, a chunk of its own, with the menu entry "Voice".

Done when:

- **Who sees what, and the states of each part.** `pnpm test apps/client/test/voice-settings.test.tsx`: 26 passed. Feature off: not found, no call. Without `settings.module` or without `customize`: the list, no trace of the switch, no `settings.module.get`. Support session: title and one sentence, no call. Loading, error with "Try again" and empty, for the switch and for the list alone.
- **The switch.** Same file: on with `expectedVersion: null`, off with 1; a second press while saving sends nothing; `CONFLICT` and another error show what is stored; the focus stays; the list, and so `keeping`, is read again.
- **The list.** Same file: pages with "Load more", order as answered, codes `qq` and `not a language`; removing asks first, "Cancel" sends nothing; success, `NOT_FOUND` and another error, each with where the focus is; every text the page names is in en and ar-XB, and no text is left over.
- **`pnpm test apps/client packages/i18n`:** 29 files, 282 tests passed, with the page `voice` in `page-data-chunks.test.tsx` (`refused`: `assistant.voice` off). Its other cases are unchanged.
- **`node autobuild/steps/tas3-checks.mjs browser`:** exit 0, `browser: 1 passed, 15.2 s (allowed 1 test, 60 s)`.
- **`node autobuild/steps/tas3-checks.mjs shell 500`:** exit 0.
- **Do not change:** `git status` shows nothing under packages/ui, packages/blocks, packages/runtime, packages/server, packages/api-contract or in autobuild/UI_DEFERRED.md. No server is left running.
- `pnpm test:e2e e2e/rtl.spec.ts e2e/modal.spec.ts e2e/support.spec.ts`: 11 passed. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: ok.

Browser: 15.2 s
Before: first load: main 9ea694e61 321483, now 321506, 23 more (allowed 500)
After: first load: main 9ea694e61 321483, now 321640, 157 more (allowed 500)
Verify: exit 0 in 2145 s

Deviations:
- The dialog that asks before removing stays open ("Removing…") until the server answered; the one of the connections page closes at once. Reason in docs/DECISIONS.md.
- With keeping off and older recordings left, the sentence says so (`keepingOffLeft`), instead of "keeps none".
- `docs/ARCHITECTURE.md`: the `voice` row names the page.
- In `page-data-chunks.test.tsx` the shared `FEATURES` has `assistant.voice` too, and two comments no longer say "five pages".

Skipped: none. No live check belongs to this step.

For the chain session:
- "Where it hangs": the way **No**. `packages/server/src/shell/registry.ts` does not exist, so there is one route in router.tsx and one entry `voice` in `userMenu` of shell.tsx, before `device`.
- Found, not changed (packages/ui is frozen here): right to left, the thumb of `Switch` in `@erp/ui` slides out of its track when on, because `translate-x` is not mirrored. The code is shared, so every switch should show it. It needs `rtl:` classes in `packages/ui/src/components/ui/switch.tsx`.
- Two recordings made within the same second have "Remove" buttons with the same name; the names carry the time, with seconds.

Existing code (rule 14): nothing generic was written, so nothing was searched. Dates, lengths and language names come from `Intl`, the parts from `@erp/ui`.
