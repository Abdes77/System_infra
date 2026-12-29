export const css = `
.part-contact .words>*+*{margin-block-start:var(--space)}
.part-contact .lead{max-inline-size:44rem;color:var(--muted);font-size:1.1875rem}
.part-contact .ways{display:grid;gap:var(--space);margin-block-start:calc(var(--space)*2)}
.part-contact dt{color:var(--muted);font-size:1rem}
.part-contact address{padding-block:.5rem;font-style:normal;white-space:pre-line}
.part-contact dd a{display:inline-flex;align-items:center;min-block-size:44px;font-weight:600}
.part-contact.v-cards .ways{grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr));gap:calc(var(--space)*1.5)}
.part-contact .way.on-surface{padding:calc(var(--space)*1.25);border-radius:var(--radius)}
@media (min-width:48rem){
.part-contact.v-simple{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:calc(var(--space)*3)}
.part-contact.v-simple .ways{margin-block-start:0}
}
`;
