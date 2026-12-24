No changes needed.

Nothing under `packages/` or `docs/` was changed by this review, so there is no `Verify:` line of its own and the full
`pnpm verify` was not run again; the step's own report has `Verify: exit 0 in 2560 s`. No frozen contract file was changed by the step.

## Run by this review

- The step's "Done when" list (`codes.test.ts`, `test/share`, `api-contract/test`, `billing-stage`, `api-keys`, `i18n/test`) with
  `network/harden.test.ts`: exit 0, 42 files, 759 passed, 1 skipped.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (typecheck answered in 0.5 s, so probably from its cache).
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 3397 cases, procedures 296 of 296. `pnpm kpi:k2 --gate`: exit 0, 19594 of 19594.

## Checked by reading

- **Order of the refusals** against the brief, steps 1 to 6: support session, `assistant.screens`, preview, members, addresses,
  time zone, workspace export, renderer, `checkScreen`, `jsonb`, the person's export, then `createShare`. It matches.
- **What is stored** is the output of `checkScreen` with an empty title, never the input. Hidden, unpublished and invented ids
  take the same path and code. The preview check uses the published grants, as `print.render` does.
- **Who may call**: no `publicApi`, and the handler reads `tenantContext`.
- **`permissionsVersion`** has the held roles, the configuration version and the attributes, as `me.get` and `share/send.ts` have.
- **Texts `jsonb` cannot hold**: screen (member names too), title, note and addresses are covered; `lang` and `timeZone` cannot
  carry one. The change in `share/addresses.ts`, outside "Owns", is needed for this and is a line in `docs/DECISIONS.md`.
- **Size**: the column takes 65,536 bytes of `jsonb` text; what goes over it comes back as `screen` `too_large`, not a 500.
- **`screenTypeIds`** walks children, slots and the sources of a calendar.
- **Leaks**: the PostgreSQL error of a refused row is not passed on; the test for marker words also forces a 500 and proves that
  each place it watches is live.
- **Tests**: refusals go through a helper that compares shares, events, audit rows and commands before and after; the list of
  refusals is compared with what was really answered.
- **Licences and reuse**: nothing copied, no second implementation of something on main.

## Noted, not changed

- Low: no test here shares a copy as a member whose rights depend on attributes, so leaving `attributesHash` out of
  `permissionsVersion` in `share` would not fail this step's tests. The code is right today. TAS5S12r runs `screens.share`
  through to the send job and is the place for that case.
