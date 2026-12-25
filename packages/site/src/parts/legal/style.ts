// The title is a text of the company, and marks on its letters could reach over the details and the
// privacy text below: it ends at its own edge, with room for what letters have below the line. So do
// each detail and the text after them; that one has room for the ring of the focus.
export const css = `
.part-legal>:is(h1,h2){padding-block:.25rem;overflow:hidden}
.part-legal .detail{clip-path:inset(0 -100vmax)}
.part-legal>.prose{clip-path:inset(-.5rem -100vmax)}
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
