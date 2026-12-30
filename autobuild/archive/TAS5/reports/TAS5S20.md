STATUS: DONE

# TAS5S20: One browser test of sharing, with its accessibility scans

`e2e/a11y/shared-screens.spec.ts` (new, one test): a sales person of `globex` shares a screen by mail, the viewer opens the link from the mail at 390 px, signs in and sees it without the deals' figure, and the sender takes it back. It scans the four screens in both directions of writing and measures the form and one's own shares at 390 px. The test found no fault in the screens: no file under `apps/` or `packages/` is changed. `tools/e2e/reset.mjs`: `galleryFeatures()` is now `workspaceFeatures(workspace, features)`, used for `gallery` and `globex`; one sentence in `e2e/README.md`.

Attempt 2 (this one): the code is that of attempt 1 but for one change in the test. `shareIsReached` scrolled the dialog by script, which also works on an `overflow-y: hidden` dialog that a person cannot scroll; it now turns the mouse wheel from the top of the dialog. All figures below are from runs of attempt 2, after that change, except where "attempt 1" is written.

Browser test: 19 s
Mutations: 3 of 3 red
Specs on globex: 48 passed, 0 failed
Second factor: 12 passed, 0 failed
Room before: 566 - 372.8 = 193.2 s, 45 tests
Suites: test:a11y 343.7 s of 566
test:e2e: not run whole locally (it ran into its 2,400 s on this machine before this test existed; board, orders 124, 132 and 139). Its entry and limit are untouched.
Verify: no code changed since TAS5S28

## Done when

- `pnpm test:e2e e2e/a11y/shared-screens.spec.ts`, twice in a row, each with its own database reset: `1 passed`, test times 18.6 s and 18.5 s. The command of the gate: `1 browser test, 20 s`.
- Mutations, each tried by hand and put back (`git status` shows nothing under `apps/` or `packages/`):
  - `removed` not drawn (`shared-screen.tsx`): red, `getByText('1 part of this screen is not shown to you.')` not found.
  - Sign-in leading to `/` (`login.tsx`): red, `toHaveURL` received `/p/<home page>` instead of `/shared/<id>`.
  - Take back doing nothing (`confirm` in `settings/shared.tsx`): red, the "not certain" text not found.
  - One more, for the changed line: `overflow-y-hidden` on the dialog (`ShareScreen.tsx`): red, the button's "viewport ratio 0".
- `pnpm accept:run --only test:a11y --strict`: `pass 343.7 s test:a11y`, 46 passed, 0 failed, 0 skipped. `node tools/accept/run.mjs --floor --raise`: exit 1 with the one line `test:e2e: result is fail, not pass`. The raise itself, `34 -> 46`, is of attempt 1; the number stands and is the only change in `tools/accept/suites.json`.
- `pnpm test:e2e <the 12 other files that name globex>`: 48 passed, 0 failed.
- `pnpm test:second-factor`: 12 passed.
- `pnpm test tools/test/e2e-shards.test.ts`: 16 passed.
- `node tools/checks/e2e-gate.mjs`: `e2e-gate ok: the browser suite is whole (0 recorded exceptions)`.
- No other browser test is new or changed (`git status`).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Rule 14: no package or registry search: a browser test with `@playwright/test` and `@axe-core/playwright`, both installed.

Reuse: `signIn`, `call`, `runCron`, `unique`, `tenantHost`, `messagesTo`, `emailedCode`, `scan`, `scanBoth`, `chooseLanguage`, and the function of `reset.mjs` that gave `gallery` its features.

Deviations: none. The choices left open are in `docs/DECISIONS.md` (three lines, `TAS5S20`).

Skipped: none. The three parts of the suite (`tools/e2e/shard.mjs`) are left to TAS5S16r and GitHub, as the brief says.

For the chain session:
- Room: test:a11y 343.7 s of 566, 1.65 times.
- Owed: minPassed of test:e2e is not raised for this test until a whole run ends in time.
- The new file changes how `tools/e2e/shard.mjs` cuts the suite into its three parts (`e2e/README.md`); the parts were not run here.
