export const css = `
.part-legal .block>*+*{margin-block-start:var(--space)}
.part-legal .block+*{margin-block-start:calc(var(--space)*2.5)}
.part-legal p,.part-legal dl{max-inline-size:44rem}
.part-legal .detail{padding-block:.625rem;border-block-end:1px solid var(--line)}
.part-legal dt{color:var(--muted);font-size:1rem}
.part-legal address{font-style:normal;white-space:pre-line}
.part-legal dd a{display:inline-block}
@media (min-width:48rem){
.part-legal .detail{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:var(--space)}
}
`;
