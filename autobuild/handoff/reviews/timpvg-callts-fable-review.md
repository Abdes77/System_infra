# Review: `packages/server/src/connectors/call.ts`, 06cb95d67 → 3588b23be (branch claude/final-build-timpvg)

Reviewer: independent, did not see the work. Nothing was changed in /home/user/System_infra.
Worktree at 3588b23be (detached). `call.ts` of main equals `call.ts` of 06cb95d67 (no diff), and the
branch tip 7b78420ec has the same `call.ts` and `call.test.ts` as 3588b23be.

## VERDICT: A — safe to land as it is

No secret gets through that was removed before. In 700,000 random cases and 53 named cases with the
real mark the new code either gave exactly the old result or threw; it never gave another text.
Numbers behave at all three places exactly as before. The new code is 20 to 100 times faster where a
value is named and never slower by more than a small factor.

One new way to fail exists (LOW 1), two guards have no test (LOW 2). Both repairs are optional; exact
code is given.

## Findings

### HIGH
None.

### MEDIUM
None.

### LOW 1 — a named value that holds a private-use character makes a good call reject now and then

Where: `call.ts:663` (`cleanData(answer, clean)`, no catch), with the check at `call.ts:222`.

A named value that is one private-use character (U+E000 to U+F8FF), or that starts or ends with one,
can match into the mark. The mark is then cut, the count is wrong, and `cleanData` throws
`Error: the cleaned texts do not fit`. The old `cleanJson` answered. The call went out and its call
record is written (status 200) before the throw.

- Rate per call, measured: value = one such character, 0.119 % of 400,000 (expected 8/6400 =
  0.125 %); value ends with one and a text ends with the rest, 0.017 % (expected 1/6400); value
  starts with one, 0.011 %; the character only inside the value, 0 of 100,000. The mark is drawn once
  per call, so the rate does not grow with the number of texts (41 texts: 0.142 %).
- Real run through `callConnector` (test connector `calltest_output`, token `\ue000`, output
  `{ messageId, state }`): 6,000 calls, 5,996 answered, 4 rejected with
  `Error: the cleaned texts do not fit`, 6,000 call records, all status 200.
- Never a wrong text: `wrong 0` in every run.
- Who can cause it: only whoever sets the named value. In production the named values are: the `http`
  connector's password and `user:password` (`types/http.ts:314`, the only `cleanSecrets`; a secret
  value may hold such a character, `store.ts:313-327` refuses only empty, line break, over 4096);
  the platform's OAuth values; `clean` of four callers (signing key and route key, base64url;
  Calendly subscription id, `[A-Za-z0-9_-]`; a calendar id with `@`). So: a tenant that chooses such
  a password for its own `http` connection. A connected platform cannot cause it: it would have to
  foresee the mark (6400^8, about 2^101, drawn with `crypto.randomInt` after the answer arrived).
- Effect for that tenant: a workflow step throws, the job is retried (up to 5 attempts, same
  idempotency key), so its own server is called again.

Reproduce: `tsx pua.ts` (harness, below); the real run is the scratch test in "What I ran", 12.

Optional repair (replaces `call.ts:221-222`; with it the function no longer throws this error):

```ts
  const joined = clean(texts.join(mark)).split(mark);
  // A named value that holds private-use characters can reach into the mark: then text by text.
  const cleaned = joined.length === Math.max(1, texts.length) ? joined : texts.map(clean);
```

Checked in the harness only (`new-fallback.ts`): 250,000 random cases, all equal to the old result,
no throw; with every private-use character named, equal to the old result. Not run through
`callConnector`. It also changes the two other places in the same rare case (they answer the data
instead of `response_unreadable` / no detail), which is not "byte for byte as before" there.

### LOW 2 — two guards of `cleanData` have no test (planted faults stayed green)

All 15 files of `packages/server/test/connectors` (339 tests) stayed green with:

- F4, the mark a fixed string (`'\ue000\ue001…\ue007'`);
- F5, the length check removed (`call.ts:222` deleted);
- F1, `cleanJson` put back at `call.ts:663` (expected: the result is the same, only the time differs;
  no test measures time).

Both guards were already untested in main, but they now stand before the output of every call. With
a weak mark (2 characters out of 3, harness only) 11,087 of 200,000 cases gave texts under the wrong
key without a throw, and 0 of 600,000 let a secret through: the mark protects where texts go, not
whether they are cleaned.

