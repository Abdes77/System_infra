export const css = `
.part-team .lead{max-inline-size:44rem;color:var(--muted);font-size:1.1875rem}
.part-team .members{display:grid;margin-block-start:calc(var(--space)*2);padding:0;list-style:none}
.part-team .about>*+*{margin-block-start:.5rem}
.part-team .role{font-weight:600}
.part-team .ways{padding:0;list-style:none}
.part-team .ways a{display:inline-flex;align-items:center;min-block-size:44px}
.part-team.v-cards .members{grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr));gap:calc(var(--space)*1.5)}
.part-team.v-cards .member{border-radius:var(--radius)}
.part-team.v-cards .picture{aspect-ratio:4/3;object-fit:cover;border-end-start-radius:0;border-end-end-radius:0}
.part-team.v-cards .about{padding:calc(var(--space)*1.25)}
.part-team.v-list .member{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:var(--space);padding-block:calc(var(--space)*1.25);border-block-start:1px solid var(--edge)}
.part-team.v-list .pictured{grid-template-columns:6rem minmax(0,1fr)}
.part-team.v-list .picture{aspect-ratio:1;object-fit:cover}
@media (min-width:48rem){
.part-team.v-list .pictured{grid-template-columns:11rem minmax(0,1fr);gap:calc(var(--space)*2)}
.part-team.v-list .about{max-inline-size:44rem}
}
`;
