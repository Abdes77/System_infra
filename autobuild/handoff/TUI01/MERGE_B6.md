STATUS: DONE

Merge of main 2efc83bb8f (pull request 356; merge base ebb138158a) into TUI01 part B, after the review of merge B5 (44de6f85ad) and before S22.

## Why now

The full run of S22 on 44de6f85ad was red with one of 174,666 tests, so it had to be repeated anyway: `packages/db/test/platform/finder-import-role.test.ts`, "notes an import from `importing` to `ready`", answered `CATALOGUE_LOCKED`. Other files (`tools/finder/test`, `packages/server-admin/test/finder`) commit the release `2000-01-01.0` as the one in use, under the lock of `packages/db/test/finder-catalogue.ts`; this file wrote the same release without the lock. It has a release of its own now (`2000-01-09.0`), no assertion changed. Not a file of this track.

## The conflicts

- `apps/client/src/api.ts`: both sides. Main's `api` with `call` (`withCall`, module-call.ts) goes over our `link`, so over the interceptors of the window to sign in again. `queueApi` has no `call`: the offline queue names no operation.
- `apps/client/test/shared-sign-in.test.tsx`: main's wait, which holds both assertions of ours.
- `docs/HOWTO.md`: our line of `test:second-factor`, main's new line of `modules:catalogue`.
- `docs/DECISIONS.md`: main's lines, then ours. 19414 + 19636 - 19275 = 19775.

## What main asked of this track

- `views/settings/parts/{problem,controls}.ts` moved to `@erp/ui/problem` and `@erp/ui/page-parts`: four imports of `views/settings/sign-in`.
- The new check `blocks-first`: six pages of this track are drawn by code. docs/design/part-60.md, section 11, says of TUI01 "as planned; its pages are on the list of what stays", so each got a line with `"stays": true` and its reason. The ceiling is unchanged.
  - NOT FROM BLOCKS: admin /passkeys, client /account, client /inbox, client /login/password, client /settings/sign-in, client /signed-in: the reasons are in tools/checks/blocks-first-allow.json; the reviewer judges them.

## Commands

- `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`: exit 0.
- `node autobuild/steps/tui01-checks.mjs light`: first run red (the imports and the six lines above), then exit 0 (typecheck 61 s, lint 55 s, check 161 s).
- No test and no browser suite ran on the joined code yet; the reviewer runs the ones that matter, and the whole verify follows the review.
