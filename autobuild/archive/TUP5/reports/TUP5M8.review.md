# TUP5M8: review of the merge of main b7b7de539b into TUP5

Merge 801ac62c6f. The reviewer was an agent on Opus that did not see the work. It read only: it ran no test and opened no browser.

**Verdict: the merge is faithful; one MUST and two SHOULD, all three repaired after the review (30 December 2026).**

## What the review found in order

- All 56 files that both sides changed were compared by line counts: no line lost, none doubled, no test weaker.
- No new path in main's code shows one member's personal rows to somebody else. This is by reading; nothing was run.

## Findings, and what was done with each

1. **MUST: main's `/settings/modules/personal` drew every setting of the module `personal`.** Among them an editable `share` ("Showing own pages to others"), which the line of TUP5S10 in docs/DECISIONS.md says is not shown, named or sent while owner question C47-6 is open, and the bare member ids of `off_for`; also with no `personal.*` feature on.
   **Repaired** in the client. A module with a page of its own names it in `apps/client/src/views/settings/module-settings/own-pages.ts`; the list leaves it out, and its address goes to that page, in its place in the history, with nothing drawn or asked before. For whom `/settings/personal` is not open, that ends as "Page not found" with no call. `settings.module.list` on the server is unchanged. Tests, each red before the repair: the list, the redirect, and the loader in `module-settings.test.tsx`; the same on the real router and client, with sharing on, with ids stored, with no feature and with `personal.share` alone, in `personal-settings.test.tsx`.
2. **SHOULD: staff could offer `share` as a preset** on main's page `/setting-presets`.
   **Repaired**: `share` has the scope `tenant` alone, like `keep_visible` and `off_for` (`packages/server/src/personal/settings.ts`); docs/SETTINGS.md is made again. The case of `packages/server/test/personal/settings.test.ts` that said a preset holds `share` now says that it does not.
3. **SHOULD: finding TUP5-F11 said "Nobody sees more than before".** That did not hold for the screens, and the line did not name `share`.
   **Corrected** in its own line of autobuild/FINDINGS.md, and marked repaired.

## Not read line by line by the reviewer

- Billing: `events.ts`, `change.ts`, `open-checkout.ts`.
- Migrations 5980 to 5989.
- The industry packs.
- The automations units.

The repairs themselves were tested by the agent that made them; the reviewer has not read them.
