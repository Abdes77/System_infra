Changed: nothing but this file

Review of merge 3e0ccd0020 (track 51f23edf21, main a2562ec47d, base 07ecfa14fa), done without having seen the work. By reading only: no test, build or server ran. Only the join was read; main's own content was reviewed in main, the track's in its steps.

## Verdict for sign-in and permissions

**Approved.** The join lets nobody in, locks nobody out and widens no right beyond what main itself brought. No code repair was needed. One limit that is no matter of sign-in may turn the whole run red: finding 1.

## Findings

1. **Open, to be measured before the whole run: the first load is expected at about 349.99 kB of 350 (K6).** An estimate, not a reading.
   - The join of B7 had 349.61 kB, main 07ecfa14fa alone 348.72 (`MERGE_B7.review.md`, finding 2).
   - Main with T15I reads 349.1 kB (`autobuild/kpi.json:35`), taken at 16c583b873 on the merge of bundle 22. So T15I adds about 0.38 kB; its eager part is `packages/runtime/src/data/RuntimeDataProvider.tsx` (`invoicing`), `keys.ts` and `cache.ts`. The text catalogs are fetched and are not counted.
   - 349.61 + 0.38 = 349.99. The limits (`tools/bundle/report.mjs:23`, `tools/kpi/k6.mjs:15`) pass up to and including 350.00, so a few bytes decide. Run `pnpm bundle:report` first. Even when it passes, no room is left.
2. **Open, small: `autobuild/kpi.json` now holds a K6 reading of main alone (349.1 kB), and `docs/BUILD_REPORT.md:10691` and `:10739` hold that of the join before this one (349.61 kB, "0.39 kB left").** Neither is a reading of this code. Write the new one into both after the run.
3. **For the record: `docs/acceptance/suites.json` says `kpi:k1` failed.** That is main's own reading (stopped at 240 s, main had it so when it landed), not a result of the join.

No other meeting of the two sides was found.

## 1. The resolutions

- `git show --remerge-diff`: only the seven conflicted files and the handover differ from what the machine makes.
- `cache.ts`: both imports are there and used (`calculationPrefix` in `readAfterWrite`, `restReads` in `gateFeedPolling`). `index.ts`: all names exported from `invoicing.ts`, `live/rest.ts` and `live/resting.ts` exist there, and none is exported twice.
- By script: every file changed by one side alone is that side's blob. In the files changed by both, each line stands as often as base plus both additions give, `kpi.json` and `docs/acceptance/suites.json` apart. No conflict mark is left.
- `kpi.json` is main's whole file: K1 and K2 are newer there, and the track changed K6 only.

## 2. What joined without a conflict

- **Rest between the two factors.** The four invoice reads are `useQuery` on the runtime's client, so each passes `defaultQueryOptions` and waits in `whenAwake`. The period only asks for the same query again. There is no timer and no direct call beside them.
- **The changes of invoices.** Pressed during a rest they are refused, are not sent again by themselves, and raise `between-factors`. The refusal carries a code, so it does not count as "may be done", and the next press sends the same command id.
- **Sign-in again.** The calls go through the app's `api`, so through the interceptor of `apps/client/src/api.ts`. None of `invoicing.*` asks for a fresh sign-in today.
- **Another person signs in.** The keys start with `invoicing`, and everything but `me` is emptied (`forgetAll`), or everything but who is signed in and the branding (`session-signal.ts`). So figures and payments go too. `askFor(cache)` stops a change of the person before, and `settle()` does nothing for the next. The reads are not in the device copy.
- **`sameSubject`.** Main's new branch concerns keys with the root `invoicing` and the records of the same id; the track did not touch `keys.ts`.
- **Lists and numbers in tests.**
  - `i18n.test.ts`: the exact list of namespaces has `invoicing` and also `notifications`, `signin`, in the order of `en.json`. Both catalogs: 10250 keys (base), 10367 (main), 10604 (track), 10721 (join), which is the sum; no value differs from its side.
  - `entries.test.ts`: main registers no entry for invoices, so the track's exact lists hold.
  - The track adds no procedure, feature key, table, migration or job, so main's counts (382 procedures, 170 tables, 86 jobs, the twelve importers, `billing-stage/matrix.test.ts`) hold.
  - All 54 files of `tools/contract-frozen.json` have the hash written there.
  - `record-head.test.tsx` and `cost.test.tsx` read all of `templates/crm/objects`, which main extended by invoices and products. They look things up by key and type and count nothing of the template.
  - `invoicing.test.tsx` mounts the page runtime with the rest in it. Its waits run timers and promises to the end, so the extra step of `whenAwake` does not show. It draws no `PageView`.
  - `binding.test.ts` of main meets the track's `binding.ts`: the new lines ask only what `readAfterWrite` makes old, which is joined.
- **`personal-tables.mjs`, `blocks-first-allow.json`, `pnpm-lock.yaml`.** Each side has its own entries; all are there.

## 3. Sign-in and permissions

- Main changes nothing under `packages/server/src/auth`, in `procedures/signin.ts` or `me.ts`, and nothing in `apps/`. In `middleware/context.ts` only a comment changed.
- `procedures/index.ts` gains `invoicing`, each procedure behind `invoicing.core`, which starts off; `settings.set` needs `customize`. `procedures/audit.ts` only hides more.
- The new rights of the CRM roles on products and invoices, and the three new importers of the system policy, are main's. The join leaves them as main has them.
- The track's two menu entries keep their feature and right (`signin.policy` with `manageMembers`, `notifications.inbox`).

## To run afterwards

`pnpm bundle:report` and `pnpm bundle:report --app portal` first. Then `pnpm vitest run` on:

- `packages/runtime/test/invoicing/invoicing.test.tsx`, `packages/runtime/test/live/rest.test.tsx`
- `packages/runtime/test/offline-app/binding.test.ts`, `binding-session.test.ts`, `binding-signin.test.ts`
- `packages/runtime/test/render/record-head.test.tsx`, `packages/runtime/test/modules/cost.test.tsx`
- `packages/i18n/test/i18n.test.ts`
- `packages/server/test/shell/entries.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`
- `apps/client/test/signin-callers.test.tsx`, `apps/client/test/shell-other-user.test.tsx`
- `apps/portal/test/built-texts.test.ts`, `tools/checks/test/personal-tables.test.ts`

Ran: `git show --cc`, `git show --remerge-diff`, `git diff`, `git grep`, and small scripts for the blobs, the lines, the text keys and the hashes of the frozen files. Nothing else.
