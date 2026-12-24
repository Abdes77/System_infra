No changes needed.

Checked:

- The code diff is the two `TableCell`s named in the brief (hosts and operations) in `apps/admin/src/routes/connectors.tsx`. `cn` uses `tailwind-merge`, so `whitespace-normal` replaces the default `whitespace-nowrap` of `TableCell`. Both lists are joined with `', '`, so they can break between entries.
- Nothing under `e2e/**`, `packages/**` or `tools/**` changed; no frozen contract file changed; no file was copied from elsewhere.
- `docs/DECISIONS.md` has the one line asked for: cause, repair, and the focusable container left to the UI work.
- `pnpm test:e2e e2e/admin/connectors.spec.ts`: 1 passed, including the axe scans in `en` and `ar-XB`.
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each.
- Full `pnpm verify` was not run: the brief leaves it to TINB2S13b.

Limit, not a defect of this step: the browser test runs at 1600 px wide. On a narrower window the table can still be wider than its container and scroll without keyboard access; the shared-table repair recorded in `docs/DECISIONS.md` covers that.
