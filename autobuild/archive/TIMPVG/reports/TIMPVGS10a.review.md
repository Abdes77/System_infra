# Review of TIMPVGS10a

No error in the code of the step: `packages/server/src/connectors/call.ts` and `packages/egress/src/index.ts` are as the builder left them.
Two small things changed, in a test and in the threat model. No frozen contract file and no path of the protected list was changed.

## Found and changed

1. **Low, test gap.** A cleaning that leaves out texts over 5,000 characters was green in all six files I ran (278 passed). New test in call.test.ts,
   `one search for a call`: "a text of a million characters is cleaned at its start, inside it and at its end". Red with that fault, green without.
2. **Low, wording.** `docs/THREAT_MODEL.md`, limit 1 named only lower-case percent hex as open. A token with every letter percent-encoded in
   upper-case hex comes through too (run). The line now says "in another way than `encodeURIComponent` writes it", with both examples.

## Found, not changed

- **Low, for TIMPVGS11.** The list of the exports of `@erp/egress` in `docs/ARCHITECTURE.md` (line 4077) lacks `replacer`. That file is closed to this
  step. The builder leaves it to TIMPVGS11, but the brief of TIMPVGS11 does not mention it, so it can be forgotten.
- **Note, as before this step.** A one-character secret makes an answer grow: 5 million `k` in one text become 40 MB of `[secret]`, about 1 s of CPU and
  385 to 537 MiB of heap before a garbage collection. If the character is one of `[secret]` itself, each further pass makes it longer, and the
  output now gets such a pass for the secrets the request carried, as `body.read` already did. It stays in proportion to the answer. Not run through a call.
- TIMPV1-F2 in `autobuild/FINDINGS.md` still says that escapes come through; it is another track's entry (the builder says so too).

## (a) Side by side with main (06cb95d67)

80,000 generated answers, the functions taken out of both files: 0 differences, compared by value and by the order of the names. Reference: main's
`cleanJson` with its `clean` for each text, with numbers as they are and with numbers cleaned; also main's own `cleanData`, which threw in 7 answers (a cut mark).
The cleaning changed 73,045 answers and made numbers null in 6,957. Covered: names (`__proto__` and digits too), nesting, numbers (-0, 1e21, digits of a secret inside),
true, false, null, texts to 23,000 characters, secrets with regular-expression characters, quotes, slashes, `é`, private-use characters, a lone surrogate, U+0000,
digits only, one inside another, 150 to 250 characters.

## (b) Planted faults in the real call.ts, put back after

Run: call, body-option, leak and oauth-refresh of `test/connectors`; google-harden and harden of `test/intake/sources`.

| Fault | Failed |
|---|---|
| the search of whichever call opened last (another tenant's) | 1: bytes and content type of answers that overlap |
| the search kept in the module, by connector | 24 |
| the search kept by connection (a changed secret, the next call) | 2, "after a secret changed" among them |
| the last text of a list skipped | 9, H9 of both sources among them |
| texts over 5,000 characters skipped | 0, now 1 (point 1; run on call.test.ts alone) |
| names not cleaned | 10 |
| a search for each text | 10: both time tests and the count among them; six are A3 tests of harden.test.ts, over their 5 s limit |
| headers left alone (N6) | 2, the new N6 test among them |
| output cleaned with `clean` only (MUST-1) | 7: 3 of `output cleaned at once`, H9 sheets, H9 contacts, both A5 rows |
| output cleaned of the sent secrets only | 13 |
| the output not cleaned at all | 20, see (f) |
| numbers of the output made null | 1 |
| `numbers` ignored | 2 |

## (c) Every place that makes a `Clean`

Read: `cleanOf` (one `replacer`, or the identity when nothing is named), `cleanWith` in `secretsOf`, and its four uses: `clean` itself, `errorDetail`, the output and
`body.read`. All are local to one `callConnector`. After a token refresh the connection is read again before `secretsOf`. No variable of the module and no cache
holds one. No other file of `packages` names these functions.

## (d) Time and memory, measured again

`cleanOf` and `cleanData` alone, CPU ms, five runs each:

| Answer | one secret of 1 character | three, about 200 together | heap held after |
|---|---|---|---|
| 1.7 million empty texts | 40 to 118 | 82 to 136 | 13.0 MiB |
| 1,000 rows of 20 cells of 50 characters | 11 to 27 | 7 to 26 | 0.2 MiB |
| one text of 5 million `a` | 50 to 64 | 33 to 50 | 0.0 MiB |

Main's cleaning, a search for each text, one run each: 9.6 s and 135 s for the empty texts. Secrets of 200 and 4,000 `a` with another last letter against the 5 million `a`:
161 to 286 ms. The two time tests take about 0.3 s each, under a limit of 3 s. Only the cleaned copy is held, and it shares the unchanged texts.

## (e) MUST-1 through the real gate

A throwaway test on the kit, looking at the answers of the source and at every raw outcome of the connector. Sheets, contacts, and Pipedrive with three tokens (its own, one of
digits, one with special characters). The token as a value and as a name.

- **None comes through:** raw, percent-encoded, JSON escapes of all letters in lower and in upper case, of the first letter, of one inside, and of the percent-encoded form.
  With MUST-1 taken out, the same test shows the token for every escape form in all three sources (but the refused case below).
- One case is refused, not cleaned: the digits token with its first digit escaped. The gate finds the token across the end of the escape, and the answer is no JSON any more.
- **As a number:** only a token of digits can be one, so Pipedrive only. Written plainly, the answer is refused. Written with an exponent (`7.39…e12`) it **comes through**: open,
  and named in limit 1.
- **Open, as named:** U+0000 inside (the exact token comes out), base64, percent-encoded another way, reversed. Two halves: by the A5 test of harden.test.ts.

## (f) The output not cleaned at all

20 failed, among them H9 for sheets and H9 for contacts, each a test of its own, and both A5 rows with escapes. H9 is also red for each source with the weaker
fault "cleaned with `clean` only".

## Checks after my changes

- packages/server/test/connectors, packages/server/test/intake/sources and packages/egress/test: exit 0, 44 files, 2,115 passed, 0 failed, 3 skipped (the live egress file).
  `output cleaned at once` 7, `one search for a call` 11, `the time of a cleaning` 2, all passed.
- Type check of call.test.ts: 0. `typecheck` and `lint` together: 0. `check`: 0. No full `pnpm verify`, as the gate note says.
- `git diff 06cb95d67 -- packages/egress/src` is the one added export. Nothing was copied, no dependency added. The throwaway test is deleted.
