# Reports of the build chain to the owner

Newest first. Each entry is what was sent to the owner's conversation.

## 8 December 2026, 01:15 UTC

Track T00 is in main (you merged pull request #4). Two tracks that were waiting for it have
started: T01A (launch items: sign-in and tenancy) and T01B (launch items: record index and
list speed). Six tracks are now running. From now on the chain session does not merge: it
reports each ready pull request to your conversation, and you decide how it is merged.

## 8 December 2026, 01:10 UTC

Track T00 (the checks every other track is measured with) is finished: 13 of 13 steps, all
checks green, pull request #4 ready. Isolation 0 leaks, permissions 737/737, browser suite
96/96. The list-speed target is still missed (542 ms against 300 ms); track T01B fixes that.
The merge into main was refused by the chain session's safety check: the owner must merge
pull request #4 (merge commit, not squash) or allow the chain session to merge. Until then
no track is merged and the tracks waiting for T00 cannot start.

## 7 December 2026, 21:15 UTC

Five tracks are running: T00 (the checks every other track is measured with), T02A (job
worker), T04 (one app per role), T01C (launch items: plan extras, tax, nightly copies,
recovery) and T07B (the formula language). Nothing is merged yet. The coordination of the
build moved from the owner's conversation to a session of its own on Opus.
