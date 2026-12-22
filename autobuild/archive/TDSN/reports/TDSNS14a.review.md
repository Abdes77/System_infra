# TDSNS14a review

No changes needed.

## What I checked

- **The repair** (`apps/client/src/page-data.ts`): `loadRuntimePage` returns at once when `!runtime && deviceBootFor(me)`.
  - `runtime` is unset only before a shell holds the runtime's client. `TenantShell` calls `runtimeClient(me.data)` during render and `holdRuntimeClient` in an effect. So after the first page, every `/p/` navigation waits again: sidebar, actions and router links alike, from `/p/`, `/settings` or `/billing`, also while a boot exists.
  - `runtime` is cleared again only when the shell unmounts (sign-out). The boot is released at sign-out too, so a later sign-in does not skip the wait with another user's boot. `deviceBootFor` also checks the tenant and user.
  - A cold start without a boot still awaits `loadPage`.
  - The `/` loader is unchanged. Its redirect to `/p/<home>` falls under the same rule.
  - `navigateWhenLoaded` only runs from inside the mounted runtime, so it never meets an unset `runtime`.
- **Security.** The loader shows nothing itself. Stored rows still reach the screen only through `RuntimeDataProvider`'s `boot.hydrate`, which is unchanged, protected T13A code: only rows `device.open` confirmed, nothing stored under an old `permissionsVersion`. There is no second query client and no copy of record data.
- **Guards.**
  - The step's guard check passes: `sign-in guards unchanged: 3 blocks`, and no changed line names a guard.
  - The only change in `router.tsx` is the comment of `pageRoute`'s loader.
  - The additions-only check on TDSNS15's tests passes, and the `- TDSNS14a:` line is present.
- **Tests are honest.** I ran mutation checks and restored the source after each.
  - With the condition removed (TDSNS15's loader), all 5 tests of `apps/client/test/page-data-warm-start.test.tsx` fail.
  - With an overly broad `deviceBootFor(me)` (no `!runtime`), w3 fails. So w1, w2 and w3 each prove their "Done when" item.
- **Change outside Owns.** `apps/client/test/email-page.test.tsx` is not protected. Its mock of `../src/api` only gained the three exports `device.ts` reads when it loads, and no assertion changed. The change is justified and recorded in `docs/DECISIONS.md`.
- **Documents.**
  - `docs/ARCHITECTURE.md`: one sentence added to the QDSN.8 paragraph, as the brief allows.
  - `docs/DECISIONS.md`: a new line at the end names the cause (file and line) and the rule chosen.
- **Frozen contracts:** none changed.
- **Rule 14 and `THIRD_PARTY.md`:** nothing copied, no package added.
- **Commands I ran myself:**
  - `pnpm test apps/client/test packages/runtime/test`: 52 files, 562 tests passed.
  - `pnpm verify`: exit 0, 910 files passed and 17 skipped; 32626 tests passed and 30 skipped; 830.8 s (log `.tmp/tdsns14a-review-verify.log`).
  - `pnpm test:e2e e2e/device/warm-start.spec.ts`, run alone: 3 passed (3.0m) (log `.tmp/tdsns14a-review-warm.log`).
  - I did not re-run K6, `test:pwa` or the other browser specs. The builder's report gives them as passing (K6 shell 302.45 kB against the 302.79 kB limit, navigation p95 51.5 ms), and this review changed no code.
