# Texts for the orchestrator (track TPO1, 25 December 2026)

These belong into `autobuild/SPEC.md` and `autobuild/PLAN_REVIEW.md`. This file itself does not belong into `autobuild/`.

## 1. SPEC.md, step outline

New line, directly before TPO1S07d (milestone M2):

| TPO1S01b | Repairs in the one sender, before posting uses it | build | the seal before a renewal, a closed policy, who may take which part, `purpose` of the hooks, five rows of `moved-golden.json` | Opus, high | Fable, high | Q58.101, Q58.106 |

In place of the line of TPO1S09d, and a new line directly after it:

| TPO1S09d | The check every ten hours | build | the job, what is due, one chain a company, `endsAt` | Opus, high | Opus, high | Q58.107 |
| TPO1S09e | Unused sign-ins go by themselves | build | the daily job `posts.sign_ins.unused` | Opus, high | Opus, high | Q58.108 |

## 2. SPEC.md, requirements

**Q58.101**, in place of "No behaviour changes.":

> The move changes no behaviour. TPO1S01b then repairs what its second reading found: the seal is asked right before the token request of a send leaves, so also after a 401 (the job that renews every 30 minutes, the managers' job, `callConnector` and the intake do not ask it and go on renewing: TPO1-F8 in `FINDINGS.md`); no caller can widen the gate's policy or pass a text as a key that stops a whole vendor; posting may take only the door and the pure parts of the sender.

**Q58.106**, in place of "Status, switch and seal are asked again before every renewal and every attempt.":

> Status, switch and seal are asked again before every attempt and, right before the request to the token endpoint leaves, before every renewal that the send itself starts.

**Q58.106**, in place of "At most 6,291,456 bytes and 15 seconds a request (the egress gate).":

> At most 6,291,456 bytes a request; at most 5 seconds for a read and 15 for everything else.

**Q58.107**, after "Job `posts.channels.check` every 10 hours (written as daily at first; a lost claim would miss the 24 hours of KPO11)":

> , one chain of runs a company; each network of a shared sign-in is asked for itself, a dead sign-in turns the channels of all of them

**Q58.108**, in place of "a signed-in one that never got a channel after 7 days":

> a signed-in one that no channel names, 7 days after its sign-in, by a job of its own

## 3. SPEC.md, the list of files

Add: `packages/server/src/connectors/oauth/refresh.ts` and `packages/server/src/advertising/transport/{connected,managed,managers}.ts` (TPO1S01b: one optional member each, for the seal), `packages/jobs/src/{registry,run}.ts` (TPO1S09d: `endsAt`).

## 4. PLAN_REVIEW.md, a paragraph at the end

> Five readings on 25 December, all checked against the code and applied. (1) The door (S07d, S07, S07e, S07b): the host of the request decides whose token goes along, a network that is not ready is answered before its wire is looked at, an upload address may leave in no value of an answer. (2) S06, S09, S09d and S09c, four MUST and four SHOULD: an answer no longer revives a channel that another call turned meanwhile; Facebook and Instagram are asked each for itself; the check knows the real end of its run and keeps one chain a company; taking unused sign-ins away became S09e. (3) The corrected briefs, no MUST, five SHOULD: a dead sign-in also raises `version` of paused and lost channels; `account_missing` without a channel turns nothing; `not_built` counts as answered; a wanted look that starts a moment early is not lost; the 7 days are asked again under the lock. (4) The built sender, five repairs before posting uses it: S01b, reviewed on Fable. It is the only step besides S01 that changes `moved-golden.json`: five rows "401, then the seal", where a token request used to leave under a seal; the gate compares every other row with the recording of S01. One proposal was changed: asked in `exchange`, the seal would also have replaced the 401 of tokens that have no renewal, so it is asked where the token request leaves. (5) S01b and the last edits, one MUST and three SHOULD, applied: what is answered while another process holds the lease; the policy is checked before the read of a Page's token too; the seal holds the renewals a send starts, not those of the jobs.
