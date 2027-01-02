// `more` holds the trap of the door: nobody sees it and no screen reader says it.
export const css = `
.part-booking .more{display:none}
.part-booking .words>*+*{margin-block-start:var(--space)}
.part-booking .lead{max-inline-size:44rem;color:var(--muted);font-size:1.1875rem}
.part-booking .notice{max-inline-size:38rem;padding:var(--space);border:1px solid var(--edge);border-radius:var(--radius)}
.part-booking .meeting{font-weight:600}
.part-booking .ways{display:grid;gap:var(--space)}
.part-booking dt{color:var(--muted);font-size:1rem}
.part-booking .back,.part-booking dd a{display:inline-flex;align-items:center;min-block-size:44px;font-weight:600}
.part-booking .times{display:grid;gap:.5rem;padding:0;list-style:none}
.part-booking form .fields{display:grid;gap:var(--space);max-inline-size:38rem}
.part-booking fieldset{min-inline-size:0;margin:0;padding:0;border-width:0}
.part-booking legend{padding:0;margin-block-end:.5rem;color:var(--muted);font-size:1rem}
.part-booking .fields label{display:block;margin-block-end:.25rem;font-weight:600}
.part-booking .fields .times label{min-block-size:44px;align-content:center;margin:0}
.part-booking .fields :is(input:not([type=radio]),textarea){display:block;inline-size:100%;min-block-size:44px;padding:.5rem .75rem;border:1px solid var(--edge);border-radius:var(--radius);background:var(--page);color:var(--text);font:inherit}
.part-booking .fields textarea{resize:vertical}
.part-booking [aria-invalid]{border-width:3px;border-color:var(--text)}
.part-booking .wrong{margin-block-start:.25rem;font-weight:600}
.part-booking .action{font-family:inherit;font-size:inherit;cursor:pointer}
.part-booking .action:disabled{cursor:not-allowed;opacity:.6}
`;
