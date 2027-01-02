// The links of the cards stand in one line at their end, whatever a card says above.
export const css = `
.part-plans .lead{max-inline-size:44rem;color:var(--muted);font-size:1.1875rem}
.part-plans .note{max-inline-size:44rem;color:var(--muted)}
.part-plans .items{display:grid;margin-block-start:calc(var(--space)*2);padding:0;list-style:none}
.part-plans .item{display:flex;flex-direction:column;gap:calc(var(--space)*1.25)}
.part-plans .item div>*+*{margin-block-start:.5rem}
.part-plans .item h4{margin-block-start:var(--space)}
.part-plans .facts{padding-inline-start:1.25rem;list-style:disc}
.part-plans .amount{font-size:1.625rem;font-weight:700;line-height:1.25}
.part-plans .fine{color:var(--muted);font-size:.9375rem}
.part-plans .item .start{margin-block-start:var(--space)}
.part-plans.v-cards .items{grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr));gap:calc(var(--space)*1.5)}
.part-plans.v-cards .item{padding:calc(var(--space)*1.5);border-radius:var(--radius)}
.part-plans.v-cards .terms{display:flex;flex:1;flex-direction:column}
.part-plans.v-cards .item .start{margin-block-start:auto;padding-block-start:var(--space)}
.part-plans.v-list .item{padding-block:calc(var(--space)*1.5);border-block-start:1px solid var(--edge)}
@media (min-width:48rem){
.part-plans.v-list .item{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,20rem);gap:calc(var(--space)*3)}
}
`;
