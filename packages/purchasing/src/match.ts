// Matching of invoice lines against order lines (design part 17, section 4.1, rule 2). This step
// holds only the policy type; T17PS03 adds `matchLine` and `matchStateOf`.

/** Three-way matches an invoice against what was received; two-way against what was ordered. */
export type MatchPolicy = 'three_way' | 'two_way';