Test for F5 (ran it: green at 3588b23be, red with F5). Add to `call.test.ts`; `outputRead`, `API`,
`addConnection`, `call` are the file's own:

```ts
// A connector of this test only: it names every private-use character, so the cleaning always
// cuts the mark between two texts.
defineConnector({
  key: 'calltest_marks',
  feature: 'connectors.http',
  nameKey: 'connectors:calltest.name',
  hosts: { fixed: [API] },
  settings: [],
  secrets: [{ name: 'token', labelKey: 'connectors:calltest.token' }],
  operations: [
    {
      key: 'get',
      labelKey: 'connectors:calltest.get',
      input: [],
      output: [],
      build: () => ({ method: 'GET', url: `https://${API}/v1/ping` }),
      read: () => outputRead as Record<string, Json>,
    },
  ],
  cleanSecrets: () =>
    Array.from({ length: 0xf900 - 0xe000 }, (_, i) => String.fromCharCode(0xe000 + i)),
});

// inside describe('output cleaned at once')
it('texts that do not fit after the cleaning are never answered', async () => {
  const secrets = { token: 'x' };
  const id = await addConnection({ connector: 'calltest_marks', host: API, secrets });
  outputRead = { one: 'text', two: 'texts' };
  await expect(call(id, { operation: 'get', input: {} })).rejects.toThrow(
    'the cleaned texts do not fit',
  );
  outputRead = {};
  expect(await call(id, { operation: 'get', input: {} })).toMatchObject({ ok: true, output: {} });
});
```

If the repair of LOW 1 is taken, the first expectation becomes
`toMatchObject({ ok: true, output: { one: 'text', two: 'texts' } })` (not run). F4 has no test from
outside without a seam for the random source; I give none.

### LOW 3 — slower where no value is named (most connectors), by a small factor

With no named value the old walk did nothing to the texts; the new code still joins and splits.
Measured: one page 1,000 × 20 cells, 0.9–2.5 ms old, 3.3–6.6 ms new; 1,600,000 empty texts (a 5 MB
body of `[""]`), 319–365 ms old, 748–1,201 ms new. No repair needed.

## Answers to the questions

### 1. Can a secret get through now that was removed before? No.

Read: `redactSecrets` (`packages/egress/src/request.ts:72`) is
`replacer(Object.values(secrets), () => '[secret]')(text)`; `replacer`
(`packages/egress/src/replace.ts`) is an Aho-Corasick automaton, overlap `merge`. It has no cap, no
early exit but "no occurrence: the text as it is", no regular expression (so no `lastIndex`, no
backtracking), no short cut for long texts. One pass, linear in the text.

Why joining is sound:
- Every text is a stretch of the joined text, so every occurrence inside a text is found.
- The replacement is the constant `[secret]`, never empty and without private-use characters: it
  cannot make a mark, and it cannot bring the two sides of a cut together.
- A form reaches into the mark only if it holds private-use characters. Only the value itself and
  its JSON forms can; the percent forms and the latin1 forms cannot. Then the mark is cut and the
  count check throws (LOW 1).
- A wrong text without a throw needs a mark that is cut and one that is added in the same call, or a
  text that ends with the first p characters of a mark that repeats with period p. Each needs the
  mark foreseen: about 6400^-8 per try. Not constructed; not found by fuzzing.
- What the split gives are stretches of the cleaned text. So even with a bad mark texts can move to
  another key, but nothing uncleaned appears (weak-mark run: 0 leaks in 600,000).

Named cases (`cases.ts`, 53, old against new at place A and at B/C, all the same): secret as key,
value, nested deep, inside a longer text, twice, twice adjoining, whole text, at start and end, in
three neighbouring texts, all 8 forms of `cleanFormsOf`, a secret with a private-use character
inside, a secret of 9 such characters, texts of such characters, texts with `[secret]`, the secret
`[secret]`, `secret` and `[`, `{}`, `[]`, `''`, one text only, arrays, nulls, booleans, numbers only,
a digit secret beside and as a number, keys that collide after cleaning (three shapes: the later
key wins, as before), numeric-like keys, an own `__proto__` key, a `__proto__` made by cleaning, two
overlapping secrets, a secret inside a secret, no secret, an empty secret, a lone surrogate, astral
characters, a sparse array, an `undefined` member.

A secret split over two neighbouring texts (also key and value, value and next key, with a number
between): not cleaned, by old and new alike, and not made one. The halves stay two texts. Same as
main; not a change.

A digit secret as a number at the changed place passes, as in main (old `cleanJson` left numbers
too). Not a change.

Large: 20,001 texts / 999,925 characters, 100,000 texts / 1,000,000 characters, 1,000,000 empty
texts, one text of 5,000,000 characters, 100,000 texts each the secret (3.3 million characters),
1,600,000 texts: all the same result as old.

### 2. The `numbers` option

`numbers.ts`, secret `210503`:

| input | A (output) old = new | B/C (body.read, errorDetail) old = new |
|---|---|---|
| `210503` | `210503` | `null` |
| `9921050399`, `0.210503`, `-210503` | unchanged | `null` |
| `2.10503e+25` | unchanged | unchanged |
| text `'210503'`, key `'210503'` | `[secret]` | `[secret]` |
| secret `0`: `0`, `-0`, `10`, `5` | unchanged (`-0` stays `-0`) | `null`, `null`, `null`, `5` |

Old and new are equal in every cell. The old and new `cleanData` differ only in the three lines that
read `numbers` (diff of the two generated copies). Planted faults F2, F3, F6, F7 (the option wrong at
each of the three places, and its default) each turned a test red.

Walk order: both walks are the same `cleanJson` over the same value with the same `numbers`; the
value is not changed between them. Shown the same for integer-like keys (`2`, `10` come first),
`-1`, `01`, an own `__proto__` key, a sparse array (`map` skips the holes both times), numbers on and
off. A planted mismatch (F9: the second walk takes a text for each number, the first did not) turned
3 tests red. A value that answers differently on a second read (a getter) would shift texts; no
reader in the repo makes one, and the texts placed would still be cleaned ones.

### 3. Callers (lines at 3588b23be)

`cleanData`: `call.ts:258` (errorDetail, inside `try`, a throw gives no detail), `:663` (changed, no
catch), `:679` (body.read, inside `try`, a throw gives `response_unreadable`). `cleanJson`: only
inside `cleanData` now. `cleanCall` does not use `cleanData` (the description names it wrongly); it
calls `clean` on host and path and is untouched.

The thrown error is `new Error('the cleaned texts do not fit')`: a constant text, no data, no cause.
A stack holds no values. No caller returns, logs or stores anything of the answer after it.

| caller of `callConnector` | on a throw at `:663` |
|---|---|
| `workflows/steps/callConnector.ts:130` | not caught; `jobs/workflows-step.ts:281-286` rethrows, the job is retried (5 attempts, idempotency key = step run id); last attempt fails the run with `retries_exhausted` and the error's code only |
| `datasources/rows.ts:238` (`connectorRows`; from `datasources/connector-kind.ts:31`, `import-schedules/fire.ts:162`, `procedures/import-schedules.ts:69`) | not caught, the request or job fails; no rows returned |
| `schedule/calendly-sync.ts:65` | `syncCalendly` rethrows what is not a `Refusal` (`:172-177`); the job fails |
| `schedule/calendly.ts:177` (`callOk` `:197`, connect `:295`, `:313`, delete `:214`) | the catch deletes the subscription only if its URI is known, releases the route, rethrows |
| `schedule/calendars/provider.ts:194` (`calendars/link.ts:107`, `calendars/sync.ts:447`) | rethrown (not a `CalendarCallError`); the job fails |
| `inbox/channels/store.ts:658` (`proveAccount`) | not caught; the channel is not saved |
| `inbox/channels/connector-transport.ts:45` (send `send/job.ts:361` and `sendPart` `:727-751`; `ingest.ts:472`; `media.ts:242,275,291`; `whatsapp/templates.ts:427,434`; `whatsapp/adapter.ts:155,178`; `messenger/adapter.ts:133,178,218`) | in a send: `sendPart` catches everything and answers `send_failed`, `retryable: true`, empty message |
| `procedures/connections.ts:121` (test) | `guarded` maps and rethrows; no outcome is recorded, the call record exists |
| `intake/sources/run.ts:329` (`callVendor`) | caught: logs the class name only, answers `bad_answer` |

The two reported places, read:

- `inbox/send/job.ts:727-751` (the catch is `:739`): true, any throw of the adapter is `retryable: true`, so a throw after
  the gate call can send a part twice. That is so in main for every throw after the call: a failed
  write of the call record (`call.ts:634`), a reader that throws anything but `ConnectorInputError`
  (`:655-659`), the `RangeError` at this line. Does the change add to it? For the inbox connectors
  no value is named (no `cleanSecrets`, no OAuth, no `clean`), so `clean` is the identity and the new
  throw needs a text that holds the mark: about 6400^-8 (4·10^-31) per position of the answer.
  In practice: not more likely.
- `schedule/calendly-sync.ts` `webhook_subscribe` (`:152-160`): true, a throw after the call leaves
  a subscription whose URI was never stored; the same in `calendly.ts:313`. Named there: signing key
  (`whsec_` + base64url) and route key (base64url). Neither can hold a private-use character, so
  again about 6400^-8. In practice: not more likely.

The depth at which the walk overflows the stack is the same within noise (arrays 2,196 old, 2,198
new; objects 1,903–1,952 old, 1,899–1,903 new). For `http` the joined text cannot reach the string limit: at most 20
declared outputs of at most one body each.

### 4. Time (ms, three runs each; `big.ts`, `big2.ts`)

| input | old | new |
|---|---|---|
| one page 1,000 × 20 cells, 999,925 characters, 3 secrets | 556 / 456 / 467 | 25.9 / 9.9 / 12.0 |
| the same page, no value named | 0.9 / 1.0 / 2.5 | 6.6 / 3.9 / 3.3 |
| 100,000 texts of 10 characters, 3 secrets | 2,468 / 2,570 / 2,452 | 37 / 29 / 25 |
| 1,000,000 empty texts, 3 secrets | 25,402 / 26,258 / 27,233 | 219 / 221 / 233 |
| 1,000,000 empty texts, no value named | 35 / 29 / 27 | 136 / 113 / 128 |
| one text of 5,000,000 characters, 3 secrets | 27 / 28 / 32 | 27 / 30 / 27 |
| 100,000 texts each the secret | 2,564 / 2,429 / 2,918 | 101 / 71 / 106 |
| one text with the secret 100,000 times | 71 / 37 / 57 | 59 / 54 / 58 |
| 2,000 texts of 500 private-use characters | 73 / 54 / 51 | 5.2 / 5.2 / 5.3 |
| the same, a secret that starts with such a character | 89 / 84 / 71 | 28 / 28 / 18 |
| secret `a…ab` (201) against 1,000 texts of 1,000 `a` | 55 / 60 / 46 | 15 / 21 / 12 |
| 50 secrets of 2,000 characters, 300 texts | 3,312 / 3,625 / 3,057 | 12 / 8 / 13 |
| 200,000 keys, numbers as values | 5,554 / 5,131 / 5,107 | 168 / 144 / 169 |
| 1,000,000 numbers, no text | 22 / 26 / 23 | 62 / 49 / 47 |
| 1,600,000 empty texts, no value named | 365 / 350 / 319 | 941 / 748 / 1,201 |
| 100,000 texts ending in 7 private-use characters, no value named | 3.8 / 3.2 / 2.1 | 29 / 20 / 25 |

No quadratic case found in join, split or the search. Slower only where the old code did no work
(no value named, or no text): factor 2 to 8, at most about 0.6 s more on the largest body.

### 5. Tests

At 3588b23be: `call.test.ts` 35 passed; all of `packages/server/test/connectors` 15 files, 339
passed.

| planted fault | result |
|---|---|
| F1 `cleanJson` back at `:663` | GREEN (call.test.ts and all 15 files) |
| F2 numbers cleaned at `:663` (`{ numbers: true }` there) | red: "numbers stay, also one of the digits…" |
| F3 option dropped at errorDetail | red: "a number of the detail that holds a secret of digits…" |
| F4 the mark a fixed string | GREEN (call.test.ts and all 15 files) |
| F5 the length check removed | GREEN (call.test.ts and all 15 files) |
| F6 option dropped at body.read | green in call.test.ts; red in body-option.test.ts "F2-04" |
| F7 default of `numbers` true | red: "numbers stay…" |
| F8 control: no cleaning at all in `cleanData` | red: 7 tests |
| F9 the two walks disagree about numbers | red: 3 tests |

Every fault was undone (`git status` of the worktree clean but for the scratch directory).

### 6. Anything else in the diff of `call.ts`

Nothing. 13 lines added, 10 removed: the comment of `cleanData`, its third parameter, the two walks,
and the three call places. `cleanJson`, `cleanOf`, `cleanFormsOf`, `cleanResponse`, `cleanCall` are
unchanged.

## What I ran

Harness: `/tmp/claude-0/s/270679771557/scratchpad/timpvg-callts-review-harness/` (a copy; it ran as
`packages/server/zz-review/` of the worktree, with `node_modules/.bin/tsx`). `gen.mjs` copies
`cleanFormsOf`, `cleanJson`, `cleanData` word for word from `git show` of each commit into `old.ts`
and `new.ts`; `redactSecrets` is the real one of `@erp/egress`.

1. `pnpm install --frozen-lockfile --prefer-offline` in the worktree (8 s).
2. `node gen.mjs; diff old.ts new.ts`: 3 lines differ, all in `cleanData`.
3. `tsx cases.ts`: 53 cases, place A differs 0, place B/C differs 0.
4. `tsx fuzz.ts real 250000 1` and `… 777`: 500,000 cases, each at A and B. A: 499,953 same, 47
   threw "do not fit" (each with a secret that holds a private-use character), 0 wrong. B: same
   picture (the old code draws a mark there too: 33 old throws, 45 new).
5. `tsx fuzz.ts weak 200000 5 2` (mark weakened to 2 of 3 characters, to prove the harness sees
   misplaced texts): A 11,087 wrong without a throw, 25,981 throws.
6. `tsx fuzz-leak.ts weak 300000 99` and `… 4242`: 600,000 cases, texts differ from old in 37,327,
   leaks 0. `tsx fuzz-leak.ts real 200000 99`: differ 0, threw 79, leaks 0.
7. `tsx fuzz.ts fallback 250000 31` (the optional repair): A 250,000 same, 0 throws. `tsx fb.ts`.
8. `tsx pua.ts`: 802,300 runs of the new code, rates as in LOW 1, wrong 0.
9. `tsx numbers.ts`; `tsx depth.ts` (twice).
10. `tsx big.ts` (cases 1 to 12; I stopped it by pid in case 13, where the old code needed hours),
    `tsx big2.ts` (cases 13 to 20).
11. `pg_ctlcluster 16 main start` (the cluster was down), `pnpm db:setup`,
    `pnpm vitest run packages/server/test/connectors/call.test.ts` (35 passed, 48 s),
    `pnpm vitest run packages/server/test/connectors` (339 passed, 46 s).
12. `python3 faults.py` (9 faults against call.test.ts), then F1, F4, F5, F6 against all 15 files,
    then F4 and F5 with the test of LOW 2 added. Scratch test "REAL RUN" appended to `call.test.ts`
    in the worktree, `ZZ_CALLS=6000 pnpm vitest run … -t zz-review` (72 s; result in `real-run.txt`),
    then `git checkout -- packages/server/test/connectors/call.test.ts`.

## What I only read

`packages/egress/src/replace.ts` and `request.ts:1-130`; `call.ts` whole; `types/http.ts:150-340`;
`store.ts:310-330`; every caller in the table (the call and its nearest catch);
`jobs/workflows-step.ts:1-60, 240-290`; `inbox/send/job.ts:690-770`; `whatsapp/adapter.ts:165-200`;
`schedule/calendly-sync.ts:40-176`; `schedule/calendly.ts:150-345`; `intake/sources/run.ts:142-190,
300-380`; `packages/workflow/src/limits.ts` (20 outputs).

## What I could not check

- No typecheck, lint or `pnpm verify` (I was told to run only the connector tests). The test code of
  LOW 2 ran under vitest, which does not check types.
- No run of the send job, the Calendly sync or a workflow step with a throw at `:663`; their
  handling is read, not run. Whether Meta or Calendly honour the `idempotency-key` header on a
  retry is not checked.
- The other files of the commit range (the `google_sheets` source and its tests) are not reviewed.
- Whether a reader of another connector can return far more text than its body holds (the joined
  text must stay under V8's string limit of about 536 million characters): checked for `http` only.
- The stack depth at which the walk overflows varies from run to run; I compared it, not pinned it.
- Side effect of my test runs: vitest's global setup applied this branch's migrations to the local
  test databases (16 files on the first run).
