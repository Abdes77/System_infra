**Verdict: TPO1S01b can go into force once finding 1 is corrected.** I found one MUST and three SHOULD. The design holds against the code. Everything below was read, except the gate check, which I ran on copies. I edited nothing in the tree and ran no suites, servers or database commands.

Briefs are in /tmp/claude-0/s/097644694715/scratchpad/replan-door/. Code is under /home/user/System_infra/packages/server/src/.

## Findings, in order of building

**1. MUST: steps/TPO1S01b.md:68. "The same while another process holds the lease" cannot come true.** (Read; the outcome is inferred from the code.)
- Order of events:
  1. The first answer is a 401 and the seal goes on, while another process holds the lease.
  2. `claimRefreshLease` answers null, so `refreshConnection` returns `waitForHolder` (connectors/oauth/refresh.ts:182-183). This caller never renews itself, so the new member under the lease is never asked.
  3. If the holder ends without a token, or 5 s pass, the result is `BUSY`. token.ts:102 turns that into `paced`, 60 s.
  4. Only if the holder stores a token does the repeat take a second slot and answer `platform_stopped`. The stored token has then changed.
- Our manager does the same: `settle` gives `BUSY`, then `waitForHolder` gives `paced`, 1 s (managers.ts:65, 602-604).
- So `platform_stopped`, "the token as before" and "the lease free" cannot all hold. The builder would have to add an unwanted second question or fail the line.
- Replace "the same while another process holds the lease;" with:
  > while another process holds the lease: 0 requests of ours at the token endpoint, 1 at the vendor, and the lease stays the other's; the answer is `paced` when the holder brings no token (we wait at most 5 s and ask nothing), and `platform_stopped` at the repeat when it stored one;

**2. SHOULD: steps/TPO1S01b.md:33 and :72. On the Page path a bad `bodyPolicy` is noticed only after the token read has left.** (Read.)
- Order of events:
  1. `sendAsPage` gets a `bodyPolicy` with `hosts`.
  2. It makes the read with `bodyPolicy: {}` (connectors/send/page.ts:46), so the check in the first `exchange` sees nothing.
  3. The token is read, a slot is taken and the request leaves.
  4. The second `exchange` throws the `TypeError`.
- The pacing key and `timeoutMs` are not affected, because the read copies them.
- Add at the end of point 2:
  > `sendAsPage` makes the same check itself before its read, because the read goes out with an empty `bodyPolicy`; a test sends each of the five members through it: `TypeError`, no token read, no slot, nothing at the gate.

**3. SHOULD: steps/TPO1S01b.md:5, for-orchestrator.md:20 and :24, steps/TPO1S18.md:65. They promise more than the step does.** (Read.)
- Four other paths renew without asking the seal:
  - the refresh job, which runs every 30 minutes, not hourly (jobs/connections-oauth-refresh.ts:126)
  - the managers' job (`tendManager`)
  - `callConnector` (connectors/call.ts:531)
  - intake/sources/run.ts:308
- The job takes every token that ends within the hour. For one-hour tokens it therefore does most renewals, with our app secret, under a seal and also for paused channels.
- The brief leaves these alone on purpose (line 23 and "Out of scope"), but the SPEC text does not say so. Q9 of S18 would then find the job and report a broken promise.
- New first words of the Outcome in S01b:
  > No renewal that a send starts leaves for a sealed vendor,
- for-orchestrator, Q58.101, in place of "the seal is asked right before a request to a token endpoint leaves, so also after a 401":
  > the seal is asked right before the token request of a **send** leaves, so also after a 401; the job that renews every 30 minutes, the managers' job, `callConnector` and the intake do not ask it and go on renewing (a line in FINDINGS.md beside TPO1-F7)
- for-orchestrator, Q58.106, in place of "before every renewal":
  > before every renewal that the send itself starts
- S18, Q9, last question:
  > Can a renewal that a send starts still leave under a seal?
- In the same Q58.101 text, "name the key that stops a whole vendor" is also too wide. `index.ts` still gives posting `noteRate`, whose `key: null` stops the vendor on purpose. Better:
  > nor pass a text as a key that stops a whole vendor

