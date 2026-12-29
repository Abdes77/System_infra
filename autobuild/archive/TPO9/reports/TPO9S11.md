STATUS: DONE

# TPO9S11 · Fields a network notifies of: no field is lost

## What changed

- `packages/posts/src/wire.ts`: `CommentWire.fields.read(r, appId, account)`; the comment of `fields` states the rule and what the caller does.
- `packages/posts/test/walk/beside.ts`: the sample wire of Meta follows the rule.
- `packages/posts/src/stand-in/`: the readers' cases hand in the account (`contract-beside.ts`, the only call); new optional stage member `fieldsSaid(apps)` (`sending.ts`), and with it the new case "no field the network notifies of is lost" (`contract-fields.ts`). It needs no knowledge of Meta's form, because the stage writes the answer.
- `docs/ARCHITECTURE.md` (table of what `read` answers, what `wireCases` holds and does not hold a wire to), `docs/HOWTO.md`, `docs/DECISIONS.md` (four lines).

What `read` answers:

| The answer holds | `read` |
| --- | --- |
| an entry with our app's id | its fields, whatever else stands there |
| else entries with the account's id, or its parent's | the fields of all of them, each once |
| such an entry that does not say its fields, or one with the account's id and an empty list | `unclear` |
| neither, whole answer seen | `[]` |
| neither, but a further page or an entry without an id | `unclear` |

Beyond the text of the step, each by its rule that `[]` needs a readable answer that holds neither:
- the parent's id counts as the account's (the Page behind an Instagram account);
- our own entry without `subscribed_fields` is `unclear` (it was `[]`), and so is a list with something in it that is no word (it was dropped silently);
- a further page, or an entry without an id, is `unclear` while ours is not seen.

Our own entry with an explicit empty list stays `[]`.

## Red first, then green

Red, tests written before the code (`vitest run` of `test/walk/beside.test.ts` and `test/stand-in/contract.test.ts`): exit 1, `15 failed | 81 passed (96)`. Among them: the entry with the Page's id and `['leadgen']` gave `[]`; the same without `subscribed_fields` gave `[]`; the contract handed in no account (`[undefined]` instead of `['page-1']`).
Passing from the start, as they describe what was right already: our app beside an entry with the Page's id, only another app, an empty list.
After the code, two of the new planted-wire tests still failed: they named the wrong check of the case (the wire was found one check earlier). The two expected messages were corrected and one more wrong wire planted. No older expectation was changed; three older calls in the tests now hand on the account.
Green: `20 passed (20)` files, `3736 passed (3736)` tests.

Eight wrong wires are planted against the new case and each is found; one of them is written with two parameters, which also proves that such a wire still compiles.

Types and contract: `read` has a third parameter, `account`. A wire written with two still compiles, but it does not keep the rule: a wire of Meta has to take the account and answer by the table above. Whoever calls `fields.read` has to hand in the account (no caller exists yet outside the tests). `WireStage.fieldsSaid` is optional; a wire with `comments.fields` should set it. Without it nothing in `wireCases` holds the wire to the table, and it proves it by recorded answers. A further page and an entry without an id are proved by recorded answers in any case.

Jobs: none, this package adds no job.

## Other readers of `src/wire.ts`

None has the same gap; nothing else was changed.
- Handed the account: `list`, `notices`, `one`, `readFacts`; `readPrepare`, `readPublish`, `readLook` (in the plan, with `appId`).
- Handed the ids asked for, and matched by them: `figures.read`, `names.read`.
- The request names no account: `readAccounts`, `readGranted`. The notice names it itself: `hook.read`.
- `answer.read(r)` gets neither account nor comment; its answer is only the id of what was just made, with nothing to choose between.
- `errorOf(r, sent)` gets the request, which names the account.
- To watch, not the same gap: `LookPost.ours` also compares an app's id with `appId`. No page is known to contradict itself there; TPO10 can check it on the same live Page.

## Commands

| Command | Exit |
| --- | --- |
| `pnpm exec vitest run packages/posts` | 0 (3736 passed) |
| `node tools/kpi/posts.mjs --only KPO3 --gate` | 0 (accepted and refused 0, exceptions 0) |
| `pnpm test tools/kpi/test/posts.test.ts` | 0 (99 passed) |
| `node tools/verify.mjs --only typecheck` | 0 |
| `node tools/verify.mjs --only lint` | 0 |
| `node tools/verify.mjs --only check` | 0 |

`pnpm verify` was not run in full, as the step says.

## Not verified

- Which id a live answer carries, and whether POST replaces or adds: a live Page has to settle it (TPO10). If it answers like the guide's sample (the Page's id, no fields), `read` is always `unclear` there and the caller can never write by machine; the rule then has to change by what was seen.
- Meta's two pages were not read again in this step; what they say, and the day, is taken from the step's text.

Deviations: `docs/HOWTO.md` calls `test/walk/` frozen; it was changed because the step names it. `docs/HOWTO.md` did not name `fields`; it does now (step 6 of "Add a network for posts").

Code search (rule 14): none, the step is specific to this package.

Skipped: none.
