No changes needed.

# Fourth review of TWS1S08b: what was joined by hand, and what nobody had read

31 December 2026, 13:20 to 13:28 UTC, by a reviewer who saw neither the building nor the earlier reviews' work. Read: commits 4e0398fc9e (the step) and cf9313811b, not the three merges. I changed no code, no test and nothing in `docs/`, so the full verify in `autobuild/handoff/TWS1/verify-S08b-m9.txt` still covers the tree. I ran no full verify myself. Every probe and mutation below was taken out again.

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) and no protected path is in the two commits. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What I looked at

**(a) `tools/dev/workspace.mjs` against `stack.mjs` and `lib.mjs`: right.**
- Both give the client API the same `SITES_DOMAIN` and `SITES_RISK_CHECK`, and a value of the calling shell does not win.
- `workspace.test.ts` holds the two files together: with the line `SITES_RISK_CHECK` taken out of `workspace.mjs` it is red.
- `siteEnv`: with every name of `secrets.json` and seven database addresses set (87 of them foreign), nothing foreign is left for the site app, in `dev` and in `e2e`. I evaluated the function; I did not start the stack.
- Port 3103 is used once in `PORTS`.

**(b) The row `site` in `tools/checks/deploy-build.mjs`: as strict as the portal's.**
- It uses the same expression as `portal`. The rows `portal` and `workspace` are main's, unchanged.
- In a copy of the check without the row `site`, neither fixture (`site-imports-better-auth`, `site-imports-member-path`) shows its expected text any more, so each proves that row. The two portal fixtures and `workspace-imports-staff` are still caught.
- The real bundles, by their metafile: `site` has 1,258 inputs, none of staff code, the builder, the sign-in library or the member path, and none of another app. `portal` has none of these either. `workspace` has no staff package.

**(c) The other joined checks: no other app got weaker.**
- `.dependency-cruiser.cjs`: I compared main's version (9a262aa7a4) with this one over 715,740 pairs of importing file and target (755 files, up to six from each folder two levels deep, and every `@erp/` package with `/server` and `/testing`). No pair lost a rule. Of the first 80 kinds of added rule I printed (132 in all), each was about `apps/site`.
- `deploy-config.mjs`: the loop over client, admin, portal and workspace is unchanged against main; the site's branch stands beside it.
- `layout.mjs`: one name added.

**(d) `apps/workspace` in `register.test.ts`: it belongs there.**
- It runs the whole client API for a real workspace, so it needs the same seams (erasure, consent).
- They are registered: `createApp` with the two workspace names gives `consent:outcomes` and `erase:outcomes`.
- The test itself gets there another way. It sets no workspace names, so `hosted.ts` never calls `createApp`; the keys come from the client's entry, which that file imports. If that import goes, the test turns red although the app is right. It cannot hide a missing seam that way.

**(e) `packages/db/src/env.ts`, `health.child.ts`, `health.test.ts`: right.**
- `foreignDbUrls` names the addresses of admin, migrator, dispatcher, backup, finder and switch-over, and lets the client's own and the reporting copy pass. With `FINDER` and `SWITCH` taken out, `env-urls.test.ts` is red.
- `health.child.ts` starts the real entry and tells its port once it listens.
- `health.test.ts` asserts what its titles say. I read it up to the first cases of the started entry, and the last two cases; the part between I ran but did not read.

## What I ran

| Command | Exit | Result |
|---|---|---|
| vitest `packages/server/test/sites`, `tools/build/test`, `tools/dev`, `packages/db/test/env-urls.test.ts`, without `--project` | 0 | 49 files, 832 tests passed |
| `node tools/verify.mjs --only check` | 0 | 143.9 s; self-test 331 fixtures of 49 checks |
| `workspace.test.ts` and `env-urls.test.ts` with the two mutations | red | 2 failed, 6 passed |
| The same two, files put back | 0 | 2 files, 8 tests passed |

The first two ran side by side for part of the time; nothing was red by time. `erp_dev` was not written to by my probes. No program I started is still running.

## For later (all low, none changes the verify)

1. `siteEnv` empties `CLIENT_TENANT_DATABASE_URL_<ID>` and `TENANT_DATABASE_URL_<ID>` too. Whoever runs a local stack with a second tenant database gets no website from it, without a word. The stack sets no such address itself.
2. `siteEnv` has no test of its own. If it lets a foreign name through, the stack waits for a health answer that stays 503. A case in `tools/dev` that puts its result through `foreignSecrets` would do.
3. `register.test.ts`: give `apps/workspace` made-up `WORKSPACE_HOST` and `WORKSPACE_TENANT_HOST`, so that its own `createApp` is what is tested.
4. The comment at the top of `packages/server/src/sites/register.ts` still says "once it exists, apps/site", and does not name `apps/workspace`.
5. An import of `apps/site` from `packages/server` is reported as `not-allowed:server->site`, which reads like the package `@erp/site` that it may import. The path beside it is right.

Points 4, 5 and 6 of `TWS1S08b.reading-3.md` are planned for S12 and were left alone.

## Not done

- No full verify, and `pnpm dev:stack` and `pnpm dev:workspace` not started: both work on `erp_dev` or `erp_e2e`.
- Nothing tried on a hosting project: there is none.
- The role check in `health.ts` was not judged again; three readers had it before.
