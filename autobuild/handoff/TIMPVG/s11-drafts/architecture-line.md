In docs/ARCHITECTURE.md (about line 4266, "`packages/egress` is the one gate ..."), replace these two lines:

index exports `checkUrl`, `validatePolicy`, `isPrivateName`, `hostMatches`, `addressClass`,
`isPublicAddress`, `egressFromEnv`, `redactSecrets` and `EgressError` with its codes.

with:

index exports `checkUrl`, `validatePolicy`, `isPrivateName`, `hostMatches`, `addressClass`,
`isPublicAddress`, `egressFromEnv`, `redactSecrets`, `replacer` (one search built once, for many texts) and
`EgressError` with its codes.
