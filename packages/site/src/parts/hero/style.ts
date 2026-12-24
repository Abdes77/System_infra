// The words of `panel` stand on a surface of their own, which lies over an edge of the picture.
// On a phone it starts higher and its picture is lower, so that the action is there without scrolling.
export const css = `
.part-hero{padding-block-start:calc(var(--space)*2)}
.part-hero .words>*+*{margin-block-start:var(--space)}
.part-hero h1,.part-hero h2{max-inline-size:26ch}
.part-hero .lead{max-inline-size:38rem;color:var(--muted);font-size:1.1875rem}
.part-hero .actions{display:flex;flex-wrap:wrap;gap:.75rem}
.part-hero .words>.actions{margin-block-start:calc(var(--space)*1.75)}
.part-hero .actions:empty{display:none}
.part-hero .picture{aspect-ratio:4/3;object-fit:cover}
.part-hero.v-split .pictured{display:grid;gap:calc(var(--space)*2)}
.part-hero.v-panel .words{padding:calc(var(--space)*1.5);border-radius:var(--radius)}
.part-hero.v-panel .picture{aspect-ratio:2/1}
.part-hero.v-panel .pictured .words{position:relative;margin-block-start:-2.5rem;margin-inline:.75rem}
@media (min-width:48rem){
.part-hero{padding-block-start:calc(var(--space)*4)}
.part-hero.v-split .pictured{grid-template-columns:repeat(2,minmax(0,1fr));align-items:center;gap:calc(var(--space)*3)}
.part-hero.v-panel .words{padding:calc(var(--space)*2.5)}
.part-hero.v-panel .pictured{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));align-items:center}
.part-hero.v-panel .picture{grid-column:6/-1;grid-row:1;aspect-ratio:3/2}
.part-hero.v-panel .pictured .words{grid-column:1/8;grid-row:1;margin:0}
}
`;
