# TDEPS04 review

No changes needed.

What I checked (diff 4bedf017..59d6341d):

- The one source repair, `packages/server/src/domain.ts` `deployModeProblem`: it refuses `APP_ENV` as production when the value is `production` after every character other than a letter or digit is removed, and it requires every other value to be a plain name (`^[a-z0-9][a-z0-9_-]*$`). The old code (`trim()`, lower case, `=== 'production'`) did honour `"production"`, `production` plus a zero-width space, `pro duction` and `production.`, so the finding is real. The fix is stricter only inside test mode. Unicode look-alikes (Cyrillic letters, fullwidth letters, the Turkish dotted I) also end up refused, either as production or as a value that is not a plain name. With `DEPLOY_MODE` unset nothing changes, because the function returns null first. Other readers of `APP_ENV` (`isProduction`, `previewHonoured`, `host.ts`, `resolve-tenant.ts`) were not changed and still read it the same way.
- The new tests (`packages/server/test/tenant-domain/deploy-mode-review.test.ts`, `packages/server/test/auth/deploy-mode-session.test.ts`, `packages/server-admin/test/tenant-domain/deploy-mode-review.test.ts`, `tools/staff/test/owner-deploy-mode-review.test.ts`) assert real behaviour. They check status codes and reasons on real routes, real sessions in the database, the staff auth options, and `adminAddress` against a copy of its pre-TDEPS03 version. None of them mocks away the thing it claims to prove. No existing test was changed.
- Finding 2 (a Stripe `checkout.session.completed` for a signup row from before the mode could still provision through `onPaid`) is correctly rated low and left open. A guard inside `provision()` would also block staff provisioning (`server-admin` `tenants.ts` calls `provision`). So the guard belongs in `billing/hooks.ts`, which is outside the files this step owns. In a hosted `staging` environment the webhook needs the real `STRIPE_WEBHOOK_SECRET`, because the stand-in's public secret is used only in a local environment.
- I re-checked items 4 and 5 myself against TDEPS03's changes to `packages/server/src/auth/instance.ts`, `middleware/host.ts`, the staff `auth/instance.ts` and the staff `app.ts`. `allowedHosts`, `trustedOrigins` and F-08 were not widened, and the fallback base URL changes only in honoured mode.
- The `Changed sensitive files: none` line is correct: `domain.ts` is not under `auth/` or `middleware/`.
- The `- TDEPS04:` line is at the end of `docs/DECISIONS.md`. The protected files are unchanged. No frozen contract file was changed. Nothing was copied, so `THIRD_PARTY.md` does not apply.

Commands run:
- `node tools/checks/frozen.mjs`: "frozen ok: 52 frozen files match the manifest".
- The plan's first check (`pnpm test packages/server/test/tenant-domain ... apps/client/test/host.test.ts`): 32 files and 388 tests passed.
- `pnpm verify`: exit 0, "Test Files 700 passed | 14 skipped (714)", "verify: ok", 13m02s.
