# TS6C, second merge of main: independent review

Merge commit 44b177432 (parents eafb6dfbf, the track, and 3dc414200, main), read through
`git show --remerge-diff 44b177432` and the two sides' own diffs from the base 4258035c0.
The reviewer did not see the work. Nothing is committed; the one change is in the working tree.

No fault was found in what the merge decided. One proof was missing and is added (a test, no
product code changed).

Changed frozen contract file against main: `docs/contracts/tenancy.md` (sha256
41bfae8546c82e3a3ac2c1054a6e21e6d3f7b546b54761e0ddeeff8317e12119). No other frozen file differs
from main; `tools/contract-frozen.json` differs from main in that one line.

## Found and changed

1. **Low (missing proof, no fault).** The repair of hidden conflict 1 rests on the two drain
   passes of one cron call keeping one watch, yet every case ran one kind of pass alone.
   Added `sleep-drain-pair:` to `packages/jobs/test/sleep-others.test.ts`: both passes each
   minute; the pass over `webhooks` does not claim again the `mayWait` schedule the other pass
   claimed, puts the idle database to sleep, and the other pass then leaves it alone without a
   connection or a byte. Seen red with a watch that forgets the claims (`claimedAt: {}` in
   `begin` of `packages/jobs/src/drain.ts`: a job waits unserved and nothing sleeps), then the
   code was put back. About 0.7 s; suite `sleep` now holds three more cases than before the
   merge, not two.

## Seen, not changed

- **Low, for TS6CS15's text.** The route asks for the pass over `webhooks` only with 12 of its
  20 seconds left. On this track the first pass opens every awake database of the registry, so
  without a worker host and with many awake databases it can use more than 8 seconds every
  minute, and then no webhook is delivered until a worker runs. Their databases stay awake
  (the work counts now), so nothing is lost or put to sleep. It is main's limit, made wider by
  the number of databases; a worker (`apps/worker`, five queues) does not have it.
- A lane or pass of the client side that serves fewer queues than the product stays awake while
  a job waits in a client queue nobody serves. Only tests and tools start such a worker.

## Broken by hand, one at a time, and put back

- `askNextWork` back to `[...queues, 'dead']`: the two `sleep-drain-queues:` cases went red
  (the database slept with reason `check` though a job waited 2 minutes away). Restored.
- `afterAnswer` starting its work at once instead of after `answerSent`: 10 cases red in
  `after-answer.test.ts` and `signin-reset-order.test.ts` (order `work` before `handled`,
  `mail` before `answered`). Restored. `git status` shows no product file changed.

## The five points

1. **`after-answer.ts`: sound.** Against main the file differs only in the lookup: main's type
   and symbol are gone, `keepAlive` of `@erp/db` is called at the same place with the same
   promise; `keep-alive.ts` holds the same expression. `instance.ts`, `app.ts`,
   `routes/sso.ts`, `shutdown.ts` and `apps/client/server/index.ts` equal main. Both a known and
   an unknown address call `afterAnswer`, so the hand-over tells nothing. No request context:
   nothing is handed over and the work waits for the response or the next turn. A rejection is
   caught and logged scrubbed before the promise is handed over. At shutdown `afterAnswerDone`
   is waited for, at most 10 s. Nothing of the track's old function is left, and no second copy
   of the lookup in `packages/*/src` or `apps`.
2. **`askNextWork`: sound.** The client side asks for `interactive`, `automation`, `bulk`,
   `pdf`, `webhooks` and `dead`, in lanes and passes; the staff side still asks for its own
   queue and sleeps on its own note. No client queue is missed. A pass over `webhooks` alone
   may put a database to sleep only when no client queue, pointer or waking schedule has work
   (tested), and keeps it awake only while real work waits. The two passes run one after the
   other, each begins from the stored watch, and a sleep note of one makes the other skip the
   database (new test above).
3. **Tenant isolation: sound.** `client-role.extras.json` is main's list, unchanged and in
   order, then the track's three functions; no duplicate, nothing dropped. Migrations 3020 to
   3023 are untouched; main's three platform migrations touch none of their objects. The scope
   of a queue and the restore filter go by `QUEUE_NAMES`, so they cover `webhooks`. The
   isolation inputs and `client-functions.test.ts` hold both sides' functions and pass.
4. **Frozen file and record lines: sound.** `docs/contracts/tenancy.md` differs from main by
   one sentence in §1.7 and three rows in §3, the track's text unchanged, each matching its
   migration. `docs/DECISIONS.md`: main's 9,605 lines are all there in order; of the track's
   one line changed (9697, its old merge line made a change record, with the right hashes and
   review file); five lines are new. The parents' files hash to the two values line 9702 names,
   and each is a merge parent once.
5. **Nothing lost: sound.** Outside the 11 files of the remerge diff every file is git's own
   merge. `FINDINGS.md`, `KPI_LOG.md` and `DECISIONS.md` lose no line of main; the one track
   line missing from `FINDINGS.md` is a line main rewrote. The seven files both sides changed
   hold both sides' additions. The test edits (`dispatch.test.ts`, `sleep.test.ts`) add the
   seventh queue and loosen nothing; `sleep.test.ts` passes with four queues too.

## Checks run

| Check | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, after the change | exit 0 each |
| `node tools/checks/frozen.mjs` and `--reviewed` | ok, 53 files |
| `packages/jobs` whole, the four cron tests, `registry/dispatch`, `registry/touch`, `write-path/exports`, `server-admin/test/jobs` | 348 passed, 7 skipped |
| Isolation with `ERP_CONTRACT=1`: client functions, client role (server and db), platform API, jobs, queue, registry worker, webhooks, dispatch role, procedures (3 files) | 1,854 passed |
| `packages/server/test/auth` whole, single sign-on entry and identity, isolation `sso` and `schedule`, `signin-before-limits` | 529 passed |
| The track's other test files, `packages/server/test/webhooks` and `health` | 661 passed |
| `sleep-others`, `sleep`, `drain` after the change | 46 passed |
| Split mode: `sleep-others`, the three after-answer files, `registry/dispatch` | 49 passed |

Not run: full `pnpm verify`, whole `test:split`, browser suites, `kpi:*`.

Independent review: Claude Fable 5.2 (claude-fable-5-2). Point 1 sound; point 2 sound, one test added; point 3 sound; point 4 sound; point 5 sound. The merge may stand.
