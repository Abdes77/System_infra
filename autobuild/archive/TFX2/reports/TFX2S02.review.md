No changes needed.

This is also the independent review that `docs/REQUIREMENTS.md` section 12 requires. `node autobuild/steps/tfx2-proof.mjs sensitive` lists TFX2S02 for `packages/server/src/adapters/email-provider.ts` and `packages/server/src/adapters/email.ts`.

What I checked:

- **The diff** (`ed212da0..6a76f9f6`):
  - `signInAs` takes `since = Date.now()` before it sends, then reads only the inbox files whose name begins with a send time at or after `since`. The fake provider names each file with its own `Date.now()` in the same process, after the send began, so the new code is never skipped. Names without a send time are still read (`NaN` is kept).
  - Picking the newest message for the address (`at(-1)`) behaves as `slice(before).at(-1)` did.
  - `readFakeInbox(to)` keeps its signature and behaviour. `crmWorkspace`, `seedTenant` and `seedTemplate` are unchanged.
- **The repair removes the cause; it does not buy time.** A sign-in's cost no longer grows with other files' mail. No limit, sleep, retry, skip, `Promise.all` or moved workspace was added. The three test files are unchanged.
- **The fake provider writes atomically.** It writes `.<name>.json.tmp`, then renames it into place in the same folder, which is atomic on POSIX. The name, folder and format are unchanged. Every other reader lists `.json` names only, so none of them sees the temporary: `e2e/helpers.ts`, `e2e/ui.ts`, `tools/rehearse/lib.mjs` and `readFakeInbox`. `pruneFakeInbox` keeps `.keys` and other names, and removes old `.json`/`.json.tmp` files.
- **Sign-in, permissions and isolation:** no change. `signInAs` still signs in through `authRouter()` with the emailed code. The new reader is used only by `packages/server/src/testing.ts`; no product route or job uses it (grep). The Resend driver, idempotency markers and sending logic are unchanged. No secrets and no logging were added.
- **Tests are honest:**
  - `sign-in-inbox.test.ts` plants 200 unparseable earlier messages and a stale code. The old `signInAs` would fail on them.
  - `fake-inbox.test.ts` checks the time filter, the undated case, and that the only write is the temporary.
  - `global-setup.test.ts` checks that an old temporary is removed.
  - Running these four files (with `provider-fake.test.ts`) gave 22 passed.
- **Reproduction on the old code.** I restored the base versions of the four changed source files. With my own aid (4,000 messages to other addresses in `.tmp/inbox`, in the format `sendEmail` writes, with their modification time refreshed every 60 s), I ran `proof rv-sa-aid-old --runs 3 -- pnpm test packages/server/test/support/support-signin.test.ts`. It failed at run 1: `× is audited with the user and the staff member 5003ms`, `TestTimeoutError: Test timed out in 5000ms`. This is the failure the report gives.
- **The aid on the repaired code.** I restored the HEAD versions and ran `proof rv-sa-aid-new --runs 5`: `5 runs in a row passed`. I then killed the aid and removed it (`removed 4000`, and 0 aid files remain).
- **One gate proof once more:** `proof rv-f14 --load -- pnpm test packages/server/test/security/F-14-logo-only.test.ts` printed `20 runs in a row passed under load (101 runs in all, every one passed; 1 whole background runs ...)`.
- **The `.tmp` markers agree with the report.** The f14 failure at 04:59 is f14-other, on the intermediate tree. The support-audit marker of the same time is a proof stopped by SIGTERM, not a test failure. The gate's reruns at 06:15–06:34 passed.
- **Guards:** `owned`, `loosen`, `kept` and `report TFX2S02` all pass.
- **`pnpm verify`** exited 0: `Test Files 578 passed | 13 skipped (591)`, `verify: ok`.
- **Scope:**
  - No frozen contract file changed. No migration, config, `e2e/**` file or `tfx2-proof.mjs` changed.
  - `docs/DECISIONS.md` gets only new `TFX2S02` lines at its end.
  - Nothing was copied, so `THIRD_PARTY.md` needs no new row.
