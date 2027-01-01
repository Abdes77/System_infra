// `more` holds the trap of the door: nobody sees it and no screen reader says it.
export const css = `
.part-form .more{display:none}
.part-form .words>*+*{margin-block-start:var(--space)}
.part-form .lead{max-inline-size:44rem;color:var(--muted);font-size:1.1875rem}
.part-form fieldset{min-inline-size:0;margin:0;padding:0;border-width:0}
.part-form legend{padding:0;margin-block-end:.5rem;color:var(--muted);font-size:1rem}
.part-form .notice{max-inline-size:38rem;padding:var(--space);border:1px solid var(--edge);border-radius:var(--radius)}
.part-form .notice ul{padding:0;list-style:none}
.part-form .notice li+li{margin-block-start:.25rem}
.part-form .notice a,.part-form .back,.part-form .privacy,.part-form dd a{display:inline-flex;align-items:center;min-block-size:44px;font-weight:600}
.part-form .ways{display:grid;gap:var(--space)}
.part-form dt{color:var(--muted);font-size:1rem}
.part-form .fields{display:grid;gap:calc(var(--space)*1.25);max-inline-size:38rem}
.part-form .both{display:grid;gap:var(--space)}
.part-form label{display:block;margin-block-end:.25rem;font-weight:600}
.part-form :is(input,textarea,select){display:block;inline-size:100%;min-block-size:44px;padding:.5rem .75rem;border:1px solid var(--edge);border-radius:var(--radius);background:var(--page);color:var(--text);font:inherit}
.part-form textarea{resize:vertical}
.part-form [aria-invalid]{border-width:3px;border-color:var(--text)}
.part-form .wrong{margin-block-start:.25rem;font-weight:600}
.part-form .send{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem var(--space)}
.part-form .action{font-family:inherit;font-size:inherit;cursor:pointer}
.part-form .action:disabled{cursor:not-allowed;opacity:.6}
.part-form .wrong [data-code]{display:block}
.part-form .wrong [hidden]{display:none}
.part-form.v-card form{max-inline-size:42rem;padding:var(--space);border:1px solid var(--line);border-radius:var(--radius)}
@media (min-width:48rem){
.part-form.v-card form{padding:calc(var(--space)*2)}
.part-form .both{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;
