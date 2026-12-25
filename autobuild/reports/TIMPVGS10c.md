STATUS: BLOCKED

Written by the orchestrator, not by the builder. The builder finished its work and reported DONE; its whole report follows below. The gate failed on one check that the plan has wrong: it counts the changed lines of
packages/egress/src from 06cb95d67, a commit before main was merged (749d49d43), so it counts main's own changes (check.ts, request.ts, types.ts). Against the merge base with main the track has one added line, the export. No code can satisfy the check
as written. The check is corrected to the merge base, with the same limit of 2 lines.

The report of the builder (first line there: DONE)

`cleanOf` now has the placeholder `[secret]` among the keys of its search, replaced by itself (the repair the reading tried). `callConnector` builds one search for everything it reads of an answer. call.test.ts holds every kind of secret in every place.

## Done when

**1. The figures of MUST-1.** Real gate, local HTTPS vendor, through `callConnector`; best of three calls, CPU seconds and characters of the text. One run per version on a quiet machine, with `call.ts` swapped and put back. "Old" is 06cb95d67, "before" is this step's start (66eaa2476), "after" is this step.

| Answer | Place | old | before | after |
|---|---|---|---|---|
| 1 MB of `e`, token `e` | output | 0.27 s, 8,000,000 | 1.18 s, 22,000,000 | 0.45 s, 8,000,000 |
| the same | with `body.read` | 1.21 s, 22,000,000 | 1.72 s, 22,000,000 | 0.83 s, 8,000,000 |
| 5,000,000 of `e` (whole answer, limit 5 MiB) | output | 1.40 s, 40,000,000 | 4.90 s, 110,000,000 | 2.78 s, 40,000,000 |
| the same | with `body.read` | 5.32 s, 110,000,000 | 8.60 s, 110,000,000 | 3.96 s, 40,000,000 |
| 5,000,000 of `k`, token `k` | output | 1.38 s, 40,000,000 | 1.63 s, 40,000,000 | 2.73 s, 40,000,000 |
| the same | with `body.read` | 1.69 s, 40,000,000 | 2.06 s, 40,000,000 | 3.41 s, 40,000,000 |
| 5 MB with the word, token `secret` | output | 0.24 s, 5,909,085 | 0.39 s, 6,818,175 | 0.37 s, 5,909,085 |
| the same | with `body.read` | 0.30 s, 6,818,175 | 0.44 s, 6,818,175 | 0.69 s, 5,909,085 |
| real `http` connector, 1 MB, token `e` (one call) | output | 0.48 s, 8,000,000 | 1.24 s, 22,000,000 | 0.75 s, 8,000,000 |

- Output starts: before `[s[secret]cr[secret]t]`, after `[secret][secret]`; with the token `secret`, before `a [[secret]] b`, after `a [secret] b`.
- **A cost this has:** in the `k` rows, where the 40 million characters are all placeholders, the call is about 1.1 to 1.4 s slower than before. The likely reason is that the search now walks through each placeholder, where it used to skip it. The time still grows with the text only.
- The same line mends the growth that `body.read`, the error detail and the bytes always had (tested for all of them).

**2. Old and new cleaning agree.** The reading's generator, with vendor-written placeholders and pieces of them added to its texts; functions cut out of 06cb95d67 and of this step's `call.ts`; three seeds of 40,000 answers and 40,000 single texts.
- Secrets sharing no character with the placeholder: 93,537 answers and as many texts, **0 differences**, 0 secrets left. One of the 120,000 answers, in this group or the next, could not be compared: the old code threw on it (its mark was cut, TIMPVG-F2).
- Secrets sharing a character: 26,463 answers. 1,775 answers and 1,491 single texts differ. In no differing single text was the placeholder absent from the input; the differing answers were not checked for that one by one.
- Every single text under 400 characters (113,943) was compared with a slow reference that joins overlapping stretches and replaces each once: 0 differences. None is longer than the old result, none over 8 times its input, none grows when cleaned again (the old one did 5,068 times).
- Examples, secrets / text / old / new:
  - `e` / `e[secret][` / `[secret][s[secret]cr[secret]t][` / `[secret][secret][`
  - `]` / `[secret]` / `[secret[secret]` / `[secret]`
  - `t]r[e`, `s`, `900` / `[secret]]t900` / `[[secret]ecret]]t[secret]` / `[secret]]t[secret]`

**3. The faults.** 25 planted one at a time in `call.ts`, call.test.ts alone run for each: **all 25 red**. The file was put back byte for byte each time (sha256 `5b7ae81a…` before and after).
- Green in the four files in the reading, red here now: refresh token left out (3 tests red), caller's `clean` left out (11), call record not cleaned (3), `body.read` without the sent secrets (3), secrets of the URL left out (1).
- New here: the placeholder not a key (11), the search built twice (1).
- The reading's other faults, and sent secrets of the headers left out: all red.
- The 3 s limit of the time test is unchanged.

**The gate's commands**
- `pnpm vitest run packages/server/test/connectors packages/server/test/intake/sources packages/egress/test`: 50 files passed, 1 skipped (live egress, `LIVE_EGRESS` not set); 2,604 tests passed, 3 skipped.
- `tsc` of call.test.ts: exit 0. Typecheck with lint: exit 0. `--only check`: exit 0.
- No full `pnpm verify`, as the brief says.

**THREAT_MODEL.** The forms, the number cases, the caller's values and the three older limits were each tried through `callConnector` in a temporary probe before they were written. TIMPV1-F2 says what is closed and what is open. The head comment of `call.ts` says what is cleaned from what.

## For the reviewer

- After a cleaning, the end of a placeholder and the text behind it can spell a secret that is made of parts of the placeholder: `]xx` with the secret `]x` gives `[secret]x`. Those letters come from the placeholder, not from a secret left in the answer. One cleaning always did this; it is not changed.
- `cleanResponse` cleans the call record and `record` cleans it again. Leaving out only the first was not planted; since `record` cleans too, no test here would notice it.

Deviations:
- The brief says a secret the caller writes into a path stays percent-encoded in `connector_calls.path`. Tried: it stays as the URL writes it, so `tok-planted-x` stands there exact and `tok/planted` as `tok%2Fplanted`. THREAT_MODEL says that, with a line in DECISIONS.
- The `RangeError` of a deeply nested answer came at 5,000 levels too, not only at 20,000. THREAT_MODEL names both.
- The secret `][` in `[secret][secret]` gives one `[secret]`, not two: shorter than one cleaning, and nothing of the secret stands.
- Rule 14: nothing generic was built, so nothing was searched for; the existing `replacer` is used.

Skipped: none of this step's own. The live egress test in the gate's folders is skipped as before (docs/HUMAN_TODO.md section 9).

Left as found: the temporary probe is removed and PostgreSQL is stopped.
