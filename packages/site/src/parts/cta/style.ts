export const css = `
.part-cta .words>*+*{margin-block-start:var(--space)}
.part-cta .lead{max-inline-size:38rem;font-size:1.1875rem}
.part-cta .actions{display:flex;flex-wrap:wrap;gap:.75rem}
.part-cta .words>.actions{margin-block-start:calc(var(--space)*1.75)}
.part-cta .actions:empty{display:none}
.part-cta .on-main,.part-cta .on-surface{padding:calc(var(--space)*2) calc(var(--space)*1.5);border-radius:var(--radius)}
.part-cta.v-plain .words{padding-block-start:calc(var(--space)*2);border-block-start:1px solid var(--edge)}
.part-cta.v-band .words{text-align:center}
.part-cta.v-band .on-main .action-quiet{background:var(--main);border-color:var(--onMain);color:var(--onMain)}
.part-cta.v-band .lead{margin-inline:auto}
.part-cta.v-band .actions{justify-content:center}
@media (min-width:48rem){
.part-cta .on-main,.part-cta .on-surface{padding:calc(var(--space)*3)}
}
`;
