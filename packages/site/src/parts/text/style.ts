// On a wide window the title stands beside the text, so that its lines stay short enough to read.
export const css = `
.part-text .words>*+*{margin-block-start:var(--space)}
.part-text .prose>*+:is(h2,h3,h4,h5,h6){margin-block-start:calc(var(--space)*1.75)}
.part-text .pictured{display:grid;gap:calc(var(--space)*2)}
.part-text .picture{aspect-ratio:4/3;object-fit:cover}
.part-text .on-main{padding:calc(var(--space)*2) calc(var(--space)*1.5);border-radius:var(--radius)}
@media (min-width:48rem){
.part-text .pictured{grid-template-columns:minmax(0,7fr) minmax(0,5fr);align-items:start;gap:calc(var(--space)*3)}
.part-text .on-main{padding:calc(var(--space)*3)}
}
@media (min-width:62rem){
.part-text .titled{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:calc(var(--space)*3)}
.part-text .titled>*+*{margin-block-start:0}
}
`;
