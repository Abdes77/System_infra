export const css = `
.part-area .lead{max-inline-size:44rem;color:var(--muted);font-size:1.1875rem}
.part-area .places{margin-block-start:calc(var(--space)*2);padding:0;list-style:none}
.part-area.v-list .places{columns:9rem;column-gap:calc(var(--space)*2)}
.part-area.v-list .place{break-inside:avoid;padding-block:.5rem;border-block-end:1px solid var(--edge)}
.part-area.v-tags .places{display:flex;flex-wrap:wrap;gap:.625rem}
.part-area.v-tags .place{max-inline-size:100%;padding:.375rem 1rem;border:1px solid var(--edge);border-radius:var(--radius)}
.part-area .map a{display:inline-flex;align-items:center;min-block-size:44px;font-weight:600}
`;
