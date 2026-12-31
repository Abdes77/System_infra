VERDICT: no must findings

Independent permissions review of TS9CS04 (diff b740f130f..edc3b0db8), Fable at high, 25 December 2026, by an agent that did not see the work; reading only.

- SHOULD: docs/ARCHITECTURE.md still says "`thenBy` is computed live": corrected by TS9CS12.
- SHOULD: `thenby-refusals:` has no hidden measure and no `field_not_ready` under two keys; the code is right (`totalsParts` runs before the first statement). The two cases are in the brief of TS9CS07.
- Suspicions, none reachable through the API: an in-process caller whose `thenBy` is an accessor that changes between two readings; members of `scope` and `TotalsOptions` are not under the type-checked constant (both paths read `scopeOf`); advice `scope` or `filter` comes before `group` for an unknown member; the oracle's two-key count also holds empty answers and equal keys.
- Sound: no path answers without the matcher for both keys; the caller's own rule is reduced on every request; the refusals and their order are the live ones and come before stored rows are read; one statement builder gives order, nulls, limit and currencies; an unknown member forces the live path; the sentence of docs/contracts/records.md §6.7 matches the code; the tests assert `computedAt` where they claim a stored answer.