**4. SHOULD: steps/TPO1S09.md:71. "Facebook's list good, then Instagram's `accounts` 401: neither becomes `active`" holds only when the two overlap.** (Read; the outcome is inferred.)
- Order of events in the job:
  1. Both networks stand in the one lane of `meta` (TPO1S09d.md:32), so they are asked one after the other.
  2. Facebook's good list is written, and its channel becomes `active`.
  3. Instagram's 401 then turns it down again, with a notice.
- That follows the rules, yet the line calls it wrong. The new rise of `version` protects only an answer that is not yet written.
- Replace the clause with:
  > both channels `sign_in_again`, Facebook's list good **but not yet written** when Instagram's `accounts` is answered 401: neither becomes `active` (written before it: Facebook's becomes `active` and is turned again, with one notice);

## Checked and sound

**The seal before a renewal**
- `refresh.ts:220` is the only token request of a tenant's connection. `renew()` in managers.ts is the only one of our manager. Asking there covers `first()`, `after()`, discovery and the Page read. `storeSealed` calls nobody.
- A refusal returned from `attempt` leaves `settled` false. The lease is given back, `markRefreshFailed` is not reached, and no refresh token is spent. A throw gives the lease back too.
- In managers.ts the refusal must answer with `stored: false` and not go through `willPass`. That one writes a failure cursor and a log line, and the recording would differ. The brief's "nothing is marked as failed" covers this.
- The other callers give no member and stay unchanged.
- Remark, no finding: a rotated token could be lost only if the seal's check itself took longer than about 45 s and another process claimed the lease meanwhile. Posting's own check is limited to 2 s.

**The five rows**
- Exactly these five have a token request in `sent`. "our manager at Meta" and "the call of a Page" have none and stay.
- `share` stands in three of the five; the object's window stays 1.

**The gate check in plan.json** (run on copies, in `sh` and `bash`)

| Recording | Exit code |
|---|---|
| Right | 0 |
| `share` forgotten | 1 |
| Another row changed | 1 |
| A section added | 1 |
| Unchanged | 1 |

- It finds the commit 5f5d6ccc7, and the repository is not shallow. I found no wrong recording that passes.

**Protected tests**
- `send-wire.test.ts` and `advertising-transport.test.ts` count the seal only with living tokens, or where a newer token is already stored, so no extra question reaches them.
- No protected test uses `*` or an empty key.
- `max-request-bytes.test.ts` reads `src` only, so repairs.test.ts may use the word.

**The other repairs**
- `bodyPolicy`: the gate's policy has six members today, so five refused and one allowed is complete.
- The scan's table: the detour through advertising's transport is closed by its own `OPEN_FILES`.
- `purpose`: fine as briefed. It should not become a member of `Call`, or a caller could set it.

**Buildable in one session: yes.** Owns, protect list, dependencies (S01, S02) and the order (after S10, before S07d) agree. `vendors.test.ts` and `rules.test.ts` need no change. Small gap: `oauth-dialects`, `oauth-tiktok` and `oauth.test.ts` are "tests of OAuth" but are not in the protect list.

**The last edits in S06, S07, S07d, S07e, S08b, S09d, S09e, S11 and S18:** they agree with S01b and with each other, apart from findings 3 and 4.

**for-orchestrator.md:** every old wording it replaces stands in SPEC.md, and the outline matches plan.json. Apart from finding 3 it says the same as the briefs.

## Ready
- **Ready as they stand:** S06, S07, S07d, S07e, S08b, S09d, S09e and S11, as far as the last edits go.
- **Ready after a changed sentence:** S01b (1, 2, 3), S09 (4), S18 and for-orchestrator.md (3).

## Not read
- S01, S02, S03 to S05, S10, S12 to S17 and S19b to S21, beyond searches and plan entries.
- S06b, S06c and S08c, beyond searches.
- `moved-golden.json`, beyond the "401, then the seal" rows and the comparison.
- The bodies of `call.ts` and `intake/sources/run.ts` around their calls of the refresh.
