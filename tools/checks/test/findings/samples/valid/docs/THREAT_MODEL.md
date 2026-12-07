# Threat model (sample)

| Boundary | Threat | Control | Proof |
| --- | --- | --- | --- |
| session to tenant | a cookie replayed on another host | session tenant check | `proofs/session.txt`, F-01 |
| hand-off tokens | a token redeemed twice | one-time redeem | `proofs/handoff.txt`; F-02 |
